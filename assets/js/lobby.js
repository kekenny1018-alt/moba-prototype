"use strict";
/* assets/js/lobby.js — v1.1-b：線上配對房間（Lobby）UI 與自訂玩家名稱管理
   職責：localStorage 暱稱保存、HTML 跳脫與長度過濾、待機雙欄位配對房間、
         準備/取消準備、開始選角觸發、斷線與離開房間重置；
         僅管理 UI 與純顯示名稱，絕不介入遊戲模擬、PRNG 或 Lockstep checksum。 */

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
  if (typeof G !== "undefined" && G && G.online) {
    return getTeamDefaultName(h.team);
  }
  if (preferShortHero && typeof ARCHETYPES !== "undefined" && ARCHETYPES[h.archetype] && typeof shortHeroName === "function") {
    return shortHeroName(ARCHETYPES[h.archetype]);
  }
  return h.name || "";
}

function renderOnlineRoom() {
  if (typeof NET === "undefined" || !$("viewOnlineRoom")) return;
  var inLobby = NET.status === "waiting" || NET.status === "connected";
  var isCreating = NET.status === "creating";
  var isJoining = NET.status === "joining";
  var isBusy = isCreating || isJoining;
  var isHost = NET.isHost();
  var isClient = NET.isClient();

  if ($("roomEntryPane")) $("roomEntryPane").classList.toggle("hidden", inLobby);
  if ($("roomLobbyPane")) $("roomLobbyPane").classList.toggle("hidden", !inLobby);

  var stTxt = "尚未建立連線";
  if (isCreating) stTxt = "⏳ 建立房間中…";
  else if (NET.status === "waiting") stTxt = "⏳ 等待對手加入…";
  else if (isJoining) stTxt = "⏳ 連線至房主中…";
  else if (NET.status === "connected" || NET.status === "picking" || NET.status === "ingame") {
    stTxt = "🟢 已連線" + (NET.latency >= 0 ? "（" + NET.latency + "ms）" : "");
  }
  if ($("netRoomStatus")) $("netRoomStatus").textContent = stTxt;

  // 入口畫面（建立／加入）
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
    // 待機配對房間畫面
    if ($("lobbyRoomCode")) $("lobbyRoomCode").textContent = NET.roomCode || "-----";
    if ($("lobbyPingPill")) {
      $("lobbyPingPill").textContent = NET.connected
        ? ("🟢 " + (NET.latency >= 0 ? NET.latency + "ms" : "已連線"))
        : "⏳ 等待紅方加入";
    }

    var blueInput = $("lobbyNameBlueInput");
    var blueText = $("lobbyNameBlueText");
    var redInput = $("lobbyNameRedInput");
    var redText = $("lobbyNameRedText");

    if (isHost) {
      if (blueInput) {
        blueInput.classList.remove("hidden");
        if (document.activeElement !== blueInput) blueInput.value = NET.hostName || getSavedPlayerName();
      }
      if (blueText) blueText.classList.add("hidden");
      if ($("lobbyBlueConn")) $("lobbyBlueConn").textContent = "已加入（你）";
      if ($("lobbyBlueState")) {
        $("lobbyBlueState").textContent = NET.connected
          ? (NET.clientReady ? "👑 對手已準備，可開始選角" : "👑 等待對手點擊準備")
          : "👑 等待紅方輸入房號加入…";
      }

      if (redInput) redInput.classList.add("hidden");
      if (redText) {
        redText.classList.remove("hidden");
        redText.textContent = NET.connected ? (NET.clientName || "紅方玩家") : "等待加入…";
        redText.classList.toggle("is-empty", !NET.connected);
      }
      if ($("lobbyRedConn")) $("lobbyRedConn").textContent = NET.connected ? "已加入" : "等待加入";
      if ($("lobbyRedState")) {
        $("lobbyRedState").textContent = !NET.connected
          ? "⏳ 等待對手連線"
          : (NET.clientReady ? "✅ 已準備" : "⚪ 未準備");
        $("lobbyRedState").classList.toggle("is-ready", !!(NET.connected && NET.clientReady));
      }
    } else if (isClient) {
      if (blueInput) blueInput.classList.add("hidden");
      if (blueText) {
        blueText.classList.remove("hidden");
        blueText.textContent = NET.hostName || "藍方玩家";
        blueText.classList.remove("is-empty");
      }
      if ($("lobbyBlueConn")) $("lobbyBlueConn").textContent = "已加入";
      if ($("lobbyBlueState")) $("lobbyBlueState").textContent = "👑 房主";

      if (redInput) {
        redInput.classList.remove("hidden");
        if (document.activeElement !== redInput) redInput.value = NET.clientName || getSavedPlayerName();
      }
      if (redText) redText.classList.add("hidden");
      if ($("lobbyRedConn")) $("lobbyRedConn").textContent = "已加入（你）";
      if ($("lobbyRedState")) {
        $("lobbyRedState").textContent = NET.clientReady ? "✅ 已準備" : "⚪ 未準備";
        $("lobbyRedState").classList.toggle("is-ready", !!NET.clientReady);
      }
    }

    if ($("btnLobbyStartPick")) {
      $("btnLobbyStartPick").classList.toggle("hidden", !isHost);
      $("btnLobbyStartPick").disabled = !(NET.connected && NET.clientReady);
    }
    if ($("btnLobbyReady")) {
      $("btnLobbyReady").classList.toggle("hidden", !isClient);
      $("btnLobbyReady").disabled = !NET.connected;
      $("btnLobbyReady").textContent = NET.clientReady ? "↩️ 取消準備" : "✅ 準備";
      $("btnLobbyReady").classList.toggle("is-ready", !!NET.clientReady);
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
  NET.onStartMatch = function (team, hostHero, clientHero, seed) {
    stopPickCountdown();
    startOnlineGame(team, hostHero, clientHero, seed);
  };
  NET.onDesync = function (tick) {
    toast("⚠️ 偵測到同步偏差（tick " + tick + "）");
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

  function handleNameInput(raw) {
    var saved = savePlayerName(raw);
    if (typeof NET !== "undefined" && typeof NET.setPlayerName === "function") {
      NET.setPlayerName(saved);
    }
  }

  if ($("entryNameInput")) {
    $("entryNameInput").value = getSavedPlayerName();
    $("entryNameInput").addEventListener("input", function (e) {
      savePlayerName(e.target.value);
    });
    $("entryNameInput").addEventListener("change", function (e) {
      e.target.value = savePlayerName(e.target.value);
    });
  }
  if ($("lobbyNameBlueInput")) {
    $("lobbyNameBlueInput").addEventListener("input", function (e) {
      handleNameInput(e.target.value);
    });
    $("lobbyNameBlueInput").addEventListener("change", function (e) {
      var clean = savePlayerName(e.target.value);
      e.target.value = clean;
      if (NET.isHost()) NET.setPlayerName(clean);
    });
  }
  if ($("lobbyNameRedInput")) {
    $("lobbyNameRedInput").addEventListener("input", function (e) {
      handleNameInput(e.target.value);
    });
    $("lobbyNameRedInput").addEventListener("change", function (e) {
      var clean = savePlayerName(e.target.value);
      e.target.value = clean;
      if (NET.isClient()) NET.setPlayerName(clean);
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
  if ($("btnLobbyReady")) {
    $("btnLobbyReady").addEventListener("click", function () {
      if (!NET.isClient() || !NET.connected) return;
      NET.setClientReady(!NET.clientReady);
    });
  }
  if ($("btnLobbyStartPick")) {
    $("btnLobbyStartPick").addEventListener("click", function () {
      if (!NET.isHost() || !NET.connected || !NET.clientReady) return;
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
