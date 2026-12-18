"use strict";
/* assets/js/net.js — 任務五十五：線上 1v1 連線模組（PeerJS 房主制 Host-Client，階段一）
   職責：PeerJS 房號建立/加入、斷線重整、選角同步、25Hz 客戶端輸入回傳、
        20Hz 房主狀態快照與 Client 線性插值（lerp）、Ping/Pong 延遲量測。
   設計保留 team / slot 鍵值結構，方便未來擴充 5v5。 */

var NET = window.NET = {
  mode: "offline",          // "offline" | "host" | "client"
  status: "idle",           // "idle" | "creating" | "waiting" | "joining" | "connected" | "ingame" | "error"
  roomCode: "",
  peerIdPrefix: "moba-proto-",
  connected: false,
  latency: -1,
  localTeam: "blue",        // "blue" (offline/host) | "red" (client)
  hostHero: "ranged",
  clientHero: "ranged",
  errorMsg: "",
  peer: null,
  conn: null,
  fastConn: null,
  remoteInputs: {},         // keyed by team: { red: { moveX, moveY, facing, moving, ts } }
  interpTargets: {},        // Client-side per-team snapshot targets
  lastSnapshot: null,
  _pingTimer: 0,
  _connectTimer: 0,
  _lastInputSentAt: 0,
  _lastSnapSentAt: 0,
  _lastInputSig: "",
  _lastChargeAimAt: 0,
  _inputSeq: 0,
  _snapSeq: 0,
  _lastRecvInputSeq: 0,
  _lastRecvSnapSeq: 0,
  _snapDirty: false,
  _hostRetryCount: 0,
  _clientMinionMap: {},
  _clientProjMap: {},
  _clientAoeMap: {},
  _lastHeroItemsSig: {},
  onStateChange: null,
  onStartMatch: null,
  onDisconnect: null,
  onAction: null,
  onWinner: null,
  onShopSync: null
};

(function () {
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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
  }

  var FOX_ULT_WAVE_TIMES = [0, 0.16, 0.32, 0.48, 0.64, 1, 1.16, 1.32, 1.48, 1.64, 2, 2.16, 2.32, 2.48, 2.64];
  var FOX_ULT_SEGMENTS = [
    [0, 100], [92, 192], [184, 284], [276, 376], [368, 460],
    [0, 100], [92, 192], [184, 284], [276, 376], [368, 460],
    [0, 100], [92, 192], [184, 284], [276, 376], [368, 460]
  ];

  function cleanupPeer() {
    clearTimers();
    if (NET.fastConn) {
      try { NET.fastConn.close(); } catch (e) {}
      NET.fastConn = null;
    }
    if (NET.conn) {
      try { NET.conn.close(); } catch (e) {}
      NET.conn = null;
    }
    if (NET.peer) {
      try { NET.peer.destroy(); } catch (e) {}
      NET.peer = null;
    }
  }

  function resetState(errMsg) {
    NET.mode = "offline";
    NET.status = errMsg ? "error" : "idle";
    NET.connected = false;
    NET.roomCode = "";
    NET.latency = -1;
    NET.localTeam = "blue";
    NET.errorMsg = errMsg || "";
    NET.remoteInputs = {};
    NET.interpTargets = {};
    NET.lastSnapshot = null;
    NET._lastInputSentAt = 0;
    NET._lastSnapSentAt = 0;
    NET._lastInputSig = "";
    NET._lastChargeAimAt = 0;
    NET._inputSeq = 0;
    NET._snapSeq = 0;
    NET._lastRecvInputSeq = 0;
    NET._lastRecvSnapSeq = 0;
    NET._snapDirty = false;
    NET._clientMinionMap = {};
    NET._clientProjMap = {};
    NET._clientAoeMap = {};
    NET._lastHeroItemsSig = {};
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

  NET.sendFast = function (payload) {
    if (NET.fastConn && NET.fastConn.open) {
      try {
        NET.fastConn.send(payload);
        return true;
      } catch (e) {}
    }
    return NET.send(payload);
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
    var wasInGame = NET.status === "ingame";
    cleanupPeer();
    resetState(reasonMsg || "連線已中斷");
    notify();
    if (wasInGame && typeof NET.onDisconnect === "function") {
      NET.onDisconnect(reasonMsg || "對方已斷線，已返回主選單");
    }
  }

  function handleData(msg) {
    if (!msg || typeof msg !== "object") return;
    var t = msg.t;
    if (t === "hello" && NET.mode === "host") {
      if (msg.hero && typeof ARCHETYPES !== "undefined" && ARCHETYPES[msg.hero]) {
        NET.clientHero = msg.hero;
      }
      NET.send({ t: "lobby", hostHero: NET.hostHero, clientHero: NET.clientHero });
      notify();
    } else if (t === "lobby" && NET.mode === "client") {
      if (msg.hostHero) NET.hostHero = msg.hostHero;
      if (msg.clientHero) NET.clientHero = msg.clientHero;
      notify();
    } else if (t === "pick") {
      if (msg.team === "blue" && msg.hero) NET.hostHero = msg.hero;
      else if (msg.team === "red" && msg.hero) NET.clientHero = msg.hero;
      notify();
    } else if (t === "start" && NET.mode === "client") {
      NET.hostHero = msg.hostHero || NET.hostHero;
      NET.clientHero = msg.clientHero || NET.clientHero;
      NET.status = "ingame";
      NET.interpTargets = {};
      NET.lastSnapshot = null;
      NET._inputSeq = 0;
      NET._snapSeq = 0;
      NET._lastRecvInputSeq = 0;
      NET._lastRecvSnapSeq = 0;
      NET._snapDirty = false;
      NET._clientMinionMap = {};
      NET._clientProjMap = {};
      NET._clientAoeMap = {};
      NET._lastHeroItemsSig = {};
      notify();
      if (typeof NET.onStartMatch === "function") {
        NET.onStartMatch("red", NET.hostHero, NET.clientHero);
      }
    } else if (t === "input" && NET.mode === "host") {
      if (typeof msg.q === "number") {
        if (msg.q < NET._lastRecvInputSeq) return;
        NET._lastRecvInputSeq = msg.q;
      }
      var mx = clamp(Number(msg.mx) || 0, -1, 1);
      var my = clamp(Number(msg.my) || 0, -1, 1);
      NET.remoteInputs.red = {
        moveX: mx,
        moveY: my,
        facing: (typeof msg.f === "number" && isFinite(msg.f)) ? msg.f : null,
        moving: !!msg.mv,
        atkHeld: !!msg.ak,
        atkAngle: (typeof msg.aa === "number" && isFinite(msg.aa)) ? msg.aa : null,
        ts: Date.now()
      };
    } else if (t === "act" && NET.mode === "host") {
      if (typeof NET.onAction === "function") NET.onAction("red", msg);
    } else if (t === "snap" && NET.mode === "client") {
      if (typeof msg.q === "number") {
        if (msg.q < NET._lastRecvSnapSeq) return;
        NET._lastRecvSnapSeq = msg.q;
      }
      NET.lastSnapshot = msg;
      NET._snapDirty = true;
      if (Array.isArray(msg.h)) {
        for (var i = 0; i < msg.h.length; i++) {
          var hd = msg.h[i];
          if (hd && hd.tm) NET.interpTargets[hd.tm] = hd;
        }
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
        clearTimers();
        if (NET.conn) { try { NET.conn.close(); } catch (e) {} NET.conn = null; }
        NET.connected = false;
        NET.status = "waiting";
        NET.latency = -1;
        NET.errorMsg = "紅隊已離開房間，等待新玩家加入…";
        notify();
      } else {
        handleMatchDisconnect("對方已離開房間");
      }
    }
  }

  function bindHostConnection(conn) {
    NET.conn = conn;
    conn.on("open", function () {
      NET.connected = true;
      NET.status = "connected";
      NET.errorMsg = "";
      startPingLoop();
      NET.send({ t: "lobby", hostHero: NET.hostHero, clientHero: NET.clientHero });
      notify();
    });
    conn.on("data", handleData);
    conn.on("close", function () {
      if (NET.mode !== "host") return;
      if (NET.status === "ingame") {
        handleMatchDisconnect("紅隊已斷線，已返回主選單");
      } else {
        clearTimers();
        NET.conn = null;
        NET.connected = false;
        NET.status = "waiting";
        NET.latency = -1;
        NET.errorMsg = "紅隊已離開房間，可等待重新加入";
        notify();
      }
    });
    conn.on("error", function () {
      if (NET.mode !== "host") return;
      if (NET.status === "ingame") handleMatchDisconnect("連線發生錯誤，已返回主選單");
    });
  }

  NET.createRoom = function (hostHeroId) {
    if (typeof Peer === "undefined") {
      resetState("連線元件（PeerJS）載入失敗，請確認網路後重整頁面");
      notify();
      return false;
    }
    cleanupPeer();
    NET._hostRetryCount = 0;
    function startHostPeer() {
      NET.mode = "host";
      NET.localTeam = "blue";
      NET.hostHero = hostHeroId || "ranged";
      NET.clientHero = "ranged";
      NET.status = "creating";
      NET.connected = false;
      NET.latency = -1;
      NET.errorMsg = "";
      NET.remoteInputs = {};
      NET.interpTargets = {};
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
        if (conn.label === "fast") {
          if (NET.conn && conn.peer === NET.conn.peer) {
            if (NET.fastConn && NET.fastConn !== conn) { try { NET.fastConn.close(); } catch (e) {} }
            NET.fastConn = conn;
            conn.on("data", handleData);
            conn.on("close", function () { if (NET.fastConn === conn) NET.fastConn = null; });
            conn.on("error", function () { if (NET.fastConn === conn) NET.fastConn = null; });
          } else {
            try { conn.close(); } catch (e) {}
          }
          return;
        }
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
        var wasInGame = NET.status === "ingame";
        cleanupPeer();
        var msg = mapPeerError(err);
        resetState(msg);
        notify();
        if (wasInGame && typeof NET.onDisconnect === "function") NET.onDisconnect(msg);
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

  NET.joinRoom = function (rawCode, clientHeroId) {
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
    NET.clientHero = clientHeroId || "ranged";
    NET.hostHero = "ranged";
    NET.status = "joining";
    NET.connected = false;
    NET.latency = -1;
    NET.errorMsg = "";
    NET.remoteInputs = {};
    NET.interpTargets = {};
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
        NET.send({ t: "hello", hero: NET.clientHero });
        try {
          var fc = peer.connect(NET.peerIdPrefix + code, { label: "fast", reliable: false, serialization: "json" });
          NET.fastConn = fc;
          fc.on("data", handleData);
          fc.on("close", function () { if (NET.fastConn === fc) NET.fastConn = null; });
          fc.on("error", function () { if (NET.fastConn === fc) NET.fastConn = null; });
        } catch (e) { NET.fastConn = null; }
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
      var wasInGame = NET.status === "ingame";
      cleanupPeer();
      var msg = mapPeerError(err);
      resetState(msg);
      notify();
      if (wasInGame && typeof NET.onDisconnect === "function") NET.onDisconnect(msg);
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

  NET.sendHeroPick = function (heroId) {
    if (!heroId) return;
    if (NET.mode === "host") {
      NET.hostHero = heroId;
      NET.send({ t: "pick", team: "blue", hero: heroId });
      notify();
    } else if (NET.mode === "client") {
      NET.clientHero = heroId;
      NET.send({ t: "pick", team: "red", hero: heroId });
      notify();
    }
  };

  NET.startOnlineMatch = function () {
    if (NET.mode !== "host" || !NET.connected) return false;
    NET.status = "ingame";
    NET.remoteInputs = {};
    NET._inputSeq = 0;
    NET._snapSeq = 0;
    NET._lastRecvInputSeq = 0;
    NET._lastRecvSnapSeq = 0;
    NET._snapDirty = false;
    NET._clientMinionMap = {};
    NET._clientProjMap = {};
    NET._clientAoeMap = {};
    NET._lastHeroItemsSig = {};
    NET.send({ t: "start", hostHero: NET.hostHero, clientHero: NET.clientHero });
    notify();
    if (typeof NET.onStartMatch === "function") {
      NET.onStartMatch("blue", NET.hostHero, NET.clientHero);
    }
    return true;
  };

  NET.sendAction = function (op, data) {
    if (NET.mode !== "client" || !NET.connected || NET.status !== "ingame") return false;
    var pkt = { t: "act", op: op };
    if (data && typeof data === "object") {
      if (data.key != null) pkt.key = String(data.key);
      if (data.kind != null) pkt.kind = String(data.kind);
      if (data.itemId != null) pkt.itemId = String(data.itemId);
      if (typeof data.slotIndex === "number") pkt.slotIndex = data.slotIndex;
      if (data.held != null) pkt.held = data.held ? 1 : 0;
      if (typeof data.angle === "number" && isFinite(data.angle)) pkt.angle = Math.round(data.angle * 1000) / 1000;
      if (typeof data.x === "number" && isFinite(data.x)) pkt.x = Math.round(data.x * 10) / 10;
      if (typeof data.y === "number" && isFinite(data.y)) pkt.y = Math.round(data.y * 10) / 10;
    }
    return NET.send(pkt);
  };

  NET.sendChargeAim = function (key, angle) {
    if (NET.mode !== "client" || !NET.connected || NET.status !== "ingame") return;
    var now = Date.now();
    if (now - NET._lastChargeAimAt < 50) return;
    NET._lastChargeAimAt = now;
    NET.sendAction("chargeAim", { key: key, angle: angle });
  };

  NET.sendClientInput = function (mx, my, facing, moving, atkHeld, atkAngle) {
    if (NET.mode !== "client" || !NET.connected || NET.status !== "ingame") return;
    var now = Date.now();
    var rmx = Math.round((mx || 0) * 1000) / 1000;
    var rmy = Math.round((my || 0) * 1000) / 1000;
    var rf = (facing != null && isFinite(facing)) ? Math.round(facing * 1000) / 1000 : null;
    var mv = moving ? 1 : 0;
    var ak = atkHeld ? 1 : 0;
    var aa = (atkAngle != null && isFinite(atkAngle)) ? Math.round(atkAngle * 1000) / 1000 : null;
    var sig = rmx + "," + rmy + "," + rf + "," + mv + "," + ak + "," + aa;
    var interval = (sig !== NET._lastInputSig && mv === 0) ? 25 : 40;   // ~25Hz，停止瞬間加速補發
    if (now - NET._lastInputSentAt < interval) return;
    NET._lastInputSentAt = now;
    NET._lastInputSig = sig;
    NET.sendFast({ t: "input", q: ++NET._inputSeq, mx: rmx, my: rmy, f: rf, mv: mv, ak: ak, aa: aa });
  };

  function r1(v) { return Math.round((v || 0) * 10) / 10; }
  function r2(v) { return Math.round((v || 0) * 100) / 100; }
  function r3(v) { return Math.round((v || 0) * 1000) / 1000; }
  function remSec(until, gt) { return until > gt ? r2(until - gt) : 0; }

  NET.sendHostSnapshot = function (gameState, force) {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "ingame" || !gameState) return;
    var now = Date.now();
    if (!force && now - NET._lastSnapSentAt < 45) return;   // ~22Hz 狀態快照（不可靠頻道無隊頭阻塞）
    NET._lastSnapSentAt = now;
    var gt = gameState.time || 0;
    var heroesPayload = [];
    for (var i = 0; i < gameState.heroes.length; i++) {
      var h = gameState.heroes[i];
      var cds = h.cds || {};
      var cdt = h.cdTotals || {};
      var ucd = h.utilCds || {};
      var sr = h.skillRanks || {};
      heroesPayload.push({
        tm: h.team,
        a: h.archetype,
        x: r1(h.x),
        y: r1(h.y),
        f: r3(h.facing),
        wp: r2(h.walkPhase),
        mv: h.moving ? 1 : 0,
        hp: r1(h.hp),
        mhp: Math.round(h.maxHp),
        mp: r1(h.mp),
        mmp: Math.round(h.maxMp),
        sh: Math.round(h.shield || 0),
        lv: h.level,
        xp: Math.round(h.xp || 0),
        xpn: Math.round(h.xpNext || 0),
        g: Math.floor(h.gold || 0),
        it: (h.items || []).slice(),
        sp: h.skillPoints || 0,
        sr: [sr.q || 0, sr.w || 0, sr.e || 0, sr.r || 0],
        cd: [r2(cds.q), r2(cds.w), r2(cds.e), r2(cds.r)],
        cdt: [r2(cdt.q || 1), r2(cdt.w || 1), r2(cdt.e || 1), r2(cdt.r || 1)],
        ucd: [r2(ucd.heal), r2(ucd.flicker)],
        bb: remSec(h.blueBuffUntil || 0, gt),
        rb: remSec(h.redBuffUntil || 0, gt),
        rc: h.recallActive ? 1 : 0,
        rct: r2(h.recallTimer),
        rec: remSec(h.recoveryUntil || 0, gt),
        al: h.alive ? 1 : 0,
        rsp: r1(h.respawn),
        k: h.kills || 0,
        d: h.deaths || 0,
        st: remSec(h.stunUntil || 0, gt),
        sl: remSec(h.slowUntil || 0, gt),
        sp2: remSec(h.sleepUntil || 0, gt),
        ps: remSec(h.poisonUntil || 0, gt),
        kc: h.kongChargingQ ? r2(h.kongChargeTime) : 0,
        kr2: h.kongChargedAtkReady ? 1 : 0,
        sc: h.samusChargingQ ? r2(h.samusChargeTime) : 0,
        sb: h.samusBeam ? [r3(h.samusBeam.angle), r2(h.samusBeam.t)] : null,
        fs: remSec(h.foxShieldUntil || 0, gt),
        fq: h.foxSquadron ? [r1(h.foxSquadron.ox), r1(h.foxSquadron.oy), r3(h.foxSquadron.angle), r2(h.foxSquadron.t), h.foxSquadron.waves || 0, r1(h.foxSquadron.dur || 3.0)] : null,
        kw: h.kongWindup ? [r1(h.kongWindup.ox), r1(h.kongWindup.oy), r3(h.kongWindup.angle), r2(h.kongWindup.t), r2(h.kongWindup.dur), r1(h.kongWindup.len), r1(h.kongWindup.halfW)] : null,
        kl: h.kongLaunch ? [r1(h.kongLaunch.targetX), r1(h.kongLaunch.targetY), h.kongLaunch.phase === "cast" ? 0 : 1, r2(h.kongLaunch.t), r2(h.kongLaunch.castDur)] : null
      });
    }

    var structsPayload = [];
    var blueH = gameState.heroes[0], redH = gameState.heroes[1];
    for (var si = 0; si < gameState.structures.length; si++) {
      var s = gameState.structures[si];
      var tc = s.currentTarget === blueH ? "b" : (s.currentTarget === redH ? "r" : "");
      structsPayload.push([Math.round(s.hp), Math.round(s.maxHp), s.alive ? 1 : 0, s.stackCount || 0, tc]);
    }

    var minionsPayload = [];
    for (var mi = 0; mi < gameState.minions.length; mi++) {
      var m = gameState.minions[mi];
      if (!m || !m.alive) continue;
      if (!m.id) m.id = "m" + (++gameState._nextNetId);
      minionsPayload.push([
        m.id,
        m.team === "blue" ? 0 : 1,
        m.type === "melee" ? 0 : (m.type === "caster" ? 1 : 2),
        r1(m.x), r1(m.y), r2(m.facing),
        Math.round(m.hp), Math.round(m.maxHp), m.moving ? 1 : 0
      ]);
    }

    var monstersPayload = [];
    var mons = gameState.monsters || [];
    for (var moi = 0; moi < mons.length; moi++) {
      var mon = mons[moi];
      monstersPayload.push([
        r1(mon.x), r1(mon.y), r2(mon.facing),
        Math.round(mon.hp), Math.round(mon.maxHp),
        mon.alive ? 1 : 0,
        mon.alive ? 0 : r1(Math.max(0, (mon.respawnAt || 0) - gt))
      ]);
    }

    var projsPayload = [];
    var projs = gameState.projectiles || [];
    for (var pi = 0; pi < projs.length; pi++) {
      var p = projs[pi];
      if (!p) continue;
      if (!p._nid) p._nid = ++gameState._nextNetId;
      projsPayload.push([
        p._nid,
        p.team === "blue" ? 0 : 1,
        p.kind || "basic",
        r1(p.x), r1(p.y),
        Math.round(p.vx || 0), Math.round(p.vy || 0),
        r1(p.radius || 7),
        r2(p.angle != null ? p.angle : Math.atan2(p.vy || 0, p.vx || 1)),
        p.color || "",
        p.foxLaser ? 1 : 0,
        p.fullCharge ? 1 : 0,
        p.crit ? 1 : 0
      ]);
    }

    var aoesPayload = [];
    var aoes = gameState.aoes || [];
    for (var ai = 0; ai < aoes.length && aoesPayload.length < 18; ai++) {
      var a = aoes[ai];
      if (!a || a.kind === "heroAfterimage" || a.kind === "foxAfterimage" || a.kind === "sheikAfterimage") continue;
      if (!a._nid) a._nid = ++gameState._nextNetId;
      aoesPayload.push([
        a._nid, a.kind,
        a.team === "blue" ? 0 : (a.team === "red" ? 1 : 2),
        r1(a.x), r1(a.y), r1(a.r || 0), r2(a.t || 0), r2(a.dur || 0.4),
        r2(a.angle || 0), a.seg0 || 0, a.seg1 || 0, a.halfW || 0, a.len || 0,
        a.arc ? r2(a.arc) : 0, a.final ? 1 : 0
      ]);
    }

    var pickupsPayload = [];
    var pks = gameState.pickups || [];
    for (var pki = 0; pki < pks.length; pki++) {
      var pk = pks[pki];
      if (!pk || !pk.alive) continue;
      pickupsPayload.push([r1(pk.x), r1(pk.y), pk.team === "blue" ? 0 : 1, r1(Math.max(0, (pk.expires || 0) - gt))]);
    }

    var pktSnap = {
      t: "snap",
      q: ++NET._snapSeq,
      gt: r2(gt),
      kb: gameState.kills ? gameState.kills.blue : 0,
      kr: gameState.kills ? gameState.kills.red : 0,
      win: gameState.winner || null,
      h: heroesPayload,
      st: structsPayload,
      mn: minionsPayload,
      mo: monstersPayload,
      pr: projsPayload,
      ao: aoesPayload,
      pk: pickupsPayload
    };
    if (force) NET.send(pktSnap);
    else NET.sendFast(pktSnap);
  };

  NET.applyClientSnapshotInterpolation = function (gameState, dt) {
    if (NET.mode !== "client" || !gameState) return;
    var stepDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    var i;
    var alpha = 1 - Math.exp(-16 * stepDt);

    // 1. 每幀平滑推進與衰減（未收到新快照時，依速度外推彈體、持續推進地面效果時間）
    for (i = 0; i < gameState.heroes.length; i++) {
      var hf = gameState.heroes[i];
      hf.flash = Math.max(0, (hf.flash || 0) - stepDt);
      if (hf.foxSquadron) {
        hf.foxSquadron.t += stepDt;
        if (hf.foxSquadron.t >= hf.foxSquadron.dur) hf.foxSquadron = null;
      }
      if (hf.kongWindup) hf.kongWindup.t += stepDt;
      if (hf.moving) hf.walkPhase = (hf.walkPhase || 0) + stepDt * 10;
      if (hf._tx != null) {
        var hdx = hf._tx - hf.x, hdy = hf._ty - hf.y;
        if (hdx * hdx + hdy * hdy > 240 * 240) { hf.x = hf._tx; hf.y = hf._ty; }
        else { hf.x += hdx * alpha; hf.y += hdy * alpha; }
        if (typeof hf._tf === "number") hf.facing += angDiff(hf._tf, hf.facing) * alpha;
      }
    }
    for (i = 0; i < gameState.structures.length; i++) gameState.structures[i].flash = Math.max(0, (gameState.structures[i].flash || 0) - stepDt);
    for (i = 0; i < gameState.minions.length; i++) {
      var mf = gameState.minions[i];
      mf.flash = Math.max(0, (mf.flash || 0) - stepDt);
      if (mf.moving) mf.walkPhase = (mf.walkPhase || 0) + stepDt * 8;
      if (mf._tx != null) {
        var mfdx = mf._tx - mf.x, mfdy = mf._ty - mf.y;
        if (mfdx * mfdx + mfdy * mfdy > 200 * 200) { mf.x = mf._tx; mf.y = mf._ty; }
        else { mf.x += mfdx * alpha; mf.y += mfdy * alpha; }
        if (typeof mf._tf === "number") mf.facing += angDiff(mf._tf, mf.facing) * alpha;
      }
    }
    for (i = 0; i < (gameState.monsters || []).length; i++) {
      var monf = gameState.monsters[i];
      monf.flash = Math.max(0, (monf.flash || 0) - stepDt);
      if (monf.alive && monf._tx != null) {
        var modfx = monf._tx - monf.x, modfy = monf._ty - monf.y;
        if (modfx * modfx + modfy * modfy > 200 * 200) { monf.x = monf._tx; monf.y = monf._ty; }
        else { monf.x += modfx * alpha; monf.y += modfy * alpha; }
        if (typeof monf._tf === "number") monf.facing += angDiff(monf._tf, monf.facing) * alpha;
      }
    }
    var curProjs = gameState.projectiles || [];
    for (i = 0; i < curProjs.length; i++) {
      var cp = curProjs[i];
      cp.x += (cp.vx || 0) * stepDt;
      cp.y += (cp.vy || 0) * stepDt;
      if (!cp.trail) cp.trail = [];
      cp.trail.push({ x: cp.x, y: cp.y });
      if (cp.trail.length > 8) cp.trail.shift();
    }
    var curAoes = gameState.aoes || [];
    for (i = curAoes.length - 1; i >= 0; i--) {
      curAoes[i].t += stepDt;
      if (curAoes[i].t >= curAoes[i].dur) {
        if (curAoes[i]._nid) delete NET._clientAoeMap[curAoes[i]._nid];
        curAoes.splice(i, 1);
      }
    }

    // 2. 僅在收到新快照時套用權威狀態與溫和校正
    if (!NET._snapDirty || !NET.lastSnapshot) return;
    NET._snapDirty = false;
    var snapRoot = NET.lastSnapshot;
    var gt = typeof snapRoot.gt === "number" ? snapRoot.gt : (gameState.time || 0);
    gameState.time = gt;
    if (gameState.kills) {
      if (typeof snapRoot.kb === "number") gameState.kills.blue = snapRoot.kb;
      if (typeof snapRoot.kr === "number") gameState.kills.red = snapRoot.kr;
    }

    var itemsChanged = false, goldChanged = false;
    for (i = 0; i < gameState.heroes.length; i++) {
      var h = gameState.heroes[i];
      var snap = NET.interpTargets[h.team];
      if (!snap) continue;
      if (h._tx == null) { h.x = snap.x; h.y = snap.y; if (typeof snap.f === "number") h.facing = snap.f; }
      h._tx = snap.x;
      h._ty = snap.y;
      if (typeof snap.f === "number") h._tf = snap.f;
      h.moving = !!snap.mv;
      if (!h.moving && typeof snap.wp === "number") h.walkPhase = snap.wp;

      if (snap.hp < h.hp - 1) h.flash = 0.08;
      h.hp = snap.hp;
      h.maxHp = snap.mhp;
      h.mp = snap.mp;
      h.maxMp = snap.mmp;
      h.shield = snap.sh || 0;
      h.level = snap.lv;
      if (typeof snap.xp === "number") h.xp = snap.xp;
      if (typeof snap.xpn === "number") h.xpNext = snap.xpn;
      if (typeof snap.g === "number") {
        if (h === gameState.player && Math.floor(h.gold || 0) !== snap.g) goldChanged = true;
        h.gold = snap.g;
      }
      if (typeof snap.sp === "number") h.skillPoints = snap.sp;
      if (Array.isArray(snap.sr)) {
        h.skillRanks = { q: snap.sr[0] || 0, w: snap.sr[1] || 0, e: snap.sr[2] || 0, r: snap.sr[3] || 0 };
      }
      if (Array.isArray(snap.cd)) {
        h.cds = { q: snap.cd[0] || 0, w: snap.cd[1] || 0, e: snap.cd[2] || 0, r: snap.cd[3] || 0 };
      }
      if (Array.isArray(snap.cdt)) {
        h.cdTotals = { q: snap.cdt[0] || 1, w: snap.cdt[1] || 1, e: snap.cdt[2] || 1, r: snap.cdt[3] || 1 };
      }
      if (Array.isArray(snap.ucd)) {
        if (!h.utilCds) h.utilCds = { heal: 0, flicker: 0 };
        h.utilCds.heal = snap.ucd[0] || 0;
        h.utilCds.flicker = snap.ucd[1] || 0;
      }
      h.alive = !!snap.al;
      h.respawn = snap.rsp || 0;
      if (typeof snap.k === "number") h.kills = snap.k;
      if (typeof snap.d === "number") h.deaths = snap.d;
      h.blueBuffUntil = (snap.bb > 0) ? gt + snap.bb : 0;
      h.redBuffUntil = (snap.rb > 0) ? gt + snap.rb : 0;
      h.recallActive = !!snap.rc;
      h.recallTimer = snap.rct || 0;
      h.recoveryUntil = (snap.rec > 0) ? gt + snap.rec : 0;
      h.stunUntil = (snap.st > 0) ? gt + snap.st : 0;
      h.slowUntil = (snap.sl > 0) ? gt + snap.sl : 0;
      h.sleepUntil = (snap.sp2 > 0) ? gt + snap.sp2 : 0;
      h.poisonUntil = (snap.ps > 0) ? gt + snap.ps : 0;
      h.kongChargingQ = (snap.kc || 0) > 0;
      h.kongChargeTime = snap.kc || 0;
      h.kongChargedAtkReady = !!snap.kr2;
      h.samusChargingQ = (snap.sc || 0) > 0;
      h.samusChargeTime = snap.sc || 0;
      h.samusBeam = snap.sb ? { angle: snap.sb[0], targetAngle: snap.sb[0], t: snap.sb[1], dur: 2.6, tickAt: 0 } : null;
      h.foxShieldUntil = (snap.fs > 0) ? gt + snap.fs : 0;

      if (snap.fq) {
        h.foxSquadron = {
          ox: snap.fq[0], oy: snap.fq[1], angle: snap.fq[2],
          t: snap.fq[3], waves: snap.fq[4], dur: snap.fq[5] || 3.0,
          halfW: 60, len: 460, waveTimes: FOX_ULT_WAVE_TIMES, segments: FOX_ULT_SEGMENTS
        };
      } else h.foxSquadron = null;

      if (snap.kw) {
        h.kongWindup = {
          ox: snap.kw[0], oy: snap.kw[1], angle: snap.kw[2],
          t: snap.kw[3], dur: snap.kw[4], len: snap.kw[5], halfW: snap.kw[6]
        };
      } else h.kongWindup = null;

      if (snap.kl) {
        h.kongLaunch = {
          targetX: snap.kl[0], targetY: snap.kl[1],
          phase: snap.kl[2] === 0 ? "cast" : "fly",
          t: snap.kl[3], castDur: snap.kl[4]
        };
      } else h.kongLaunch = null;

      if (Array.isArray(snap.it)) {
        var itSig = snap.it.join(",");
        if (NET._lastHeroItemsSig[h.team] !== itSig) {
          NET._lastHeroItemsSig[h.team] = itSig;
          h.items = snap.it.slice();
          if (typeof recalcHeroItems === "function") recalcHeroItems(h);
          h.hp = snap.hp;
          h.maxHp = snap.mhp;
          h.mp = snap.mp;
          h.maxMp = snap.mmp;
          if (h === gameState.player) itemsChanged = true;
        }
      }
    }
    if ((itemsChanged || goldChanged) && typeof NET.onShopSync === "function") {
      NET.onShopSync(itemsChanged, goldChanged);
    }

    // 防禦塔與主堡同步
    if (Array.isArray(snapRoot.st)) {
      var blueH = gameState.heroes[0], redH = gameState.heroes[1];
      for (var si = 0; si < snapRoot.st.length && si < gameState.structures.length; si++) {
        var stArr = snapRoot.st[si], st = gameState.structures[si];
        if (!stArr || !st) continue;
        if (stArr[0] < st.hp - 1) st.flash = 0.08;
        st.hp = stArr[0];
        st.maxHp = stArr[1];
        st.alive = !!stArr[2];
        st.stackCount = stArr[3] || 0;
        var tgt = stArr[4] === "b" ? blueH : (stArr[4] === "r" ? redH : null);
        st.currentTarget = tgt;
        st.stackTarget = st.stackCount > 0 ? tgt : null;
      }
    }

    // 小兵同步（依 id 新增 / 設定插值目標 / 移除）
    if (Array.isArray(snapRoot.mn)) {
      var seenM = {}, nextMinions = [];
      for (var mi = 0; mi < snapRoot.mn.length; mi++) {
        var ma = snapRoot.mn[mi];
        var mid = ma[0];
        seenM[mid] = true;
        var m = NET._clientMinionMap[mid];
        var mTeam = ma[1] === 0 ? "blue" : "red";
        var mType = ma[2] === 0 ? "melee" : (ma[2] === 1 ? "caster" : "siege");
        if (!m) {
          m = {
            id: mid, kind: "minion", type: mType, team: mTeam,
            x: ma[3], y: ma[4], _tx: ma[3], _ty: ma[4], _tf: ma[5],
            r: mType === "siege" ? 26 : (mType === "caster" ? 15 : 17),
            facing: ma[5], hp: ma[6], maxHp: ma[7], moving: !!ma[8],
            alive: true, flash: 0, walkPhase: Math.random() * 6,
            slowUntil: 0, slowFactor: 0, stunUntil: 0, shield: 0, shieldUntil: 0,
            sleepUntil: 0, poisonUntil: 0, redBurnUntil: 0, toadShieldUntil: 0, speedBuffUntil: 0
          };
          NET._clientMinionMap[mid] = m;
        } else {
          m._tx = ma[3]; m._ty = ma[4]; m._tf = ma[5];
          if (ma[6] < m.hp - 1) m.flash = 0.08;
          m.hp = ma[6]; m.maxHp = ma[7]; m.moving = !!ma[8];
        }
        nextMinions.push(m);
      }
      for (var mk in NET._clientMinionMap) {
        if (!seenM[mk]) delete NET._clientMinionMap[mk];
      }
      gameState.minions = nextMinions;
    }

    // 野怪同步
    if (Array.isArray(snapRoot.mo) && gameState.monsters) {
      for (var moi = 0; moi < snapRoot.mo.length && moi < gameState.monsters.length; moi++) {
        var moa = snapRoot.mo[moi], mon = gameState.monsters[moi];
        if (!moa || !mon) continue;
        var monAlive = !!moa[5];
        if (monAlive) {
          if (!mon.alive) { mon.x = moa[0]; mon.y = moa[1]; mon.facing = moa[2]; }
          mon._tx = moa[0]; mon._ty = moa[1]; mon._tf = moa[2];
          if (moa[3] < mon.hp - 1) mon.flash = 0.08;
        }
        mon.hp = moa[3];
        mon.maxHp = moa[4];
        mon.alive = monAlive;
        mon.respawnAt = monAlive ? 0 : (gt + (moa[6] || 0));
      }
    }

    // 彈體同步（依 _nid 新增 / 溫和誤差校正 / 移除；不硬拉回舊座標）
    if (Array.isArray(snapRoot.pr)) {
      var seenP = {}, nextProjs = [];
      for (var pi = 0; pi < snapRoot.pr.length; pi++) {
        var pa = snapRoot.pr[pi];
        var pid = pa[0];
        seenP[pid] = true;
        var pr = NET._clientProjMap[pid];
        var pTeam = pa[1] === 0 ? "blue" : "red";
        if (!pr) {
          pr = {
            _nid: pid, team: pTeam, kind: pa[2],
            x: pa[3], y: pa[4], vx: pa[5], vy: pa[6],
            radius: pa[7], angle: pa[8], color: pa[9],
            foxLaser: !!pa[10], fullCharge: !!pa[11], crit: !!pa[12],
            trail: [{ x: pa[3], y: pa[4] }]
          };
          NET._clientProjMap[pid] = pr;
        } else {
          pr.vx = pa[5]; pr.vy = pa[6]; pr.angle = pa[8];
          var pdx = pa[3] - pr.x, pdy = pa[4] - pr.y;
          var perr2 = pdx * pdx + pdy * pdy;
          if (perr2 >= 160 * 160) {
            pr.x = pa[3]; pr.y = pa[4];
          } else {
            var corr = perr2 < 40 * 40 ? 0.22 : 0.48;
            pr.x += pdx * corr;
            pr.y += pdy * corr;
          }
        }
        nextProjs.push(pr);
      }
      for (var pk in NET._clientProjMap) {
        if (!seenP[pk]) delete NET._clientProjMap[pk];
      }
      gameState.projectiles = nextProjs;
    }

    // 地面效果與領域同步（煙霧、炸彈、流星預警、轟炸段閃光等）
    if (Array.isArray(snapRoot.ao)) {
      var seenA = {}, nextAoes = [];
      for (var ai = 0; ai < snapRoot.ao.length; ai++) {
        var aa = snapRoot.ao[ai];
        var aid = aa[0];
        seenA[aid] = true;
        var ao = NET._clientAoeMap[aid];
        var aTeam = aa[2] === 0 ? "blue" : (aa[2] === 1 ? "red" : "neutral");
        if (!ao) {
          ao = {
            _nid: aid, kind: aa[1], team: aTeam,
            x: aa[3], y: aa[4], r: aa[5], t: aa[6], dur: aa[7],
            angle: aa[8], seg0: aa[9], seg1: aa[10], halfW: aa[11], len: aa[12],
            arc: aa[13] || 0, final: !!aa[14]
          };
          NET._clientAoeMap[aid] = ao;
        } else {
          ao.x = aa[3]; ao.y = aa[4];
          if (Math.abs(aa[6] - ao.t) > 0.12) ao.t = aa[6];
        }
        nextAoes.push(ao);
      }
      for (var ak in NET._clientAoeMap) {
        if (!seenA[ak]) delete NET._clientAoeMap[ak];
      }
      gameState.aoes = nextAoes;
    }

    // 拾取物（碧姬 R 大桃子）同步
    if (Array.isArray(snapRoot.pk)) {
      var nextPickups = [];
      for (var pki = 0; pki < snapRoot.pk.length; pki++) {
        var pka = snapRoot.pk[pki];
        nextPickups.push({
          kind: "peachPickup",
          team: pka[2] === 0 ? "blue" : "red",
          x: pka[0], y: pka[1], r: 26, alive: true,
          expires: gt + (pka[3] || 0)
        });
      }
      gameState.pickups = nextPickups;
    }

    // 勝負結算同步
    if (snapRoot.win && gameState.mode !== "ended" && typeof NET.onWinner === "function") {
      NET.onWinner(snapRoot.win);
    }
  };
})();
