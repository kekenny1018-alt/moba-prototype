"use strict";
/* assets/js/net.js — 任務五十八：PeerJS 線上 1v1 幀同步（Lockstep）引擎
   職責：PeerJS 房號建立/加入、斷線重整、選角同步、Ping/Pong 延遲量測、
        單一可靠通道（reliable: true）雙向邏輯幀（turn）同步與 Checksum 核對。
   設計保留 team / slot 鍵值結構，方便未來擴充 5v5。 */

var NET = window.NET = {
  mode: "offline",          // "offline" | "host" | "client"
  status: "idle",           // "idle" | "creating" | "waiting" | "joining" | "connected" | "picking" | "ingame" | "error"
  roomCode: "",
  peerIdPrefix: "moba-proto-",
  connected: false,
  latency: -1,
  localTeam: "blue",        // "blue" (offline/host) | "red" (client)
  hostName: "",
  clientName: "",
  clientReady: false,
  hostHero: "ranged",
  clientHero: "ranged",
  localLocked: false,
  remoteLocked: false,
  pickDeadline: 0,
  pickDuration: 60,
  _localPickHero: null,
  _launchInProgress: false,
  _launchSeed: 0,
  _revealTimer: 0,
  errorMsg: "",
  peer: null,
  conn: null,
  seed: 0,
  lockstepHz: (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30),
  inputDelay: (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3),
  turnBuf: {},              // keyed by tick: { blue: frame, red: frame }
  pendingEvents: [],        // local queued discrete events for next committed turn
  sentUpTo: -1,
  waitingSince: 0,
  pendingChecksum: null,    // { ck: tick, cs: checksum }
  localChecksums: {},       // keyed by tick: { cs, diag }
  remoteChecksums: {},      // keyed by tick: checksum
  desyncCount: 0,
  lastDesyncTick: -1,
  _pingTimer: 0,
  _connectTimer: 0,
  _hostRetryCount: 0,
  onStateChange: null,
  onEnterPick: null,
  onPickUpdate: null,
  onStartMatch: null,
  onDisconnect: null,
  onDesync: null
};

(function () {
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  function q1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function q2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function q3(v) { return Math.round((Number(v) || 0) * 1000) / 1000; }

  function makeEmptyFrame() {
    return { mx: 0, my: 0, f: null, ak: 0, aa: null, am: 0, ev: null };
  }

  NET.sanitizeName = function (raw) {
    var s = String(raw == null ? "" : raw)
      .replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/[<>&"']/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!s) return "";
    return Array.from(s).slice(0, 12).join("").trim();
  };

  function sanitizeEvent(ev) {
    if (!Array.isArray(ev) || !ev.length) return null;
    var op = String(ev[0] || "");
    if (op === "sk") {
      return ["sk", String(ev[1] || "q"), q3(ev[2]), q1(ev[3]), q1(ev[4])];
    }
    if (op === "cs" || op === "ca" || op === "cr") {
      var ang = (typeof ev[2] === "number" && isFinite(ev[2])) ? q3(ev[2]) : null;
      return [op, String(ev[1] || "q"), ang];
    }
    if (op === "ut") {
      var kind = String(ev[1] || "recall");
      if (kind === "flicker") {
        var fa = (typeof ev[2] === "number" && isFinite(ev[2])) ? q3(ev[2]) : 0;
        return ["ut", "flicker", fa];
      }
      return ["ut", kind];
    }
    if (op === "lv") return ["lv", String(ev[1] || "q")];
    if (op === "by") return ["by", String(ev[1] || "")];
    if (op === "sl") return ["sl", Number(ev[1]) | 0];
    return null;
  }

  NET.isOnline = function () {
    return NET.mode === "host" || NET.mode === "client";
  };
  NET.isHost = function () { return NET.mode === "host"; };
  NET.isClient = function () { return NET.mode === "client"; };

  NET.genRoomCode = function (len) {
    var n = len || 5, out = "";
    for (var i = 0; i < n; i++) {
      out += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    return out;
  };

  NET.normalizeCode = function (raw) {
    return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  };

  function mapPeerError(err) {
    var t = err && err.type ? err.type : "";
    if (t === "peer-unavailable") return "找不到該房號，請確認房主是否已建立房間";
    if (t === "unavailable-id") return "房號暫時被佔用，請再試一次";
    if (t === "network" || t === "server-error" || t === "socket-error" || t === "socket-closed")
      return "網路連線失敗，請檢查連線後重試";
    if (t === "disconnected") return "與信令伺服器中斷連線";
    if (t === "browser-incompatible") return "此瀏覽器不支援 WebRTC 連線";
    return "連線發生錯誤" + (t ? "（" + t + "）" : "");
  }

  function clearTimers() {
    if (NET._pingTimer) { clearInterval(NET._pingTimer); NET._pingTimer = 0; }
    if (NET._connectTimer) { clearTimeout(NET._connectTimer); NET._connectTimer = 0; }
    if (NET._revealTimer) { clearTimeout(NET._revealTimer); NET._revealTimer = 0; }
  }

  function cleanupPeer() {
    clearTimers();
    if (NET.conn) {
      try { NET.conn.close(); } catch (e) {}
      NET.conn = null;
    }
    if (NET.peer) {
      try { NET.peer.destroy(); } catch (e) {}
      NET.peer = null;
    }
  }

  NET.resetLockstep = function (seed, hz, delay) {
    var defHz = (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30);
    var defDelay = (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3);
    NET.seed = (seed >>> 0) || 0x12345678;
    NET.lockstepHz = (typeof hz === "number" && hz > 0) ? hz : defHz;
    NET.inputDelay = (typeof delay === "number" && delay >= 0) ? Math.floor(delay) : defDelay;
    NET.turnBuf = {};
    NET.pendingEvents = [];
    NET.waitingSince = 0;
    NET.pendingChecksum = null;
    NET.localChecksums = {};
    NET.remoteChecksums = {};
    NET.desyncCount = 0;
    NET.lastDesyncTick = -1;
    // 預填開局前 inputDelay 幀空輸入給雙方，避免第 0 幀等待死鎖
    for (var k = 0; k < NET.inputDelay; k++) {
      NET.turnBuf[k] = { blue: makeEmptyFrame(), red: makeEmptyFrame() };
    }
    NET.sentUpTo = NET.inputDelay - 1;
  };

  function resetState(errMsg) {
    NET.mode = "offline";
    NET.status = errMsg ? "error" : "idle";
    NET.connected = false;
    NET.roomCode = "";
    NET.latency = -1;
    NET.localTeam = "blue";
    NET.hostName = "";
    NET.clientName = "";
    NET.clientReady = false;
    NET.localLocked = false;
    NET.remoteLocked = false;
    NET.pickDeadline = 0;
    NET._localPickHero = null;
    NET._launchInProgress = false;
    NET._launchSeed = 0;
    NET.errorMsg = errMsg || "";
    NET.seed = 0;
    NET.turnBuf = {};
    NET.pendingEvents = [];
    NET.sentUpTo = -1;
    NET.waitingSince = 0;
    NET.pendingChecksum = null;
    NET.localChecksums = {};
    NET.remoteChecksums = {};
    NET.desyncCount = 0;
    NET.lastDesyncTick = -1;
  }

  function notify() {
    if (typeof NET.onStateChange === "function") NET.onStateChange(NET);
  }

  NET.send = function (payload) {
    if (!NET.conn || !NET.conn.open) return false;
    try {
      NET.conn.send(payload);
      return true;
    } catch (e) {
      return false;
    }
  };

  function sendPingOnce() {
    if (NET.mode !== "host" || !NET.connected) return;
    NET.send({ t: "ping", ts: Date.now() });
  }

  function startPingLoop() {
    if (NET._pingTimer) clearInterval(NET._pingTimer);
    sendPingOnce();
    NET._pingTimer = setInterval(sendPingOnce, 2000);
  }

  function handleMatchDisconnect(reasonMsg) {
    var wasInRoomOrMatch = NET.status === "ingame" || NET.status === "picking" || NET.status === "connected";
    cleanupPeer();
    resetState(reasonMsg || "連線已中斷");
    notify();
    if (wasInRoomOrMatch && typeof NET.onDisconnect === "function") {
      NET.onDisconnect(reasonMsg || "對方已斷線，已返回主畫面");
    }
  }

  function pickDeterministicHero(seed, salt) {
    var pool = (typeof ARCHETYPES !== "undefined") ? Object.keys(ARCHETYPES) : ["ranged"];
    if (!pool.length) return "ranged";
    var idx = Math.abs(((seed >>> 0) + (salt || 0)) >>> 0) % pool.length;
    return pool[idx];
  }

  function finalizeBlindMatch(clientHeroPicked) {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "picking") return;
    if (NET._revealTimer) { clearTimeout(NET._revealTimer); NET._revealTimer = 0; }
    var seed = NET._launchSeed || (((Math.random() * 0xFFFFFFFF) >>> 0) || 0x9E3779B9);
    var validArch = function (id) { return !!(id && typeof ARCHETYPES !== "undefined" && ARCHETYPES[id]); };
    var blueH = validArch(NET._localPickHero) ? NET._localPickHero : pickDeterministicHero(seed, 0);
    var redH = validArch(clientHeroPicked) ? clientHeroPicked : pickDeterministicHero((seed >>> 8) + 3, 7);
    NET.hostHero = blueH;
    NET.clientHero = redH;
    NET._launchInProgress = false;
    var hz = (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30);
    var delay = (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3);
    NET.status = "ingame";
    NET.resetLockstep(seed, hz, delay);
    NET.send({
      t: "start",
      hostHero: NET.hostHero,
      clientHero: NET.clientHero,
      hostName: NET.hostName,
      clientName: NET.clientName,
      seed: NET.seed,
      hz: NET.lockstepHz,
      delay: NET.inputDelay
    });
    notify();
    if (typeof NET.onStartMatch === "function") {
      NET.onStartMatch("blue", NET.hostHero, NET.clientHero, NET.seed);
    }
  }

  function beginBlindReveal() {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "picking" || NET._launchInProgress) return;
    NET._launchInProgress = true;
    NET._launchSeed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 0x9E3779B9;
    NET.send({ t: "revealReq" });
    if (NET._revealTimer) clearTimeout(NET._revealTimer);
    NET._revealTimer = setTimeout(function () {
      if (NET.mode === "host" && NET.status === "picking" && NET._launchInProgress) {
        finalizeBlindMatch(null);
      }
    }, 2500);
  }

  NET.queueEvent = function (ev) {
    if (!NET.isOnline() || !NET.connected || NET.status !== "ingame") return false;
    var clean = sanitizeEvent(ev);
    if (!clean) return false;
    // 薩姆斯 Q/R 拖曳轉向：若上一筆也是同技能 ca，直接覆寫角度避免同幀累積多筆
    if (clean[0] === "ca" && NET.pendingEvents.length > 0) {
      var last = NET.pendingEvents[NET.pendingEvents.length - 1];
      if (last && last[0] === "ca" && last[1] === clean[1]) {
        last[2] = clean[2];
        return true;
      }
    }
    NET.pendingEvents.push(clean);
    return true;
  };

  NET.commitLocalTurn = function (targetTick, moveX, moveY, facing, atkHeld, atkAngle, atkMode) {
    if (!NET.isOnline() || !NET.connected || NET.status !== "ingame") return false;
    var k = Math.floor(targetTick);
    var rmx = q2(clamp(Number(moveX) || 0, -1, 1));
    var rmy = q2(clamp(Number(moveY) || 0, -1, 1));
    var rf = (typeof facing === "number" && isFinite(facing)) ? q3(facing) : null;
    var ak = atkHeld ? 1 : 0;
    var am = (ak && (atkMode === 1 || atkMode === 2)) ? atkMode : 0;
    var aa = (ak && typeof atkAngle === "number" && isFinite(atkAngle)) ? q3(atkAngle) : null;
    var evList = NET.pendingEvents.length ? NET.pendingEvents.slice() : null;
    NET.pendingEvents.length = 0;

    var frame = { mx: rmx, my: rmy, f: rf, ak: ak, aa: aa, am: am, ev: evList };
    if (!NET.turnBuf[k]) NET.turnBuf[k] = {};
    NET.turnBuf[k][NET.localTeam] = frame;
    if (k > NET.sentUpTo) NET.sentUpTo = k;

    var pkt = { t: "turn", k: k };
    if (rmx !== 0) pkt.mx = rmx;
    if (rmy !== 0) pkt.my = rmy;
    if (rf !== null) pkt.f = rf;
    if (ak) {
      pkt.ak = 1;
      if (am) pkt.am = am;
      if (aa !== null) pkt.aa = aa;
    }
    if (evList) pkt.ev = evList;
    if (NET.pendingChecksum) {
      pkt.ck = NET.pendingChecksum.ck;
      pkt.cs = NET.pendingChecksum.cs;
      NET.pendingChecksum = null;
    }
    NET.send(pkt);
    return true;
  };

  NET.hasTurnReady = function (k) {
    var slot = NET.turnBuf[k];
    return !!(slot && slot.blue && slot.red);
  };

  NET.bufferedReadyCount = function (fromTick) {
    var cnt = 0;
    for (var i = 0; i < 10; i++) {
      if (NET.hasTurnReady(fromTick + i)) cnt++;
      else break;
    }
    return cnt;
  };

  NET.consumeTurn = function (k) {
    var slot = NET.turnBuf[k];
    if (!slot || !slot.blue || !slot.red) return null;
    delete NET.turnBuf[k];
    var cutoff = k - 360;
    if (cutoff > 0 && (k % 60 === 0)) {
      for (var tk in NET.localChecksums) {
        if (Number(tk) < cutoff) delete NET.localChecksums[tk];
      }
      for (var rk in NET.remoteChecksums) {
        if (Number(rk) < cutoff) delete NET.remoteChecksums[rk];
      }
    }
    return { blue: slot.blue, red: slot.red };
  };

  NET.verifyChecksum = function (tick) {
    var loc = NET.localChecksums[tick];
    var rem = NET.remoteChecksums[tick];
    if (!loc || typeof rem !== "number") return true;
    if (loc.cs === rem) return true;
    if (NET.lastDesyncTick !== tick) {
      NET.desyncCount++;
      NET.lastDesyncTick = tick;
      if (typeof console !== "undefined" && console.warn) {
        console.warn("[Lockstep DESYNC] tick=" + tick, "local=" + loc.cs, "remote=" + rem, loc.diag || {});
      }
      if (typeof NET.onDesync === "function") NET.onDesync(tick, loc.cs, rem, loc.diag);
      notify();
    }
    return false;
  };

  NET.recordLocalChecksum = function (tick, cs, diag) {
    NET.localChecksums[tick] = { cs: cs, diag: diag || null };
    NET.pendingChecksum = { ck: tick, cs: cs };
    NET.verifyChecksum(tick);
  };

  function handleData(msg) {
    if (!msg || typeof msg !== "object") return;
    var t = msg.t;
    if (t === "hello" && NET.mode === "host") {
      NET.clientName = NET.sanitizeName(msg.name);
      NET.clientReady = false;
      NET.status = "connected";
      NET.send({
        t: "lobby",
        hostName: NET.hostName,
        clientName: NET.clientName,
        clientReady: NET.clientReady
      });
      notify();
    } else if (t === "lobby" && NET.mode === "client") {
      if (typeof msg.hostName === "string") NET.hostName = NET.sanitizeName(msg.hostName);
      if (typeof msg.clientReady === "boolean") NET.clientReady = msg.clientReady;
      notify();
    } else if (t === "name" && NET.isOnline()) {
      var syncedName = NET.sanitizeName(msg.name);
      if (NET.mode === "host") NET.clientName = syncedName;
      else if (NET.mode === "client") NET.hostName = syncedName;
      notify();
    } else if (t === "ready" && NET.mode === "host" && NET.status === "connected") {
      NET.clientReady = !!msg.ready;
      NET.send({
        t: "lobby",
        hostName: NET.hostName,
        clientName: NET.clientName,
        clientReady: NET.clientReady
      });
      notify();
    } else if (t === "enterPick" && NET.mode === "client") {
      var dur = Math.max(10, Math.floor(Number(msg.dur) || 60));
      if (typeof msg.hostName === "string") NET.hostName = NET.sanitizeName(msg.hostName);
      NET.status = "picking";
      NET.localLocked = false;
      NET.remoteLocked = false;
      NET._localPickHero = null;
      NET._launchInProgress = false;
      NET.pickDuration = dur;
      NET.pickDeadline = Date.now() + dur * 1000;
      notify();
      if (typeof NET.onEnterPick === "function") NET.onEnterPick(dur);
    } else if (t === "lock" && NET.isOnline() && NET.status === "picking") {
      // 協定層盲選：鎖定封包只通知已鎖定，絕不夾帶 heroId
      NET.remoteLocked = true;
      if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
      notify();
      if (NET.mode === "host" && NET.localLocked && NET.remoteLocked) {
        beginBlindReveal();
      }
    } else if (t === "revealReq" && NET.mode === "client" && NET.status === "picking") {
      NET.send({ t: "reveal", hero: NET._localPickHero || null });
    } else if (t === "reveal" && NET.mode === "host" && NET.status === "picking") {
      finalizeBlindMatch(msg.hero || null);
    } else if (t === "start" && NET.mode === "client") {
      NET.hostHero = msg.hostHero || NET.hostHero;
      NET.clientHero = msg.clientHero || NET.clientHero;
      if (typeof msg.hostName === "string") NET.hostName = NET.sanitizeName(msg.hostName);
      if (typeof msg.clientName === "string") NET.clientName = NET.sanitizeName(msg.clientName);
      NET.status = "ingame";
      NET.resetLockstep(msg.seed, msg.hz, msg.delay);
      notify();
      if (typeof NET.onStartMatch === "function") {
        NET.onStartMatch("red", NET.hostHero, NET.clientHero, NET.seed);
      }
    } else if (t === "turn" && NET.isOnline() && NET.status === "ingame") {
      var k = Math.floor(Number(msg.k));
      if (!isFinite(k) || k < 0) return;
      var remoteTeam = NET.localTeam === "blue" ? "red" : "blue";
      var cleanEv = null;
      if (Array.isArray(msg.ev) && msg.ev.length) {
        cleanEv = [];
        for (var ei = 0; ei < msg.ev.length; ei++) {
          var se = sanitizeEvent(msg.ev[ei]);
          if (se) cleanEv.push(se);
        }
        if (!cleanEv.length) cleanEv = null;
      }
      var frame = {
        mx: q2(clamp(Number(msg.mx) || 0, -1, 1)),
        my: q2(clamp(Number(msg.my) || 0, -1, 1)),
        f: (typeof msg.f === "number" && isFinite(msg.f)) ? q3(msg.f) : null,
        ak: msg.ak ? 1 : 0,
        am: (msg.ak && (msg.am === 1 || msg.am === 2)) ? msg.am : 0,
        aa: (msg.ak && typeof msg.aa === "number" && isFinite(msg.aa)) ? q3(msg.aa) : null,
        ev: cleanEv
      };
      if (!NET.turnBuf[k]) NET.turnBuf[k] = {};
      NET.turnBuf[k][remoteTeam] = frame;
      if (typeof msg.ck === "number" && typeof msg.cs === "number") {
        NET.remoteChecksums[Math.floor(msg.ck)] = msg.cs;
        NET.verifyChecksum(Math.floor(msg.ck));
      }
    } else if (t === "ping") {
      NET.send({ t: "pong", ts: msg.ts });
    } else if (t === "pong" && NET.mode === "host") {
      var rtt = Math.max(1, Date.now() - (Number(msg.ts) || Date.now()));
      NET.latency = rtt;
      NET.send({ t: "rtt", ms: rtt });
      notify();
    } else if (t === "rtt" && NET.mode === "client") {
      NET.latency = Math.max(1, Number(msg.ms) || 0);
      notify();
    } else if (t === "full" && NET.mode === "client") {
      cleanupPeer();
      resetState("房間已滿，無法加入");
      notify();
    } else if (t === "bye") {
      if (NET.mode === "host" && NET.status !== "ingame") {
        if (NET.status === "picking") {
          handleMatchDisconnect("紅隊已離開房間，已返回連線房間");
        } else {
          clearTimers();
          if (NET.conn) { try { NET.conn.close(); } catch (e) {} NET.conn = null; }
          NET.connected = false;
          NET.status = "waiting";
          NET.clientReady = false;
          NET.clientName = "";
          NET.latency = -1;
          NET.errorMsg = "紅隊已離開房間，等待新玩家加入…";
          notify();
        }
      } else {
        handleMatchDisconnect("房主已關閉房間");
      }
    }
  }

  function bindHostConnection(conn) {
    NET.conn = conn;
    conn.on("open", function () {
      NET.connected = true;
      NET.status = "connected";
      NET.clientReady = false;
      NET.errorMsg = "";
      startPingLoop();
      NET.send({
        t: "lobby",
        hostName: NET.hostName,
        clientName: NET.clientName,
        clientReady: NET.clientReady
      });
      notify();
    });
    conn.on("data", handleData);
    conn.on("close", function () {
      if (NET.mode !== "host") return;
      if (NET.status === "ingame" || NET.status === "picking") {
        handleMatchDisconnect("紅隊已斷線，已返回主畫面");
      } else {
        clearTimers();
        NET.conn = null;
        NET.connected = false;
        NET.clientReady = false;
        NET.clientName = "";
        NET.status = "waiting";
        NET.latency = -1;
        NET.errorMsg = "紅隊已離開房間，可等待重新加入";
        notify();
      }
    });
    conn.on("error", function () {
      if (NET.mode !== "host") return;
      if (NET.status === "ingame" || NET.status === "picking") handleMatchDisconnect("連線發生錯誤，已返回主畫面");
    });
  }

  NET.createRoom = function (hostHeroId, hostName) {
    if (typeof Peer === "undefined") {
      resetState("連線元件（PeerJS）載入失敗，請確認網路後重整頁面");
      notify();
      return false;
    }
    cleanupPeer();
    NET._hostRetryCount = 0;
    var cleanHostName = NET.sanitizeName(hostName);
    function startHostPeer() {
      NET.mode = "host";
      NET.localTeam = "blue";
      NET.hostName = cleanHostName;
      NET.clientName = "";
      NET.clientReady = false;
      NET.hostHero = hostHeroId || "ranged";
      NET.clientHero = "ranged";
      NET.status = "creating";
      NET.connected = false;
      NET.latency = -1;
      NET.errorMsg = "";
      NET.turnBuf = {};
      NET.pendingEvents = [];
      NET.roomCode = NET.genRoomCode(5);
      notify();

      NET._connectTimer = setTimeout(function () {
        if (NET.mode === "host" && NET.status === "creating") {
          cleanupPeer();
          resetState("建立房間逾時，請檢查網路後重試");
          notify();
        }
      }, 12000);

      var peer = new Peer(NET.peerIdPrefix + NET.roomCode);
      NET.peer = peer;
      peer.on("open", function () {
        if (NET.peer !== peer) return;
        clearTimers();
        NET.status = "waiting";
        NET.errorMsg = "";
        notify();
      });
      peer.on("connection", function (conn) {
        if (NET.peer !== peer) return;
        if (NET.conn && NET.conn.open) {
          conn.on("open", function () {
            try { conn.send({ t: "full" }); } catch (e) {}
            setTimeout(function () { try { conn.close(); } catch (e) {} }, 120);
          });
          return;
        }
        bindHostConnection(conn);
      });
      peer.on("error", function (err) {
        if (NET.peer !== peer) return;
        if (err && err.type === "unavailable-id" && NET._hostRetryCount < 1) {
          NET._hostRetryCount++;
          cleanupPeer();
          startHostPeer();
          return;
        }
        var wasActive = NET.status === "ingame" || NET.status === "picking";
        cleanupPeer();
        var msg = mapPeerError(err);
        resetState(msg);
        notify();
        if (wasActive && typeof NET.onDisconnect === "function") NET.onDisconnect(msg);
      });
      peer.on("disconnected", function () {
        if (NET.peer !== peer) return;
        if (NET.status === "creating") {
          cleanupPeer();
          resetState("信令伺服器連線中斷，請重試");
          notify();
        }
      });
    }
    startHostPeer();
    return true;
  };

  NET.joinRoom = function (rawCode, clientHeroId, clientName) {
    if (typeof Peer === "undefined") {
      resetState("連線元件（PeerJS）載入失敗，請確認網路後重整頁面");
      notify();
      return false;
    }
    var code = NET.normalizeCode(rawCode);
    if (code.length < 4 || code.length > 6) {
      resetState("請輸入 4–6 碼房號");
      notify();
      return false;
    }
    cleanupPeer();
    NET.mode = "client";
    NET.localTeam = "red";
    NET.roomCode = code;
    NET.clientName = NET.sanitizeName(clientName);
    NET.hostName = "";
    NET.clientReady = false;
    NET.clientHero = clientHeroId || "ranged";
    NET.hostHero = "ranged";
    NET.status = "joining";
    NET.connected = false;
    NET.latency = -1;
    NET.errorMsg = "";
    NET.turnBuf = {};
    NET.pendingEvents = [];
    notify();

    NET._connectTimer = setTimeout(function () {
      if (NET.mode === "client" && NET.status === "joining") {
        cleanupPeer();
        resetState("找不到房號或連線逾時，請確認房號與網路");
        notify();
      }
    }, 12000);

    var peer = new Peer();
    NET.peer = peer;
    peer.on("open", function () {
      if (NET.peer !== peer) return;
      var conn = peer.connect(NET.peerIdPrefix + code, { label: "rel", reliable: true, serialization: "json" });
      NET.conn = conn;
      conn.on("open", function () {
        if (NET.conn !== conn) return;
        clearTimers();
        NET.connected = true;
        NET.status = "connected";
        NET.errorMsg = "";
        NET.send({ t: "hello", name: NET.clientName });
        notify();
      });
      conn.on("data", handleData);
      conn.on("close", function () {
        if (NET.mode !== "client") return;
        handleMatchDisconnect("與房主連線中斷，已退回單人模式");
      });
      conn.on("error", function () {
        if (NET.mode !== "client") return;
        handleMatchDisconnect("連線發生錯誤，已退回單人模式");
      });
    });
    peer.on("error", function (err) {
      if (NET.peer !== peer) return;
      var wasActive = NET.status === "ingame" || NET.status === "picking";
      cleanupPeer();
      var msg = mapPeerError(err);
      resetState(msg);
      notify();
      if (wasActive && typeof NET.onDisconnect === "function") NET.onDisconnect(msg);
    });
    return true;
  };

  NET.leaveRoom = function (reasonMsg, silent) {
    NET.send({ t: "bye" });
    cleanupPeer();
    resetState("");
    NET.errorMsg = reasonMsg || "";
    notify();
    if (!silent && typeof NET.onDisconnect === "function") {
      NET.onDisconnect(reasonMsg || "已離開線上房間");
    }
  };

  NET.setLocalPick = function (heroId) {
    if (heroId && typeof ARCHETYPES !== "undefined" && ARCHETYPES[heroId]) {
      NET._localPickHero = heroId;
    }
  };

  NET.setPlayerName = function (rawName) {
    var clean = NET.sanitizeName(rawName);
    if (NET.mode === "host") NET.hostName = clean;
    else if (NET.mode === "client") NET.clientName = clean;
    if (NET.isOnline() && NET.connected) {
      NET.send({ t: "name", name: clean });
    }
    notify();
    return clean;
  };

  NET.setClientReady = function (ready) {
    if (NET.mode !== "client" || !NET.connected || NET.status !== "connected") return false;
    NET.clientReady = !!ready;
    NET.send({ t: "ready", ready: NET.clientReady });
    notify();
    return true;
  };

  NET.enterBlindPick = function (durSec) {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "connected" || !NET.clientReady) return false;
    var dur = Math.max(10, Math.floor(Number(durSec) || 60));
    NET.status = "picking";
    NET.localLocked = false;
    NET.remoteLocked = false;
    NET._localPickHero = null;
    NET._launchInProgress = false;
    NET.pickDuration = dur;
    NET.pickDeadline = Date.now() + dur * 1000;
    NET.send({ t: "enterPick", dur: dur, hostName: NET.hostName, clientName: NET.clientName });
    notify();
    if (typeof NET.onEnterPick === "function") NET.onEnterPick(dur);
    return true;
  };

  NET.lockBlindPick = function (heroId) {
    if (!NET.isOnline() || !NET.connected || NET.status !== "picking") return false;
    if (NET.localLocked) return false;
    if (heroId && typeof ARCHETYPES !== "undefined" && ARCHETYPES[heroId]) {
      NET._localPickHero = heroId;
    }
    NET.localLocked = true;
    // 盲選鎖定封包只通知已鎖定，絕不夾帶 heroId
    NET.send({ t: "lock" });
    if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
    notify();
    if (NET.mode === "host" && NET.localLocked && NET.remoteLocked) {
      beginBlindReveal();
    }
    return true;
  };

  NET.triggerPickTimeout = function () {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "picking") return false;
    beginBlindReveal();
    return true;
  };

  NET.startOnlineMatch = function () {
    return NET.enterBlindPick(60);
  };
})();
