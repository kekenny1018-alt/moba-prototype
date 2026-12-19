"use strict";
/* assets/js/lobby.js — v1.1-m：連線自訂對戰（首版 2v2：B1/B2/R1/R2）等待房間 UI
   職責：入口頁 localStorage 暱稱保存（進房後唯讀顯示）、4 格座位渲染、
         點擊換位互換、房主加/刪標準電腦、開戰門檻與非對稱提示、
         多端盲選/斷線通知；絕不介入遊戲模擬、PRNG 或 Lockstep checksum。 */

var PLAYER_NAME_STORAGE_KEY = "moba_player_name_v1";

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizePlayerName(raw) {
  if (typeof NET !== "undefined" && typeof NET.sanitizeName === "function") {
    return NET.sanitizeName(raw);
  }
  var s = String(raw == null ? "" : raw)
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/[<>&"']/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  return Array.from(s).slice(0, 12).join("").trim();
}

function getSavedPlayerName() {
  try {
    return sanitizePlayerName(localStorage.getItem(PLAYER_NAME_STORAGE_KEY) || "");
  } catch (e) {
    return "";
  }
}

function savePlayerName(raw) {
  var clean = sanitizePlayerName(raw);
  try {
    if (clean) localStorage.setItem(PLAYER_NAME_STORAGE_KEY, clean);
    else localStorage.removeItem(PLAYER_NAME_STORAGE_KEY);
  } catch (e) {}
  return clean;
}

function getTeamDefaultName(team) {
  return team === "red" ? "紅方玩家" : "藍方玩家";
}

function getHeroDisplayName(h, preferShortHero) {
  if (!h) return "";
  if (h.playerName) return h.playerName;
  if (h.isBot) return "標準電腦";
  if (typeof G !== "undefined" && G && G.online) {
    return getTeamDefaultName(h.team);
  }
  if (preferShortHero && typeof ARCHETYPES !== "undefined" && ARCHETYPES[h.archetype] && typeof shortHeroName === "function") {
    return shortHeroName(ARCHETYPES[h.archetype]);
  }
  return h.name || "";
}

function buildSeatCard(slot, isHost, roomLocked) {
  var slotId = slot.slotId;
  var isMe = slot.type === "human" && slot.peerId === NET.localPeerId;
  var isBot = slot.type === "bot";
  var isEmpty = slot.type === "empty";
  var isSlotHost = slot.type === "human" && slot.peerId === "host";
  var canSwap = !roomLocked && !isMe;

  var card = document.createElement("div");
  card.className = "lobby-seat-card" +
    (slot.team === "blue" ? " seat-blue" : " seat-red") +
    (isMe ? " is-me" : "") +
    (isBot ? " is-bot" : "") +
    (isEmpty ? " is-empty" : "") +
    (canSwap ? " is-swap-target" : "");
  card.setAttribute("data-slot", slotId);
  if (canSwap) {
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.title = isEmpty ? ("移動至 " + slotId) : ("與 " + slotId + " 互換位置");
  }

  var head = document.createElement("div");
  head.className = "lobby-seat-head";
  var idBadge = document.createElement("span");
  idBadge.className = "lobby-seat-id";
  idBadge.textContent = slotId;
  var roleBadge = document.createElement("span");
  roleBadge.className = "lobby-seat-role";
  if (isSlotHost) roleBadge.textContent = isMe ? "👑 房主（你）" : "👑 房主";
  else if (slot.type === "human") roleBadge.textContent = isMe ? "🧑 你" : (slot.online === false ? "⚠️ 離線" : "🧑 玩家");
  else if (isBot) roleBadge.textContent = "🤖 標準電腦";
  else roleBadge.textContent = "空位";
  head.appendChild(idBadge);
  head.appendChild(roleBadge);

  var body = document.createElement("div");
  body.className = "lobby-seat-body";
  var nameEl = document.createElement("div");
  nameEl.className = "lobby-seat-name" + (isEmpty ? " is-muted" : "");
  if (isEmpty) nameEl.textContent = "可加入 / 可換位";
  else if (isBot) nameEl.textContent = "標準電腦（開戰隨機英雄）";
  else nameEl.textContent = slot.name || getTeamDefaultName(slot.team);
  body.appendChild(nameEl);

  var foot = document.createElement("div");
  foot.className = "lobby-seat-foot";
  if (canSwap) {
    var hint = document.createElement("span");
    hint.className = "lobby-swap-hint";
    hint.textContent = isEmpty ? "點擊移動" : "點擊互換";
    foot.appendChild(hint);
  }
  if (isHost && !roomLocked) {
    if (isEmpty) {
      var addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "lobby-seat-btn is-add";
      addBtn.textContent = "＋ 加電腦";
      addBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        NET.addBotToSlot(slotId);
      });
      foot.appendChild(addBtn);
    } else if (isBot) {
      var rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "lobby-seat-btn is-rm";
      rmBtn.textContent = "✕ 移除";
      rmBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        NET.removeBotFromSlot(slotId);
      });
      foot.appendChild(rmBtn);
    }
  }

  if (canSwap) {
    var onSwap = function () { NET.requestSwapSlot(slotId); };
    card.addEventListener("click", onSwap);
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSwap();
      }
    });
  }

  card.appendChild(head);
  card.appendChild(body);
  card.appendChild(foot);
  return card;
}

function renderOnlineRoom() {
  if (typeof NET === "undefined" || !$("viewOnlineRoom")) return;
  var inLobby = NET.status === "waiting" || NET.status === "connected";
  var isCreating = NET.status === "creating";
  var isJoining = NET.status === "joining";
  var isBusy = isCreating || isJoining;
  var isHost = NET.isHost();

  if ($("roomEntryPane")) $("roomEntryPane").classList.toggle("hidden", inLobby);
  if ($("roomLobbyPane")) $("roomLobbyPane").classList.toggle("hidden", !inLobby);

  var stTxt = "尚未建立連線";
  if (isCreating) stTxt = "⏳ 建立房間中…";
  else if (NET.status === "waiting") stTxt = "⏳ 可直接開戰或分享房號";
  else if (isJoining) stTxt = "⏳ 連線至房主中…";
  else if (NET.status === "connected" || NET.status === "picking" || NET.status === "ingame") {
    stTxt = "🟢 已連線" + (NET.latency >= 0 ? "（" + NET.latency + "ms）" : "");
  }
  if ($("netRoomStatus")) $("netRoomStatus").textContent = stTxt;

  // 入口頁（改暱稱、建房、輸入房號）
  if (!inLobby) {
    var entryNameEl = $("entryNameInput");
    if (entryNameEl && document.activeElement !== entryNameEl) {
      entryNameEl.value = getSavedPlayerName();
    }
    if ($("btnNetCreate")) $("btnNetCreate").disabled = isBusy;
    if ($("btnNetJoin")) $("btnNetJoin").disabled = isBusy;
    if ($("netCodeInput")) $("netCodeInput").disabled = isBusy;
    if ($("roomEntryBusyBar")) $("roomEntryBusyBar").classList.toggle("hidden", !isBusy);
    if ($("roomEntryBusyText")) $("roomEntryBusyText").textContent = stTxt;
  } else {
    // 4 格自訂等待房間（B1/B2 vs R1/R2，暱稱唯讀）
    var counts = NET.getSlotCounts();
    if ($("lobbyRoomCode")) $("lobbyRoomCode").textContent = NET.roomCode || "-----";
    if ($("lobbyModePill")) $("lobbyModePill").textContent = counts.modeLabel;
    if ($("lobbyPingPill")) {
      if (NET.connected) {
        $("lobbyPingPill").textContent = "🟢 " + (NET.latency >= 0 ? NET.latency + "ms" : "已連線") + " · 真人 " + counts.onlineHumans + "/4";
      } else {
        $("lobbyPingPill").textContent = "⏳ 等待玩家加入 · 真人 " + counts.onlineHumans + "/4";
      }
    }

    var blueBox = $("lobbyBlueSeats");
    var redBox = $("lobbyRedSeats");
    if (blueBox) {
      blueBox.innerHTML = "";
      ["B1", "B2"].forEach(function (id) {
        if (NET.slots[id]) blueBox.appendChild(buildSeatCard(NET.slots[id], isHost, NET.roomLocked));
      });
    }
    if (redBox) {
      redBox.innerHTML = "";
      ["R1", "R2"].forEach(function (id) {
        if (NET.slots[id]) redBox.appendChild(buildSeatCard(NET.slots[id], isHost, NET.roomLocked));
      });
    }

    var warnEl = $("lobbyWarnBar");
    if (warnEl) {
      if (NET.roomLocked) {
        warnEl.textContent = "🔒 已進入開戰流程，座位與電腦已鎖定";
        warnEl.className = "lobby-warn-bar is-warn";
      } else if (!counts.canStart) {
        warnEl.textContent = "⚠️ 藍方與紅方各自至少需要 1 個單位（真人或電腦）才能開始";
        warnEl.className = "lobby-warn-bar is-err";
      } else if (counts.isAsymmetric) {
        warnEl.textContent = "ℹ️ 目前為非對稱局（" + counts.modeLabel + "），仍可直接開戰；點擊座位可換位或互換";
        warnEl.className = "lobby-warn-bar is-warn";
      } else {
        warnEl.textContent = isHost
          ? "✅ 陣容已就緒（" + counts.modeLabel + "）· 點擊其他格子可換位／互換，開戰時電腦將統一隨機抽角"
          : "⏳ 等待房主開始選角（" + counts.modeLabel + "）· 點擊其他格子可換位／互換";
        warnEl.className = "lobby-warn-bar is-ok";
      }
    }

    if ($("btnLobbyStartPick")) {
      $("btnLobbyStartPick").classList.toggle("hidden", !isHost);
      $("btnLobbyStartPick").disabled = !counts.canStart || !!NET.roomLocked;
      $("btnLobbyStartPick").textContent = NET.roomLocked ? "🔒 進入選角中…" : "⚔️ 開始選角（" + counts.modeLabel + "）";
    }
  }

  var msgEl = $("netMsg");
  if (msgEl) {
    if (NET.errorMsg) {
      msgEl.textContent = NET.errorMsg;
      msgEl.classList.remove("hidden");
    } else {
      msgEl.textContent = "";
      msgEl.classList.add("hidden");
    }
  }
}

function initOnlineLobby() {
  if (typeof NET === "undefined" || !$("viewOnlineRoom")) return;

  NET.onStateChange = function () {
    if (menuView === "room") renderOnlineRoom();
    else if (menuView === "select" && hsState.mode === "online") renderHsRight();
  };
  NET.onEnterPick = function () {
    openHeroSelect("online");
    startPickCountdown();
  };
  NET.onPickUpdate = function () {
    if (menuView === "select" && hsState.mode === "online") renderHsRight();
  };
  NET.onStartMatch = function (matchConfig) {
    stopPickCountdown();
    startOnlineGame(matchConfig);
  };
  NET.onDesync = function (tick) {
    toast("⚠️ 偵測到同步偏差（tick " + tick + "）");
  };
  NET.onPeerNotice = function (msg) {
    if (msg) toast(msg);
  };
  NET.onDisconnect = function (msg) {
    stopPickCountdown();
    if (G && G.online) {
      toMenu(true);
      toast(msg || "連線已中斷");
    } else if (G && G.mode === "menu") {
      showMenuView("room");
      toast(msg || "連線已中斷");
    }
    renderOnlineRoom();
  };

  if ($("entryNameInput")) {
    $("entryNameInput").value = getSavedPlayerName();
    $("entryNameInput").addEventListener("input", function (e) {
      savePlayerName(e.target.value);
    });
    $("entryNameInput").addEventListener("change", function (e) {
      e.target.value = savePlayerName(e.target.value);
    });
  }

  if ($("btnRoomBack")) {
    $("btnRoomBack").addEventListener("click", function () {
      if (NET.isOnline()) NET.leaveRoom("", true);
      showMenuView("home");
    });
  }
  if ($("btnNetCreate")) {
    $("btnNetCreate").addEventListener("click", function () {
      var name = savePlayerName($("entryNameInput") ? $("entryNameInput").value : getSavedPlayerName());
      NET.createRoom(selectedHero, name);
    });
  }
  if ($("btnNetJoin")) {
    $("btnNetJoin").addEventListener("click", function () {
      var name = savePlayerName($("entryNameInput") ? $("entryNameInput").value : getSavedPlayerName());
      NET.joinRoom($("netCodeInput").value, selectedHero, name);
    });
  }
  if ($("netCodeInput")) {
    $("netCodeInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        var name = savePlayerName($("entryNameInput") ? $("entryNameInput").value : getSavedPlayerName());
        NET.joinRoom($("netCodeInput").value, selectedHero, name);
      }
    });
  }
  if ($("btnJoinCancel")) {
    $("btnJoinCancel").addEventListener("click", function () {
      NET.leaveRoom("", true);
      renderOnlineRoom();
    });
  }
  if ($("btnLobbyCopy")) {
    $("btnLobbyCopy").addEventListener("click", function () {
      var code = NET.roomCode;
      if (!code) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { toast("已複製房號：" + code); })
          .catch(function () { toast("房號：" + code); });
      } else toast("房號：" + code);
    });
  }
  if ($("btnLobbyStartPick")) {
    $("btnLobbyStartPick").addEventListener("click", function () {
      if (!NET.isHost() || NET.roomLocked || !NET.getSlotCounts().canStart) return;
      NET.enterBlindPick(60);
    });
  }
  if ($("btnLobbyLeave")) {
    $("btnLobbyLeave").addEventListener("click", function () {
      NET.leaveRoom("", true);
      showMenuView("home");
    });
  }
  renderOnlineRoom();
}
