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
  remoteInputs: {},         // keyed by team: { red: { moveX, moveY, facing, moving, ts } }
  interpTargets: {},        // Client-side per-team snapshot targets
  lastSnapshot: null,
  _pingTimer: 0,
  _connectTimer: 0,
  _lastInputSentAt: 0,
  _lastSnapSentAt: 0,
  _lastInputSig: "",
  _hostRetryCount: 0,
  onStateChange: null,
  onStartMatch: null,
  onDisconnect: null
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
      notify();
      if (typeof NET.onStartMatch === "function") {
        NET.onStartMatch("red", NET.hostHero, NET.clientHero);
      }
    } else if (t === "input" && NET.mode === "host") {
      var mx = clamp(Number(msg.mx) || 0, -1, 1);
      var my = clamp(Number(msg.my) || 0, -1, 1);
      NET.remoteInputs.red = {
        moveX: mx,
        moveY: my,
        facing: (typeof msg.f === "number" && isFinite(msg.f)) ? msg.f : null,
        moving: !!msg.mv,
        ts: Date.now()
      };
    } else if (t === "snap" && NET.mode === "client") {
      NET.lastSnapshot = msg;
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
      var conn = peer.connect(NET.peerIdPrefix + code, { reliable: true, serialization: "json" });
      NET.conn = conn;
      conn.on("open", function () {
        if (NET.conn !== conn) return;
        clearTimers();
        NET.connected = true;
        NET.status = "connected";
        NET.errorMsg = "";
        NET.send({ t: "hello", hero: NET.clientHero });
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
    NET.send({ t: "start", hostHero: NET.hostHero, clientHero: NET.clientHero });
    notify();
    if (typeof NET.onStartMatch === "function") {
      NET.onStartMatch("blue", NET.hostHero, NET.clientHero);
    }
    return true;
  };

  NET.sendClientInput = function (mx, my, facing, moving) {
    if (NET.mode !== "client" || !NET.connected || NET.status !== "ingame") return;
    var now = Date.now();
    var rmx = Math.round((mx || 0) * 1000) / 1000;
    var rmy = Math.round((my || 0) * 1000) / 1000;
    var rf = (facing != null && isFinite(facing)) ? Math.round(facing * 1000) / 1000 : null;
    var mv = moving ? 1 : 0;
    var sig = rmx + "," + rmy + "," + rf + "," + mv;
    var interval = (sig !== NET._lastInputSig && mv === 0) ? 25 : 40;   // ~25Hz，停止瞬間加速補發
    if (now - NET._lastInputSentAt < interval) return;
    NET._lastInputSentAt = now;
    NET._lastInputSig = sig;
    NET.send({ t: "input", mx: rmx, my: rmy, f: rf, mv: mv });
  };

  NET.sendHostSnapshot = function (gameState) {
    if (NET.mode !== "host" || !NET.connected || NET.status !== "ingame" || !gameState) return;
    var now = Date.now();
    if (now - NET._lastSnapSentAt < 50) return;   // ~20Hz 狀態快照
    NET._lastSnapSentAt = now;
    var heroesPayload = [];
    for (var i = 0; i < gameState.heroes.length; i++) {
      var h = gameState.heroes[i];
      heroesPayload.push({
        tm: h.team,
        a: h.archetype,
        x: Math.round(h.x * 10) / 10,
        y: Math.round(h.y * 10) / 10,
        f: Math.round((h.facing || 0) * 1000) / 1000,
        wp: Math.round((h.walkPhase || 0) * 100) / 100,
        mv: h.moving ? 1 : 0,
        hp: Math.round(h.hp * 10) / 10,
        mhp: Math.round(h.maxHp),
        mp: Math.round(h.mp * 10) / 10,
        mmp: Math.round(h.maxMp),
        lv: h.level,
        al: h.alive ? 1 : 0,
        sh: Math.round(h.shield || 0)
      });
    }
    NET.send({
      t: "snap",
      gt: Math.round(gameState.time * 100) / 100,
      kb: gameState.kills ? gameState.kills.blue : 0,
      kr: gameState.kills ? gameState.kills.red : 0,
      h: heroesPayload
    });
  };

  NET.applyClientSnapshotInterpolation = function (gameState, dt) {
    if (NET.mode !== "client" || !gameState || !NET.lastSnapshot) return;
    var snapRoot = NET.lastSnapshot;
    if (typeof snapRoot.gt === "number") gameState.time = snapRoot.gt;
    if (gameState.kills) {
      if (typeof snapRoot.kb === "number") gameState.kills.blue = snapRoot.kb;
      if (typeof snapRoot.kr === "number") gameState.kills.red = snapRoot.kr;
    }
    var alpha = 1 - Math.exp(-16 * Math.min(0.05, Math.max(0.001, dt || 0.016)));
    for (var i = 0; i < gameState.heroes.length; i++) {
      var h = gameState.heroes[i];
      var snap = NET.interpTargets[h.team];
      if (!snap) continue;
      var dx = snap.x - h.x, dy = snap.y - h.y;
      if (dx * dx + dy * dy > 240 * 240) {
        h.x = snap.x;
        h.y = snap.y;
      } else {
        h.x += dx * alpha;
        h.y += dy * alpha;
      }
      if (typeof snap.f === "number") {
        h.facing += angDiff(snap.f, h.facing) * alpha;
      }
      h.moving = !!snap.mv;
      if (h.moving) h.walkPhase = (h.walkPhase || 0) + (dt || 0.016) * 10;
      else if (typeof snap.wp === "number") h.walkPhase = snap.wp;
      h.hp = snap.hp;
      h.maxHp = snap.mhp;
      h.mp = snap.mp;
      h.maxMp = snap.mmp;
      h.level = snap.lv;
      h.alive = !!snap.al;
      h.shield = snap.sh || 0;
    }
  };
})();
