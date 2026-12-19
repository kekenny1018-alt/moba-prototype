"use strict";
/* assets/js/net.js — v1.1-m：PeerJS 線上自訂對戰（首版 2v2：B1/B2/R1/R2）星狀拓撲＋幀同步（Lockstep）引擎
   職責：房主制 4 格等待房間、換位互換、加/刪標準電腦、開戰門檻與鎖定、
        多端盲選協定、matchConfig 凍結、30Hz Lockstep 輸入收集/廣播與 Checksum 核對。 */

var NET = window.NET = {
  SLOT_IDS: ["B1", "B2", "R1", "R2"],
  SLOT_TEAM: { B1: "blue", B2: "blue", R1: "red", R2: "red" },
  mode: "offline",          // "offline" | "host" | "client"
  status: "idle",           // "idle" | "creating" | "waiting" | "joining" | "connected" | "picking" | "ingame" | "error"
  roomCode: "",
  peerIdPrefix: "moba-proto-",
  connected: false,
  latency: -1,
  localPeerId: "host",
  localSlotId: "B1",
  localTeam: "blue",        // 隨座位動態更新
  localName: "",
  hostName: "",
  clientName: "",
  clientReady: false,
  roomLocked: false,
  slots: {},                // keyed by B1/B2/R1/R2
  matchConfig: null,        // 凍結陣容 { seed, hz, delay, diffKey, slots: [...] }
  humanSlotIds: [],         // 本局所有真人 slotId（決定 Lockstep 等待集合）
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
  _revealMap: {},
  _nextGuestSeq: 0,
  errorMsg: "",
  peer: null,
  conn: null,               // 客端指向房主連線；房主指向首條在線客端連線（相容）
  conns: {},                // 房主端：{ [peerId]: conn }
  peerLatencies: {},        // 房主端：{ [peerId]: ms }
  disconnectedPeers: {},    // 房主端對戰中斷線記錄：{ [peerId]: true }
  seed: 0,
  lockstepHz: (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30),
  inputDelay: (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3),
  turnBuf: {},              // keyed by tick: { [slotId]: frame }
  _hostCollect: {},         // 房主端收集緩衝：keyed by tick: { [slotId]: frame }
  pendingEvents: [],        // 本機離散事件佇列
  sentUpTo: -1,
  waitingSince: 0,
  pendingChecksum: null,    // { ck: tick, cs: checksum }
  localChecksums: {},       // keyed by tick: { cs, diag }
  remoteChecksums: {},      // keyed by tick: checksum
  desyncCount: 0,
  lastDesyncTick: -1,
  stats: null,
  _pingTimer: 0,
  _connectTimer: 0,
  _hostRetryCount: 0,
  onStateChange: null,
  onEnterPick: null,
  onPickUpdate: null,
  onStartMatch: null,
  onDisconnect: null,
  onDesync: null,
  onPeerNotice: null
};

(function () {
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var SLOT_IDS = NET.SLOT_IDS;
  var SLOT_TEAM = NET.SLOT_TEAM;
  var JOIN_PRIORITY = ["R1", "R2", "B2", "B1"];

  function q1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function q2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function q3(v) { return Math.round((Number(v) || 0) * 1000) / 1000; }

  function makeEmptyFrame() {
    return { mx: 0, my: 0, f: null, ak: 0, aa: null, am: 0, ev: null };
  }

  function makeEmptyStats() {
    return {
      rttLast: -1,
      rttAvg: -1,
      rttMax: 0,
      rttSamples: [],
      waitFrames: 0,
      waitEvents: 0,
      waitMsTotal: 0,
      waitMsMax: 0,
      _curWaitStart: 0,
      catchupFrames: 0,
      renderSlowFrames: 0,
      ticksRun: 0,
      checksumOk: 0,
      _lastOkTick: -1
    };
  }
  NET.stats = makeEmptyStats();

  NET.recordRttSample = function (ms) {
    var v = Math.round(Number(ms) || 0);
    if (!isFinite(v) || v <= 0) return;
    if (!NET.stats) NET.stats = makeEmptyStats();
    var st = NET.stats;
    st.rttLast = v;
    if (v > st.rttMax) st.rttMax = v;
    st.rttSamples.push(v);
    if (st.rttSamples.length > 15) st.rttSamples.shift();
    var sum = 0;
    for (var i = 0; i < st.rttSamples.length; i++) sum += st.rttSamples[i];
    st.rttAvg = Math.round(sum / st.rttSamples.length);
  };

  NET.recordLockstepFrame = function (renderDt, stepsRun, waited, nowMs) {
    if (!NET.stats) NET.stats = makeEmptyStats();
    var st = NET.stats;
    var now = (typeof nowMs === "number" && nowMs > 0) ? nowMs : Date.now();
    if (renderDt > 0.05) st.renderSlowFrames++;
    if (stepsRun > 0) {
      st.ticksRun += stepsRun;
      if (stepsRun >= 2) st.catchupFrames++;
    }
    if (waited) {
      st.waitFrames++;
      if (!st._curWaitStart) {
        st._curWaitStart = now;
        st.waitEvents++;
      }
    } else if (st._curWaitStart > 0) {
      var dur = Math.max(0, now - st._curWaitStart);
      st.waitMsTotal += dur;
      if (dur > st.waitMsMax) st.waitMsMax = dur;
      st._curWaitStart = 0;
    }
  };

  NET.getNetStats = function () {
    if (!NET.stats) NET.stats = makeEmptyStats();
    var st = NET.stats;
    var curWaitMs = st._curWaitStart > 0 ? Math.max(0, Date.now() - st._curWaitStart) : 0;
    var waitMsTotal = st.waitMsTotal + curWaitMs;
    var waitMsMax = Math.max(st.waitMsMax, curWaitMs);
    var cause = "同步順暢";
    if (NET.desyncCount > 0) cause = "同步失配";
    else if (st.waitFrames >= 6 && (st.rttAvg >= 150 || st.rttMax >= 260)) cause = "高網路延遲";
    else if (st.waitFrames >= 6) cause = "同步等待輸入";
    else if (st.renderSlowFrames >= 12 && st.waitFrames < 6) cause = "本機渲染掉幀";
    return {
      role: NET.mode,
      peers: NET.mode === "host" ? hostActivePeerIds().length : (NET.connected ? 1 : 0),
      rttLast: st.rttLast,
      rttAvg: st.rttAvg,
      rttMax: st.rttMax,
      waitFrames: st.waitFrames,
      waitEvents: st.waitEvents,
      waitMsTotal: Math.round(waitMsTotal),
      waitMsMax: Math.round(waitMsMax),
      catchupFrames: st.catchupFrames,
      renderSlowFrames: st.renderSlowFrames,
      ticksRun: st.ticksRun,
      checksumOk: st.checksumOk,
      desyncCount: NET.desyncCount,
      lastDesyncTick: NET.lastDesyncTick,
      cause: cause
    };
  };

  function makeSlotObj(slotId) {
    return {
      slotId: slotId,
      team: SLOT_TEAM[slotId] || "blue",
      type: "empty",        // "human" | "bot" | "empty"
      peerId: null,
      name: "",
      isBot: false,
      heroId: null,
      locked: false,
      online: true
    };
  }

  function makeDefaultSlots() {
    var out = {};
    for (var i = 0; i < SLOT_IDS.length; i++) {
      out[SLOT_IDS[i]] = makeSlotObj(SLOT_IDS[i]);
    }
    return out;
  }

  function cloneSlot(s, slotId) {
    var id = slotId || (s && s.slotId) || "B1";
    var base = makeSlotObj(id);
    if (!s || typeof s !== "object") return base;
    base.team = SLOT_TEAM[id] || "blue";
    base.type = (s.type === "human" || s.type === "bot") ? s.type : "empty";
    base.peerId = (base.type === "human" && s.peerId) ? String(s.peerId) : null;
    base.isBot = base.type === "bot";
    base.name = base.type === "empty" ? "" : (NET.sanitizeName(s.name) || (base.isBot ? "標準電腦" : (base.team === "red" ? "紅方玩家" : "藍方玩家")));
    base.heroId = (s.heroId && typeof s.heroId === "string") ? s.heroId : null;
    base.locked = !!s.locked;
    base.online = s.online !== false;
    return base;
  }

  function serializeSlots() {
    var out = {};
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var id = SLOT_IDS[i];
      out[id] = cloneSlot(NET.slots[id], id);
    }
    return out;
  }

  function applySlots(rawSlots) {
    if (!rawSlots || typeof rawSlots !== "object") return;
    var next = makeDefaultSlots();
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var id = SLOT_IDS[i];
      next[id] = cloneSlot(rawSlots[id], id);
    }
    NET.slots = next;
    syncLocalSlotMeta();
  }

  function findSlotByPeerId(peerId) {
    if (!peerId) return null;
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var s = NET.slots[SLOT_IDS[i]];
      if (s && s.type === "human" && s.peerId === peerId) return s;
    }
    return null;
  }

  function syncLocalSlotMeta() {
    var mySlot = findSlotByPeerId(NET.localPeerId);
    if (mySlot) {
      NET.localSlotId = mySlot.slotId;
      NET.localTeam = mySlot.team;
      NET.localLocked = !!mySlot.locked;
    }
    var hostSlot = findSlotByPeerId("host");
    NET.hostName = hostSlot ? hostSlot.name : NET.hostName;
    var firstGuest = null;
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var sl = NET.slots[SLOT_IDS[i]];
      if (sl && sl.type === "human" && sl.peerId !== "host") { firstGuest = sl; break; }
    }
    NET.clientName = firstGuest ? firstGuest.name : "";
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

  function sanitizeFrame(msg) {
    var cleanEv = null;
    if (Array.isArray(msg.ev) && msg.ev.length) {
      cleanEv = [];
      for (var ei = 0; ei < msg.ev.length; ei++) {
        var se = sanitizeEvent(msg.ev[ei]);
        if (se) cleanEv.push(se);
      }
      if (!cleanEv.length) cleanEv = null;
    }
    return {
      mx: q2(clamp(Number(msg.mx) || 0, -1, 1)),
      my: q2(clamp(Number(msg.my) || 0, -1, 1)),
      f: (typeof msg.f === "number" && isFinite(msg.f)) ? q3(msg.f) : null,
      ak: msg.ak ? 1 : 0,
      am: (msg.ak && (msg.am === 1 || msg.am === 2)) ? msg.am : 0,
      aa: (msg.ak && typeof msg.aa === "number" && isFinite(msg.aa)) ? q3(msg.aa) : null,
      ev: cleanEv
    };
  }

  NET.isOnline = function () {
    return NET.mode === "host" || NET.mode === "client";
  };
  NET.isHost = function () { return NET.mode === "host"; };
  NET.isClient = function () { return NET.mode === "client"; };

  NET.getSlotCounts = function () {
    var blue = 0, red = 0, humans = 0, bots = 0, onlineHumans = 0;
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var s = NET.slots[SLOT_IDS[i]];
      if (!s || s.type === "empty") continue;
      if (s.team === "blue") blue++; else red++;
      if (s.type === "human") {
        humans++;
        if (s.online !== false) onlineHumans++;
      } else if (s.type === "bot") {
        bots++;
      }
    }
    return {
      blue: blue,
      red: red,
      humans: humans,
      onlineHumans: onlineHumans,
      bots: bots,
      canStart: blue >= 1 && red >= 1,
      isAsymmetric: blue >= 1 && red >= 1 && blue !== red,
      modeLabel: blue + "v" + red
    };
  };

  NET.getLockProgress = function () {
    var locked = 0, total = 0;
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var s = NET.slots[SLOT_IDS[i]];
      if (s && s.type === "human" && s.online !== false) {
        total++;
        if (s.locked) locked++;
      }
    }
    return { locked: locked, total: total };
  };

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
    if (NET.conns) {
      for (var pid in NET.conns) {
        try { if (NET.conns[pid]) NET.conns[pid].close(); } catch (e) {}
      }
    }
    NET.conns = {};
    if (NET.conn) {
      try { NET.conn.close(); } catch (e) {}
      NET.conn = null;
    }
    if (NET.peer) {
      try { NET.peer.destroy(); } catch (e) {}
      NET.peer = null;
    }
  }

  function hostActivePeerIds() {
    var list = [];
    for (var pid in NET.conns) {
      var c = NET.conns[pid];
      if (c && c.open) list.push(pid);
    }
    return list;
  }

  function syncHostConnectedFlag() {
    if (NET.mode !== "host") return;
    var active = hostActivePeerIds();
    NET.conn = active.length ? NET.conns[active[0]] : null;
    NET.connected = active.length > 0;
    if (!NET.connected) NET.latency = -1;
  }

  function sendToConn(conn, payload) {
    if (!conn || !conn.open) return false;
    try { conn.send(payload); return true; } catch (e) { return false; }
  }

  function broadcastFromHost(payload, excludePeerId) {
    if (NET.mode !== "host") return;
    for (var pid in NET.conns) {
      if (excludePeerId && pid === excludePeerId) continue;
      sendToConn(NET.conns[pid], payload);
    }
  }

  NET.send = function (payload) {
    if (NET.mode === "host") {
      broadcastFromHost(payload);
      return true;
    }
    return sendToConn(NET.conn, payload);
  };

  function emitNotice(msg) {
    if (typeof NET.onPeerNotice === "function" && msg) NET.onPeerNotice(msg);
  }

  function notify() {
    if (typeof NET.onStateChange === "function") NET.onStateChange(NET);
  }

  function makeHostBundleTemplate(slotIds) {
    var out = {};
    for (var i = 0; i < slotIds.length; i++) out[slotIds[i]] = makeEmptyFrame();
    return out;
  }

  NET.resetLockstep = function (seedOrConfig, hz, delay) {
    var defHz = (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30);
    var defDelay = (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3);
    var cfg = (seedOrConfig && typeof seedOrConfig === "object") ? seedOrConfig : null;
    var seed = cfg ? cfg.seed : seedOrConfig;
    var useHz = cfg ? cfg.hz : hz;
    var useDelay = cfg ? cfg.delay : delay;
    NET.seed = (seed >>> 0) || 0x12345678;
    NET.lockstepHz = (typeof useHz === "number" && useHz > 0) ? useHz : defHz;
    NET.inputDelay = (typeof useDelay === "number" && useDelay >= 0) ? Math.floor(useDelay) : defDelay;
    NET.turnBuf = {};
    NET._hostCollect = {};
    NET.pendingEvents = [];
    NET.waitingSince = 0;
    NET.pendingChecksum = null;
    NET.localChecksums = {};
    NET.remoteChecksums = {};
    NET.disconnectedPeers = {};
    NET.desyncCount = 0;
    NET.lastDesyncTick = -1;
    NET.stats = makeEmptyStats();
    var humans = [];
    if (cfg && Array.isArray(cfg.slots)) {
      for (var i = 0; i < cfg.slots.length; i++) {
        if (!cfg.slots[i].isBot) humans.push(cfg.slots[i].slotId);
      }
    } else {
      for (var j = 0; j < SLOT_IDS.length; j++) {
        var sl = NET.slots[SLOT_IDS[j]];
        if (sl && sl.type === "human") humans.push(sl.slotId);
      }
    }
    if (!humans.length) humans = ["B1"];
    NET.humanSlotIds = humans;
    for (var k = 0; k < NET.inputDelay; k++) {
      NET.turnBuf[k] = makeHostBundleTemplate(NET.humanSlotIds);
    }
    NET.sentUpTo = NET.inputDelay - 1;
  };

  function resetState(errMsg) {
    NET.mode = "offline";
    NET.status = errMsg ? "error" : "idle";
    NET.connected = false;
    NET.roomCode = "";
    NET.latency = -1;
    NET.localPeerId = "host";
    NET.localSlotId = "B1";
    NET.localTeam = "blue";
    NET.hostName = "";
    NET.clientName = "";
    NET.clientReady = false;
    NET.roomLocked = false;
    NET.slots = makeDefaultSlots();
    NET.matchConfig = null;
    NET.humanSlotIds = [];
    NET.localLocked = false;
    NET.remoteLocked = false;
    NET.pickDeadline = 0;
    NET._localPickHero = null;
    NET._launchInProgress = false;
    NET._launchSeed = 0;
    NET._revealMap = {};
    NET.errorMsg = errMsg || "";
    NET.seed = 0;
    NET.turnBuf = {};
    NET._hostCollect = {};
    NET.pendingEvents = [];
    NET.peerLatencies = {};
    NET.disconnectedPeers = {};
    NET.sentUpTo = -1;
    NET.waitingSince = 0;
    NET.pendingChecksum = null;
    NET.localChecksums = {};
    NET.remoteChecksums = {};
    NET.desyncCount = 0;
    NET.lastDesyncTick = -1;
    NET.stats = makeEmptyStats();
  }

  function sendPingOnce() {
    if (NET.mode !== "host") return;
    var active = hostActivePeerIds();
    if (!active.length) return;
    broadcastFromHost({ t: "ping", ts: Date.now() });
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
      NET.onDisconnect(reasonMsg || "連線已中斷，已返回房間頁");
    }
  }

  function broadcastLobbyState() {
    if (NET.mode !== "host") return;
    syncHostConnectedFlag();
    syncLocalSlotMeta();
    if (NET.status === "waiting" || NET.status === "connected") {
      NET.status = NET.connected ? "connected" : "waiting";
    }
    broadcastFromHost({
      t: "lobbyState",
      slots: serializeSlots(),
      roomLocked: NET.roomLocked
    });
    notify();
  }

  function pickRandomHeroExcluding(usedIds) {
    var pool = (typeof ARCHETYPES !== "undefined") ? Object.keys(ARCHETYPES) : ["ranged"];
    if (!pool.length) return "ranged";
    var avail = pool.filter(function (id) { return !usedIds || usedIds.indexOf(id) < 0; });
    var pickPool = avail.length ? avail : pool;
    return pickPool[Math.floor(Math.random() * pickPool.length)];
  }

  function allOnlineHumansLocked() {
    var total = 0, locked = 0;
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var s = NET.slots[SLOT_IDS[i]];
      if (s && s.type === "human" && s.online !== false) {
        total++;
        if (s.locked) locked++;
      }
    }
    return total > 0 && locked >= total;
  }

  function tryFlushHostTick(k) {
    if (NET.mode !== "host" || NET.status !== "ingame") return false;
    var bucket = NET._hostCollect[k];
    if (!bucket) return false;
    // 對已斷線的真人座位自動補空幀，避免整場卡死
    for (var i = 0; i < NET.humanSlotIds.length; i++) {
      var sid = NET.humanSlotIds[i];
      if (!bucket[sid]) {
        var cfgSlot = findConfigSlot(sid);
        if (cfgSlot && cfgSlot.peerId && cfgSlot.peerId !== "host" && NET.disconnectedPeers[cfgSlot.peerId]) {
          bucket[sid] = makeEmptyFrame();
        }
      }
      if (!bucket[sid]) return false;
    }
    delete NET._hostCollect[k];
    NET.turnBuf[k] = bucket;
    var pkt = { t: "tick", k: k, frames: bucket };
    if (NET.pendingChecksum) {
      pkt.ck = NET.pendingChecksum.ck;
      pkt.cs = NET.pendingChecksum.cs;
      NET.pendingChecksum = null;
    }
    broadcastFromHost(pkt);
    return true;
  }

  function findConfigSlot(slotId) {
    if (!NET.matchConfig || !Array.isArray(NET.matchConfig.slots)) return null;
    for (var i = 0; i < NET.matchConfig.slots.length; i++) {
      if (NET.matchConfig.slots[i].slotId === slotId) return NET.matchConfig.slots[i];
    }
    return null;
  }

  function flushAllPendingHostTicks() {
    if (NET.mode !== "host" || NET.status !== "ingame") return;
    var keys = Object.keys(NET._hostCollect);
    for (var i = 0; i < keys.length; i++) {
      tryFlushHostTick(Number(keys[i]));
    }
  }

  function finalizeCustomMatch() {
    if (NET.mode !== "host" || NET.status !== "picking") return;
    if (NET._revealTimer) { clearTimeout(NET._revealTimer); NET._revealTimer = 0; }
    var seed = NET._launchSeed || (((Math.random() * 0xFFFFFFFF) >>> 0) || 0x9E3779B9);
    var validArch = function (id) { return !!(id && typeof ARCHETYPES !== "undefined" && ARCHETYPES[id]); };
    var usedByTeam = { blue: [], red: [] };
    var frozenSlots = [];
    // 先確定真人選擇
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var sid = SLOT_IDS[i];
      var sl = NET.slots[sid];
      if (!sl || sl.type === "empty") continue;
      if (sl.type === "human") {
        var chosen = (sl.peerId === "host") ? NET._localPickHero : NET._revealMap[sl.peerId];
        var hId = validArch(chosen) ? chosen : pickRandomHeroExcluding(usedByTeam[sl.team]);
        usedByTeam[sl.team].push(hId);
        sl.heroId = hId;
        frozenSlots.push({
          slotId: sl.slotId,
          team: sl.team,
          heroId: hId,
          isBot: false,
          peerId: sl.peerId,
          name: sl.name || (sl.team === "red" ? "紅方玩家" : "藍方玩家")
        });
      }
    }
    // 再由房主統一隨機抽取所有標準電腦英雄（避免同隊重複、完全不碰 Lockstep PRNG）
    for (var j = 0; j < SLOT_IDS.length; j++) {
      var sid2 = SLOT_IDS[j];
      var sl2 = NET.slots[sid2];
      if (!sl2 || sl2.type !== "bot") continue;
      var botHero = pickRandomHeroExcluding(usedByTeam[sl2.team]);
      usedByTeam[sl2.team].push(botHero);
      sl2.heroId = botHero;
      frozenSlots.push({
        slotId: sl2.slotId,
        team: sl2.team,
        heroId: botHero,
        isBot: true,
        peerId: null,
        name: sl2.name || "標準電腦"
      });
    }
    // 依固定座位序 B1, B2, R1, R2 排序
    frozenSlots.sort(function (a, b) {
      return SLOT_IDS.indexOf(a.slotId) - SLOT_IDS.indexOf(b.slotId);
    });
    var hz = (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30);
    var delay = (typeof LOCKSTEP_INPUT_DELAY !== "undefined" ? LOCKSTEP_INPUT_DELAY : 3);
    var matchConfig = {
      seed: seed >>> 0,
      hz: hz,
      delay: delay,
      diffKey: "normal",
      slots: frozenSlots
    };
    NET.matchConfig = matchConfig;
    NET._launchInProgress = false;
    NET.status = "ingame";
    NET.resetLockstep(matchConfig);
    broadcastFromHost({ t: "start", matchConfig: matchConfig });
    notify();
    if (typeof NET.onStartMatch === "function") {
      NET.onStartMatch(matchConfig);
    }
  }

  function beginBlindReveal() {
    if (NET.mode !== "host" || NET.status !== "picking" || NET._launchInProgress) return;
    NET._launchInProgress = true;
    NET._launchSeed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 0x9E3779B9;
    NET._revealMap = {};
    var activeGuests = hostActivePeerIds();
    if (!activeGuests.length) {
      finalizeCustomMatch();
      return;
    }
    broadcastFromHost({ t: "revealReq" });
    if (NET._revealTimer) clearTimeout(NET._revealTimer);
    NET._revealTimer = setTimeout(function () {
      if (NET.mode === "host" && NET.status === "picking" && NET._launchInProgress) {
        finalizeCustomMatch();
      }
    }, 2500);
  }

  function performSwapSlot(requesterPeerId, targetSlotId) {
    if (NET.mode !== "host" || NET.roomLocked) return false;
    if (NET.status !== "waiting" && NET.status !== "connected") return false;
    if (SLOT_IDS.indexOf(targetSlotId) < 0) return false;
    var fromSlot = findSlotByPeerId(requesterPeerId);
    var toSlot = NET.slots[targetSlotId];
    if (!fromSlot || !toSlot || fromSlot.slotId === toSlot.slotId) return false;
    // 直接互換兩人／兩單位佔位資料（保留各格固定 slotId 與 team）
    var tmpType = fromSlot.type, tmpPid = fromSlot.peerId, tmpName = fromSlot.name;
    var tmpBot = fromSlot.isBot, tmpOnline = fromSlot.online;
    fromSlot.type = toSlot.type; fromSlot.peerId = toSlot.peerId; fromSlot.name = toSlot.name;
    fromSlot.isBot = toSlot.isBot; fromSlot.online = toSlot.online;
    toSlot.type = tmpType; toSlot.peerId = tmpPid; toSlot.name = tmpName;
    toSlot.isBot = tmpBot; toSlot.online = tmpOnline;
    broadcastLobbyState();
    return true;
  }

  function onHostPeerDrop(pid, reason) {
    if (NET.mode !== "host" || !pid) return;
    if (NET.conns[pid]) delete NET.conns[pid];
    if (NET.peerLatencies[pid]) delete NET.peerLatencies[pid];
    var sl = findSlotByPeerId(pid);
    var dropName = (sl && sl.name) ? sl.name : "玩家";
    if (NET.status === "waiting" || NET.status === "connected") {
      if (sl) NET.slots[sl.slotId] = makeSlotObj(sl.slotId);
      NET.errorMsg = dropName + (reason || " 已離開房間");
      broadcastLobbyState();
      emitNotice(NET.errorMsg);
    } else if (NET.status === "picking") {
      if (sl) {
        sl.type = "bot";
        sl.isBot = true;
        sl.peerId = null;
        sl.name = "標準電腦";
        sl.locked = true;
        sl.online = true;
      }
      syncHostConnectedFlag();
      broadcastFromHost({ t: "pickState", slots: serializeSlots() });
      emitNotice(dropName + " 已斷線，該格已由標準電腦接手");
      notify();
      if (NET._launchInProgress) {
        var active = hostActivePeerIds();
        var allRevealed = active.every(function (p) { return Object.prototype.hasOwnProperty.call(NET._revealMap, p); });
        if (allRevealed) finalizeCustomMatch();
      } else if (allOnlineHumansLocked()) {
        beginBlindReveal();
      }
    } else if (NET.status === "ingame") {
      NET.disconnectedPeers[pid] = true;
      if (sl) sl.online = false;
      syncHostConnectedFlag();
      emitNotice(dropName + " 已斷線（系統將以空輸入維持對局同步）");
      flushAllPendingHostTicks();
      notify();
    }
  }

  function assignIncomingGuest(conn, rawName) {
    var cleanName = NET.sanitizeName(rawName);
    var targetId = null;
    // 先找空位，再替換電腦位
    for (var i = 0; i < JOIN_PRIORITY.length; i++) {
      var sl = NET.slots[JOIN_PRIORITY[i]];
      if (sl && sl.type === "empty") { targetId = sl.slotId; break; }
    }
    if (!targetId) {
      for (var j = 0; j < JOIN_PRIORITY.length; j++) {
        var sl2 = NET.slots[JOIN_PRIORITY[j]];
        if (sl2 && sl2.type === "bot") { targetId = sl2.slotId; break; }
      }
    }
    if (!targetId) {
      sendToConn(conn, { t: "full", reason: "房間已滿（4/4 真人），無法加入" });
      setTimeout(function () { try { conn.close(); } catch (e) {} }, 120);
      return null;
    }
    var pid = "g" + (++NET._nextGuestSeq);
    NET.conns[pid] = conn;
    var slot = NET.slots[targetId];
    slot.type = "human";
    slot.peerId = pid;
    slot.isBot = false;
    slot.name = cleanName || (slot.team === "red" ? "紅方玩家" : "藍方玩家");
    slot.locked = false;
    slot.online = true;
    NET.errorMsg = "";
    syncHostConnectedFlag();
    syncLocalSlotMeta();
    NET.status = "connected";
    startPingLoop();
    sendToConn(conn, {
      t: "welcome",
      peerId: pid,
      roomCode: NET.roomCode,
      slots: serializeSlots(),
      roomLocked: NET.roomLocked
    });
    broadcastLobbyState();
    emitNotice(slot.name + " 加入房間（" + slot.slotId + "）");
    return pid;
  }

  function handleHostData(conn, peerIdRef, msg) {
    if (!msg || typeof msg !== "object") return;
    var t = msg.t;
    var pid = peerIdRef.id;
    if (t === "hello" && !pid) {
      if (NET.roomLocked || (NET.status !== "waiting" && NET.status !== "connected")) {
        sendToConn(conn, { t: "full", reason: "對戰已開始，無法加入" });
        setTimeout(function () { try { conn.close(); } catch (e) {} }, 120);
        return;
      }
      peerIdRef.id = assignIncomingGuest(conn, msg.name);
      return;
    }
    if (!pid) return;
    if (t === "swapSlot") {
      performSwapSlot(pid, String(msg.targetSlotId || ""));
    } else if (t === "lock" && NET.status === "picking") {
      // 協定層盲選：鎖定封包只通知已鎖定，絕不夾帶 heroId
      var sl = findSlotByPeerId(pid);
      if (sl) sl.locked = true;
      broadcastFromHost({ t: "pickState", slots: serializeSlots() });
      if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
      notify();
      if (allOnlineHumansLocked()) beginBlindReveal();
    } else if (t === "reveal" && NET.status === "picking" && NET._launchInProgress) {
      NET._revealMap[pid] = msg.hero || null;
      var active = hostActivePeerIds();
      var allRevealed = active.every(function (p) { return Object.prototype.hasOwnProperty.call(NET._revealMap, p); });
      if (allRevealed) finalizeCustomMatch();
    } else if (t === "cturn" && NET.status === "ingame") {
      var k = Math.floor(Number(msg.k));
      if (!isFinite(k) || k < 0) return;
      var sl2 = findSlotByPeerId(pid);
      if (!sl2) return;
      var frame = sanitizeFrame(msg);
      if (!NET._hostCollect[k]) NET._hostCollect[k] = {};
      NET._hostCollect[k][sl2.slotId] = frame;
      if (typeof msg.ck === "number" && typeof msg.cs === "number") {
        NET.remoteChecksums[Math.floor(msg.ck)] = msg.cs;
        NET.verifyChecksum(Math.floor(msg.ck));
      }
      tryFlushHostTick(k);
    } else if (t === "pong") {
      var rtt = Math.max(1, Date.now() - (Number(msg.ts) || Date.now()));
      NET.peerLatencies[pid] = rtt;
      var maxRtt = 0;
      for (var lp in NET.peerLatencies) {
        if (NET.conns[lp] && NET.conns[lp].open && NET.peerLatencies[lp] > maxRtt) maxRtt = NET.peerLatencies[lp];
      }
      NET.latency = maxRtt || rtt;
      NET.recordRttSample(NET.latency);
      sendToConn(conn, { t: "rtt", ms: rtt });
      notify();
    } else if (t === "bye") {
      onHostPeerDrop(pid, " 已離開房間");
      peerIdRef.id = null;
      try { conn.close(); } catch (e) {}
    }
  }

  function handleClientData(msg) {
    if (!msg || typeof msg !== "object") return;
    var t = msg.t;
    if (t === "welcome") {
      NET.localPeerId = String(msg.peerId || "g1");
      NET.roomLocked = !!msg.roomLocked;
      if (msg.slots) applySlots(msg.slots);
      NET.status = "connected";
      NET.connected = true;
      NET.errorMsg = "";
      notify();
    } else if (t === "lobbyState") {
      NET.roomLocked = !!msg.roomLocked;
      if (msg.slots) applySlots(msg.slots);
      if (NET.status !== "picking" && NET.status !== "ingame") NET.status = "connected";
      notify();
    } else if (t === "enterPick") {
      var dur = Math.max(10, Math.floor(Number(msg.dur) || 60));
      NET.roomLocked = true;
      if (msg.slots) applySlots(msg.slots);
      NET.status = "picking";
      NET.localLocked = false;
      NET.remoteLocked = false;
      NET._localPickHero = null;
      NET._launchInProgress = false;
      NET.pickDuration = dur;
      NET.pickDeadline = Date.now() + dur * 1000;
      notify();
      if (typeof NET.onEnterPick === "function") NET.onEnterPick(dur);
    } else if (t === "pickState" && NET.status === "picking") {
      if (msg.slots) applySlots(msg.slots);
      if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
      notify();
    } else if (t === "revealReq" && NET.status === "picking") {
      NET.send({ t: "reveal", hero: NET._localPickHero || null });
    } else if (t === "start" && msg.matchConfig) {
      NET.matchConfig = msg.matchConfig;
      NET.status = "ingame";
      NET.roomLocked = true;
      NET.resetLockstep(msg.matchConfig);
      notify();
      if (typeof NET.onStartMatch === "function") {
        NET.onStartMatch(msg.matchConfig);
      }
    } else if (t === "tick" && NET.status === "ingame") {
      var k = Math.floor(Number(msg.k));
      if (!isFinite(k) || k < 0 || !msg.frames || typeof msg.frames !== "object") return;
      var bundle = {};
      for (var i = 0; i < NET.humanSlotIds.length; i++) {
        var sid = NET.humanSlotIds[i];
        bundle[sid] = msg.frames[sid] ? sanitizeFrame(msg.frames[sid]) : makeEmptyFrame();
      }
      NET.turnBuf[k] = bundle;
      if (typeof msg.ck === "number" && typeof msg.cs === "number") {
        NET.remoteChecksums[Math.floor(msg.ck)] = msg.cs;
        NET.verifyChecksum(Math.floor(msg.ck));
      }
    } else if (t === "ping") {
      NET.send({ t: "pong", ts: msg.ts });
    } else if (t === "rtt") {
      NET.latency = Math.max(1, Number(msg.ms) || 0);
      NET.recordRttSample(NET.latency);
      notify();
    } else if (t === "full") {
      cleanupPeer();
      resetState(msg.reason || "房間已滿，無法加入");
      notify();
    } else if (t === "bye") {
      handleMatchDisconnect("房主已關閉房間");
    }
  }

  NET.queueEvent = function (ev) {
    if (!NET.isOnline() || NET.status !== "ingame") return false;
    if (NET.mode === "client" && !NET.connected) return false;
    var clean = sanitizeEvent(ev);
    if (!clean) return false;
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
    if (!NET.isOnline() || NET.status !== "ingame") return false;
    if (NET.mode === "client" && !NET.connected) return false;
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
    if (k > NET.sentUpTo) NET.sentUpTo = k;

    if (NET.mode === "host") {
      if (!NET._hostCollect[k]) NET._hostCollect[k] = {};
      NET._hostCollect[k][NET.localSlotId] = frame;
      tryFlushHostTick(k);
      return true;
    }

    var pkt = { t: "cturn", k: k, slotId: NET.localSlotId };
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
    sendToConn(NET.conn, pkt);
    return true;
  };

  NET.hasTurnReady = function (k) {
    var slot = NET.turnBuf[k];
    if (!slot) return false;
    var humans = NET.humanSlotIds || [];
    for (var i = 0; i < humans.length; i++) {
      if (!slot[humans[i]]) return false;
    }
    return true;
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
    if (!NET.hasTurnReady(k)) return null;
    var slot = NET.turnBuf[k];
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
    return slot;
  };

  NET.verifyChecksum = function (tick) {
    var loc = NET.localChecksums[tick];
    var rem = NET.remoteChecksums[tick];
    if (!loc || typeof rem !== "number") return true;
    if (loc.cs === rem) {
      if (NET.stats && NET.stats._lastOkTick !== tick) {
        NET.stats._lastOkTick = tick;
        NET.stats.checksumOk++;
      }
      return true;
    }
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

  function bindHostConnection(conn) {
    var peerIdRef = { id: null };
    conn.on("data", function (msg) { handleHostData(conn, peerIdRef, msg); });
    conn.on("close", function () {
      if (NET.mode !== "host") return;
      if (peerIdRef.id) {
        onHostPeerDrop(peerIdRef.id, " 已斷線");
        peerIdRef.id = null;
      }
    });
    conn.on("error", function () {
      if (NET.mode !== "host") return;
      if (peerIdRef.id) {
        onHostPeerDrop(peerIdRef.id, " 連線發生錯誤");
        peerIdRef.id = null;
      }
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
    var cleanHostName = NET.sanitizeName(hostName) || "藍方玩家";
    function startHostPeer() {
      NET.mode = "host";
      NET.localPeerId = "host";
      NET.localSlotId = "B1";
      NET.localTeam = "blue";
      NET.localName = cleanHostName;
      NET.hostName = cleanHostName;
      NET.clientName = "";
      NET.clientReady = false;
      NET.roomLocked = false;
      NET.matchConfig = null;
      NET.humanSlotIds = [];
      NET.hostHero = hostHeroId || "ranged";
      NET.clientHero = "ranged";
      NET.slots = makeDefaultSlots();
      // 預設 2v2：房主在 B1，B2/R1/R2 皆放標準電腦
      NET.slots.B1 = { slotId: "B1", team: "blue", type: "human", peerId: "host", name: cleanHostName, isBot: false, heroId: null, locked: false, online: true };
      NET.slots.B2 = { slotId: "B2", team: "blue", type: "bot", peerId: null, name: "標準電腦", isBot: true, heroId: null, locked: true, online: true };
      NET.slots.R1 = { slotId: "R1", team: "red", type: "bot", peerId: null, name: "標準電腦", isBot: true, heroId: null, locked: true, online: true };
      NET.slots.R2 = { slotId: "R2", team: "red", type: "bot", peerId: null, name: "標準電腦", isBot: true, heroId: null, locked: true, online: true };
      NET.status = "creating";
      NET.connected = false;
      NET.conns = {};
      NET.peerLatencies = {};
      NET.disconnectedPeers = {};
      NET.latency = -1;
      NET.errorMsg = "";
      NET.turnBuf = {};
      NET._hostCollect = {};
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
        if (NET.roomLocked || (NET.status !== "waiting" && NET.status !== "connected")) {
          conn.on("open", function () {
            sendToConn(conn, { t: "full", reason: "對戰已開始，無法加入" });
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
    NET.localPeerId = "";
    NET.localSlotId = "";
    NET.localTeam = "red";
    NET.localName = NET.sanitizeName(clientName) || "玩家";
    NET.roomCode = code;
    NET.clientName = NET.localName;
    NET.hostName = "";
    NET.clientReady = false;
    NET.roomLocked = false;
    NET.matchConfig = null;
    NET.humanSlotIds = [];
    NET.slots = makeDefaultSlots();
    NET.clientHero = clientHeroId || "ranged";
    NET.hostHero = "ranged";
    NET.status = "joining";
    NET.connected = false;
    NET.latency = -1;
    NET.errorMsg = "";
    NET.turnBuf = {};
    NET._hostCollect = {};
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
        NET.errorMsg = "";
        sendToConn(conn, { t: "hello", name: NET.localName });
        notify();
      });
      conn.on("data", handleClientData);
      conn.on("close", function () {
        if (NET.mode !== "client") return;
        handleMatchDisconnect("與房主連線中斷，已返回房間頁");
      });
      conn.on("error", function () {
        if (NET.mode !== "client") return;
        handleMatchDisconnect("連線發生錯誤，已返回房間頁");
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
      NET.onDisconnect(reasonMsg || "已離開連線自訂對戰房間");
    }
  };

  NET.requestSwapSlot = function (targetSlotId) {
    if (!NET.isOnline() || NET.roomLocked) return false;
    if (NET.status !== "waiting" && NET.status !== "connected") return false;
    if (NET.mode === "host") return performSwapSlot("host", targetSlotId);
    if (!NET.connected) return false;
    return sendToConn(NET.conn, { t: "swapSlot", targetSlotId: targetSlotId });
  };

  NET.addBotToSlot = function (slotId) {
    if (NET.mode !== "host" || NET.roomLocked) return false;
    if (NET.status !== "waiting" && NET.status !== "connected") return false;
    var sl = NET.slots[slotId];
    if (!sl || sl.type !== "empty") return false;
    sl.type = "bot";
    sl.isBot = true;
    sl.peerId = null;
    sl.name = "標準電腦";
    sl.locked = true;
    sl.online = true;
    broadcastLobbyState();
    return true;
  };

  NET.removeBotFromSlot = function (slotId) {
    if (NET.mode !== "host" || NET.roomLocked) return false;
    if (NET.status !== "waiting" && NET.status !== "connected") return false;
    var sl = NET.slots[slotId];
    if (!sl || sl.type !== "bot") return false;
    NET.slots[slotId] = makeSlotObj(slotId);
    broadcastLobbyState();
    return true;
  };

  NET.setLocalPick = function (heroId) {
    if (heroId && typeof ARCHETYPES !== "undefined" && ARCHETYPES[heroId]) {
      NET._localPickHero = heroId;
    }
  };

  NET.setPlayerName = function (rawName) {
    // 進房後暱稱改為唯讀，不再提供房內改名
    if (NET.status === "waiting" || NET.status === "connected" || NET.status === "picking" || NET.status === "ingame") {
      return NET.localName;
    }
    var clean = NET.sanitizeName(rawName);
    NET.localName = clean;
    return clean;
  };

  NET.setClientReady = function () { return false; };

  NET.enterBlindPick = function (durSec) {
    if (NET.mode !== "host" || (NET.status !== "waiting" && NET.status !== "connected") || NET.roomLocked) return false;
    if (!NET.getSlotCounts().canStart) return false;
    var dur = Math.max(10, Math.floor(Number(durSec) || 60));
    NET.roomLocked = true;
    NET.status = "picking";
    NET.localLocked = false;
    NET.remoteLocked = false;
    NET._localPickHero = null;
    NET._launchInProgress = false;
    NET._revealMap = {};
    for (var i = 0; i < SLOT_IDS.length; i++) {
      var sl = NET.slots[SLOT_IDS[i]];
      if (!sl) continue;
      sl.locked = (sl.type === "bot");
      sl.heroId = null;
    }
    NET.pickDuration = dur;
    NET.pickDeadline = Date.now() + dur * 1000;
    broadcastFromHost({
      t: "enterPick",
      dur: dur,
      slots: serializeSlots(),
      roomLocked: true
    });
    notify();
    if (typeof NET.onEnterPick === "function") NET.onEnterPick(dur);
    return true;
  };

  NET.lockBlindPick = function (heroId) {
    if (!NET.isOnline() || NET.status !== "picking") return false;
    if (NET.localLocked) return false;
    if (heroId && typeof ARCHETYPES !== "undefined" && ARCHETYPES[heroId]) {
      NET._localPickHero = heroId;
    }
    NET.localLocked = true;
    if (NET.mode === "host") {
      var mySlot = findSlotByPeerId("host");
      if (mySlot) mySlot.locked = true;
      broadcastFromHost({ t: "pickState", slots: serializeSlots() });
      if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
      notify();
      if (allOnlineHumansLocked()) beginBlindReveal();
      return true;
    }
    // 客端盲選鎖定封包只通知已鎖定，絕不夾帶 heroId
    sendToConn(NET.conn, { t: "lock" });
    if (typeof NET.onPickUpdate === "function") NET.onPickUpdate();
    notify();
    return true;
  };

  NET.triggerPickTimeout = function () {
    if (NET.mode !== "host" || NET.status !== "picking") return false;
    beginBlindReveal();
    return true;
  };

  NET.startOnlineMatch = function () {
    return NET.enterBlindPick(60);
  };
})();
