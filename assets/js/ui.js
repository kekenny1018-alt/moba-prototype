"use strict";
/* assets/js/ui.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：DOM 快取/選角/商店/設定/比分/訓練/HUD/輸入搖桿瞄準菱形+/快捷鍵/音效/startGame/toMenu/loop；所有啟動收斂於本檔末端 */
var cv = document.getElementById("cv");
var ctx = cv.getContext("2d");
var mm = document.getElementById("minimap");
var mmx = mm.getContext("2d");
var DPR = 1, VW = 0, VH = 0;
var LOW_FX = false;   // 邏輯手機尺寸低特效（resize 依邏輯舞台尺寸設定，直向/橫向一致）
var currentLayoutMode = "desktop";   // 任務三十八：phone/tablet/desktop，resize 依邏輯舞台尺寸判定
var phoneHudScale = 1;               // 任務三十九：短邊<390 時手機 HUD 依 shortEdge/390 微縮（下限 0.85、上限 1）

/* 任務三十九版面判定：只看邏輯舞台尺寸（vw=長邊、vh=短邊，旋轉前後不變），
   不看物理 viewport orientation/寬高，避免直向旋轉或 Muse/瀏覽器內嵌
   系統列改變長寬比時誤套平板/桌面 HUD。短邊<=500 一律手機（觸控裝置
   直持旋轉/原生橫向、長邊被內嵌上下列縮至 600-760 皆是，如邏輯
   700x390、660x375、758x390）；其餘手機條件沿用短邊<=560 或長邊<=900
   且短邊<620。平板：768<=長邊<=1280 且 620<=短邊<=900（1024x768、
   1180x820，含直向旋轉）；其餘桌面（1440x900）。index.html 早期腳本用
   同一邏輯先掛 class 防閃爍，resize 再同步校正。方向鎖定/旋轉軸向不動。 */
function layoutModeFor(vw, vh) {
  if (vh <= 500 || vh <= 560 || (vw <= 900 && vh < 620)) return "phone";
  if (vw >= 768 && vw <= 1280 && vh >= 620 && vh <= 900) return "tablet";
  return "desktop";
}
function applyLayoutMode(vw, vh) {
  currentLayoutMode = layoutModeFor(vw, vh);
  phoneHudScale = currentLayoutMode === "phone"
    ? Math.max(0.85, Math.min(1, vh / 390)) : 1;   // 任務三十九：390 基準等比微縮
  var root = document.documentElement;
  root.classList.toggle("layout-phone", currentLayoutMode === "phone");
  root.classList.toggle("layout-tablet", currentLayoutMode === "tablet");
  root.classList.toggle("layout-desktop", currentLayoutMode === "desktop");
  root.setAttribute("data-layout-mode", currentLayoutMode);
  root.style.setProperty("--stage-w", vw + "px");
  root.style.setProperty("--stage-h", vh + "px");
  root.style.setProperty("--phone-hud-scale", String(phoneHudScale));
  if (typeof stageEl !== "undefined" && stageEl) {
    stageEl.classList.toggle("layout-phone", currentLayoutMode === "phone");
    stageEl.classList.toggle("layout-tablet", currentLayoutMode === "tablet");
    stageEl.classList.toggle("layout-desktop", currentLayoutMode === "desktop");
    stageEl.setAttribute("data-layout-mode", currentLayoutMode);
  }
  return currentLayoutMode;
}

var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

var audioCtx = null, soundOn = true;
function beep(freq, dur, type, vol, slideTo) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    var o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || "sine"; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.06, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* 音效失敗不影響遊戲 */ }
}
function sfx(name) {
  if (name === "cast") beep(620, 0.14, "triangle", 0.05, 980);
  else if (name === "dash") beep(300, 0.18, "sine", 0.05, 720);
  else if (name === "boom") { beep(140, 0.4, "sawtooth", 0.09, 50); beep(70, 0.5, "sine", 0.12, 38); }
  else if (name === "level") { beep(660, 0.12, "triangle", 0.07); setTimeout(function () { beep(990, 0.18, "triangle", 0.07); }, 90); }
  else if (name === "buy") beep(1180, 0.16, "triangle", 0.07, 1560);
  else if (name === "death") beep(420, 0.45, "triangle", 0.08, 110);
  else if (name === "tower") { beep(180, 0.6, "sawtooth", 0.1, 45); }
  else if (name === "win") [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { beep(f, 0.32, "triangle", 0.09); }, i * 150); });
  else if (name === "lose") [392, 330, 262, 196].forEach(function (f, i) { setTimeout(function () { beep(f, 0.36, "triangle", 0.09); }, i * 170); });
}

/* ---------- DOM / HUD ---------- */
function $(id) { return document.getElementById(id); }
var announceTimer = null, toastTimer = null;
function announce(main, sub) {
  var el = $("announce");
  el.innerHTML = main + (sub ? '<span class="sub">' + sub + "</span>" : "");
  el.classList.add("show");
  clearTimeout(announceTimer);
  announceTimer = setTimeout(function () { el.classList.remove("show"); }, 2300);
}
function toast(msg) {
  var el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1600);
}
function feed(msg) {
  var box = $("feed");
  var div = document.createElement("div");
  div.className = "feedItem"; div.textContent = msg;
  box.appendChild(div);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(function () { div.style.opacity = "0"; }, 3800);
  setTimeout(function () { if (div.parentNode) div.parentNode.removeChild(div); }, 4500);
}
/* v1.1-a：傳說對決風格擊殺播報（DOM 快取；連續擊殺平滑替換更新，不堆疊佔滿畫面） */
var KB_DOM = null;
var KB_HIDE_TIMER = 0;
function initKillBanner() {
  var el = document.getElementById("killBanner");
  KB_DOM = {
    el: el,
    leftAvatar: document.getElementById("kbLeftAvatar"),
    leftCanvas: document.getElementById("kbLeftCanvas"),
    leftName: document.getElementById("kbLeftName"),
    rightAvatar: document.getElementById("kbRightAvatar"),
    rightCanvas: document.getElementById("kbRightCanvas"),
    rightName: document.getElementById("kbRightName"),
    center: el ? el.querySelector(".kb-center") : null,
    tag: document.getElementById("kbTag"),
    label: document.getElementById("kbLabel"),
    slash: document.getElementById("kbSlash")
  };
}
function enqueueKillBanner(payload, title, sub, tone, durMs) {
  if (!KB_DOM || !KB_DOM.el) return;
  var data;
  if (payload && typeof payload === "object") {
    data = payload;
  } else {
    data = {
      killerArch: null, killerTeam: tone === "red" ? "red" : (tone === "blue" ? "blue" : "neutral"),
      killerIcon: typeof payload === "string" ? payload : "⚔️", killerName: "",
      victimArch: null, victimTeam: tone === "red" ? "blue" : "red",
      victimName: "", label: title || "擊殺", tag: sub || "",
      tone: tone || "blue", durMs: durMs || 2500
    };
  }
  var el = KB_DOM.el;
  var kTeam = data.killerTeam === "red" ? "red" : (data.killerTeam === "blue" ? "blue" : (data.killerTeam === "epic" ? "epic" : "neutral"));
  var vTeam = data.victimTeam === "blue" ? "blue" : (data.victimTeam === "red" ? "red" : (data.victimTeam === "epic" ? "epic" : "neutral"));
  var bannerTone = data.tone || kTeam;
  var dur = data.durMs || 2500;
  var showSlash = data.showSlash !== false;
  var labelStr = data.label || "擊殺";

  if (KB_DOM.leftAvatar) KB_DOM.leftAvatar.className = "kb-avatar ring-" + kTeam;
  if (KB_DOM.rightAvatar) KB_DOM.rightAvatar.className = "kb-avatar ring-" + vTeam;
  if (typeof drawHeroPortraitCanvas === "function") {
    drawHeroPortraitCanvas(KB_DOM.leftCanvas, data.killerArch || null, kTeam, data.killerIcon || "⚔️", data.killerBadge || null);
    drawHeroPortraitCanvas(KB_DOM.rightCanvas, data.victimArch || null, vTeam, data.victimIcon || "💀", data.victimBadge || null);
  }
  if (KB_DOM.leftName) KB_DOM.leftName.textContent = data.killerName || "";
  if (KB_DOM.rightName) KB_DOM.rightName.textContent = data.victimName || "";
  if (KB_DOM.label) {
    KB_DOM.label.textContent = labelStr;
    KB_DOM.label.classList.toggle("kb-long", labelStr.length >= 4);
  }
  var tagText = data.tag || "";
  if (KB_DOM.tag) KB_DOM.tag.textContent = tagText;
  if (KB_DOM.center) KB_DOM.center.classList.toggle("has-tag", !!tagText);

  var dbHide = document.getElementById("deathBanner");
  if (dbHide) dbHide.style.display = "none";

  var wasShown = el.classList.contains("show");
  el.className = "kb-wrap tone-" + bannerTone + (showSlash ? "" : " no-slash");
  void el.offsetWidth;
  el.classList.add("show");
  if (wasShown) el.classList.add("kb-refresh");

  clearTimeout(KB_HIDE_TIMER);
  KB_HIDE_TIMER = setTimeout(function () {
    if (KB_DOM && KB_DOM.el) KB_DOM.el.classList.remove("show", "kb-refresh");
  }, dur);
}
function resetKillBanner() {
  clearTimeout(KB_HIDE_TIMER);
  KB_HIDE_TIMER = 0;
  if (KB_DOM && KB_DOM.el) KB_DOM.el.className = "kb-wrap";
}
function skillFail(key, msg) {
  toast(msg);
  var btn = document.querySelector('.skillBtn[data-skill="' + key + '"]');
  if (btn) { btn.classList.remove("flash"); void btn.offsetWidth; btn.classList.add("flash"); }
}
/* 技能按鈕與 cdMask/cdText 初始化時快取，updateHUD 不再每幀 querySelector */
function formatCdText(cd) {
  if (!(cd > 0)) return "";
  if (cd >= 1) return String(Math.ceil(cd));
  var tenth = Math.min(9, Math.max(1, Math.round(cd * 10)));
  return "0." + tenth;
}
function applyCdVisual(entry, cd, total, canFlash) {
  if (!entry || !entry.btn || !entry.maskEl || !entry.textEl) return;
  var onCd = cd > 0;
  var ratio = onCd ? clamp(cd / Math.max(0.05, total || 1), 0, 1) : 0;
  var deg = onCd ? clamp(Math.round((1 - ratio) * 360), 0, 360) : 360;
  var txt = onCd ? formatCdText(cd) : "";
  if (entry._cdOn !== onCd) {
    var wasOn = entry._cdOn === true;
    entry._cdOn = onCd;
    entry.btn.classList.toggle("on-cd", onCd);
    if (!onCd) {
      entry._cdDeg = -1;
      entry.maskEl.style.removeProperty("--cd-deg");
      if (wasOn && canFlash && !reducedMotion) {
        entry.btn.classList.remove("cd-ready");
        void entry.btn.offsetWidth;
        entry.btn.classList.add("cd-ready");
      }
    }
  }
  if (onCd && entry._cdDeg !== deg) {
    entry._cdDeg = deg;
    entry.maskEl.style.setProperty("--cd-deg", deg + "deg");
  }
  if (entry._cdTxt !== txt) {
    entry._cdTxt = txt;
    entry.textEl.textContent = txt;
  }
}
function resetCdVisualCache() {
  ["q", "w", "e", "r"].forEach(function (k) {
    var c = skillBtnCache[k];
    if (!c) return;
    c._cdOn = false; c._cdDeg = -1; c._cdTxt = "";
    c.btn.classList.remove("on-cd", "cd-ready");
    c.maskEl.style.removeProperty("--cd-deg");
    c.textEl.textContent = "";
  });
  ["recall", "heal", "flicker"].forEach(function (k) {
    var c = utilBtnCache[k];
    if (!c) return;
    c._cdOn = false; c._cdDeg = -1; c._cdTxt = "";
    c.btn.classList.remove("on-cd", "cd-ready");
    if (c.maskEl) c.maskEl.style.removeProperty("--cd-deg");
    if (c.textEl) c.textEl.textContent = "";
  });
}
var skillBtnCache = {};
["q", "w", "e", "r"].forEach(function (k) {
  var btn = document.querySelector('.skillBtn[data-skill="' + k + '"]');
  var dots = btn.querySelector(".skill-rank-dots");
  var dotEls = [];
  for (var i = 0, n = k === "r" ? 3 : 5; i < n; i++) {
    var dot = document.createElement("i");
    dots.appendChild(dot); dotEls.push(dot);
  }
  var cdMaskEl = btn.querySelector(".cdMask");
  var cdTextEl = btn.querySelector(".cdText");
  skillBtnCache[k] = { btn: btn, cdMask: cdMaskEl, cdText: cdTextEl,
                       maskEl: cdMaskEl, textEl: cdTextEl,
                       _cdOn: false, _cdDeg: -1, _cdTxt: "",
                       tag: btn.querySelector(".sk-tag"),
                       lock: btn.querySelector(".skill-lock"),
                       dots: dotEls,
                       up: document.querySelector('.skill-up-hex[data-up="' + k + '"]') };
});
/* 任務二十技能點 UI：鎖定態（🔒 / R 未滿 6 等顯示 Lv6）、等級圓點；
   任務二十二外弧菱形 +：僅 mode=playing 且 canLevelSkill 的該顆顯示
   （其餘 .hidden），點完升級立即隱藏。簽章含 mode，updateHUD 每幀零重複寫入。 */
var skillRankSig = "";
function updateSkillRankUI() {
  if (!G || !G.player || !skillBtnCache.q) return;
  var p = G.player;
  var sig = G.mode + "|" + p.archetype + "|" + p.level + "|" + (p.skillPoints || 0) + "|" +
    ["q", "w", "e", "r"].map(function (k) { return skillRankOf(p, k); }).join(",");
  if (sig === skillRankSig) return;
  skillRankSig = sig;
  ["q", "w", "e", "r"].forEach(function (k) {
    var cache = skillBtnCache[k], rank = skillRankOf(p, k);
    cache.btn.classList.toggle("skill-locked", rank <= 0);
    cache.lock.textContent = rank > 0 ? "" :
      (k === "r" && p.level < 6 ? "🔒 Lv6" : "🔒");
    cache.dots.forEach(function (dot, i) {
      dot.classList.toggle("on", i < rank);
    });
    var showUp = G.mode === "playing" && canLevelSkill(p, k);
    if (cache.up) cache.up.classList.toggle("hidden", !showUp);
  });
}
function isOnlineClient() { return !!(G && G.online && typeof NET !== "undefined" && NET.isClient()); }
function isOnlineHost() { return !!(G && G.online && typeof NET !== "undefined" && NET.isHost()); }
function isOnlineLockstep() { return !!(G && G.online && typeof NET !== "undefined" && NET.isOnline()); }
function upgradePlayerSkill(k) {
  if (!G || !G.player) return false;
  if (isOnlineLockstep()) {
    if (!canLevelSkill(G.player, k)) return false;
    return NET.queueEvent(["lv", k]);
  }
  return levelUpSkill(G.player, k);
}
document.querySelectorAll(".skill-up-hex").forEach(function (btn) {
  // 任務二十二：pointerdown 立即升級（手機零延遲），600ms 內 click 不重複觸發
  // （鍵盤 Enter/Space 只發 click 時仍可升級）；三事件皆攔截不誤觸技能/搖桿
  var lastPointerUp = 0;
  btn.addEventListener("pointerdown", function (e) {
    e.stopPropagation(); e.preventDefault();
    lastPointerUp = Date.now();
    upgradePlayerSkill(btn.getAttribute("data-up"));
  });
  btn.addEventListener("touchstart", function (e) {
    e.stopPropagation(); e.preventDefault();
  }, { passive: false });
  btn.addEventListener("click", function (e) {
    e.stopPropagation(); e.preventDefault();
    if (Date.now() - lastPointerUp < 600) return;
    upgradePlayerSkill(btn.getAttribute("data-up"));
  });
});
/* ===== 任務十六迷你比分＋任務十七戰況資訊彈窗 =====
   即時血魔由角色頭頂 Canvas 血魔條承載；精確數值/等級/出裝點比分看。
   髒檢查：比分僅 kills 或整秒時間變動才寫 DOM。
   任務十七：點比分跳出全螢幕遮罩彈窗（同 shop/pause）並暫停 G.mode="info"，
   開啟當下 renderMatchInfoModal 渲染一次，收合零 DOM 寫入；
   ✕ 或點遮罩背景關閉恢復 playing，新局/回選單自動關閉。
   商店金錢標籤與藍 buff 圖示亦髒檢查。 */
var scoreSig = "";
var goldPrev = -1;
var matchInfoOpen = false;
function updateScoreChip() {
  var sig = G.kills.blue + ":" + G.kills.red + "|" + Math.floor(G.time);
  if (sig === scoreSig) return;
  scoreSig = sig;
  $("scoreBlue").textContent = G.kills.blue;
  $("scoreRed").textContent = G.kills.red;
  $("gameTime").textContent = fmtTime(G.time);
}
function matchRowHtml(h, label, cls, isPlayer) {
  var arch = ARCHETYPES[h.archetype];
  var st = heroStats(h);
  var xpTxt = isPlayer
    ? " · XP " + (h.level >= MAX_LEVEL ? 100 : Math.min(100, Math.round(h.xp / Math.max(1, h.xpNext) * 100))) + "%"
    : "";
  var slots = "", i, it;
  for (i = 0; i < 6; i++) {
    it = h.items[i] ? itemById(h.items[i]) : null;
    // 任務十七：6 格顯示圖示＋完整名＋shortTag，空欄淡色
    slots += it
      ? '<div class="mi-slot filled" title="' + it.name + '"><span class="mi-ic">' + it.icon +
        '</span><span class="mi-full">' + it.name + '</span><span class="mi-tag">' +
        (it.shortTag || "") + "</span></div>"
      : '<div class="mi-slot empty"><span class="mi-ic">·</span>' +
        '<span class="mi-full">空欄</span><span class="mi-tag">&nbsp;</span></div>';
  }
  var safeEsc = typeof escapeHtml === "function" ? escapeHtml : function (s) { return String(s || ""); };
  var heroShort = (typeof shortHeroName === "function" && arch) ? shortHeroName(arch) : h.name;
  var customName = h.playerName || ((typeof G !== "undefined" && G && G.online) ? (typeof getTeamDefaultName === "function" ? getTeamDefaultName(h.team) : "") : "");
  var nameHtml = customName
    ? safeEsc(customName) + ' <span class="mi-hero-sub">（' + safeEsc(heroShort) + "）</span>"
    : safeEsc(h.name);
  return '<div class="mi-row ' + cls + '">' +
    '<div class="mi-head"><span class="mi-name">' + arch.icon + " " + nameHtml + "</span>" +
    '<span class="mi-lv">Lv.' + h.level + "</span>" +
    '<span class="mi-kd">' + h.kills + "/" + h.deaths + " K/D</span></div>" +
    '<div class="mi-meta">' + label + " · HP " + Math.max(0, Math.ceil(h.hp)) + "/" + Math.round(st.maxHp) +
    " · MP " + Math.max(0, Math.ceil(h.mp)) + "/" + Math.round(st.maxMp) + xpTxt +
    (h.alive ? "" : " · 復活中") + "</div>" +
    '<div class="mi-items">' + slots + "</div></div>";
}
function formatNetDiagLine() {
  if (typeof NET === "undefined" || typeof NET.getNetStats !== "function") return "";
  var ns = NET.getNetStats();
  if (!ns) return "";
  var isSoloHost = (ns.role === "host" && NET.humanSlotIds && NET.humanSlotIds.length <= 1);
  if (isSoloHost) {
    return "📡 單人自訂 · 慢幀 " + ns.renderSlowFrames + " · tick " + ns.ticksRun;
  }
  var rttTxt = ns.rttAvg >= 0 ? ("均" + ns.rttAvg + "ms/峰" + ns.rttMax + "ms") : "--";
  return "📡 [" + ns.cause + "] RTT " + rttTxt +
    " · 等輸入 " + ns.waitFrames + "幀(" + ns.waitMsTotal + "ms/最長" + ns.waitMsMax + "ms)" +
    " · 追幀 " + ns.catchupFrames +
    " · 慢幀 " + ns.renderSlowFrames +
    " · 失配 " + ns.desyncCount;
}
function renderMatchInfoModal() {
  if (!G || !G.heroes || G.heroes.length < 2) return;
  var body = $("matchInfoBody");
  if (!body) return;
  var isMulti = G.heroes.length > 2;
  body.classList.toggle("mi-multi", isMulti);
  var html = "";
  if (G.online && typeof NET !== "undefined" && typeof NET.getNetStats === "function") {
    var safeEsc = typeof escapeHtml === "function" ? escapeHtml : function (s) { return String(s || ""); };
    html += '<div class="mi-net-diag" id="miNetDiag">' + safeEsc(formatNetDiagLine()) + "</div>";
  }
  ["blue", "red"].forEach(function (team) {
    G.heroes.forEach(function (h) {
      if (h.team !== team) return;
      var isMe = h === G.player;
      var lbl = (team === "blue" ? "藍方" : "紅方") + (isMe ? "（我方）" : (h.isBot ? "（標準電腦）" : (h.team === (G.player ? G.player.team : "blue") ? "（隊友）" : "（對手）")));
      html += matchRowHtml(h, lbl, team, isMe);
    });
  });
  body.innerHTML = html;
}
function openMatchInfo() {
  if (matchInfoOpen || !G || G.mode !== "playing") return;
  endAim(false);   // 蓄力中開啟視同放開（進冷卻），避免暫停期間狀態懸空
  input.atkHeld = attackPressed = false;
  resetFloatingJoy();
  matchInfoOpen = true;
  if (!G.online) G.mode = "info";   // 線上模式不暫停場上同步；單機暫停場上邏輯與計時
  renderMatchInfoModal();   // 開啟渲染一次，之後零 DOM 寫入
  $("matchInfoOverlay").classList.add("show");
  var chip = $("scoreChip");
  chip.classList.add("open");
  chip.setAttribute("aria-expanded", "true");
}
function closeMatchInfo() {
  if (!matchInfoOpen) return;   // 已關閉不寫 DOM（新局/回選單自動關閉用）
  matchInfoOpen = false;
  $("matchInfoOverlay").classList.remove("show");
  var chip = $("scoreChip");
  chip.classList.remove("open");
  chip.setAttribute("aria-expanded", "false");
  if (G && G.mode === "info") G.mode = "playing";   // 新局/回選單時 mode 已切換，不覆寫
}
function toggleMatchInfo() {
  if (matchInfoOpen) closeMatchInfo();
  else openMatchInfo();
}
(function initScoreChip() {
  var chip = $("scoreChip"), overlay = $("matchInfoOverlay");
  if (!chip || !overlay) return;
  // 攔截 pointer/touch 避免誤觸跟手搖桿；點比分開彈窗（暫停）
  chip.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  chip.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
  chip.addEventListener("click", function (e) { e.stopPropagation(); toggleMatchInfo(); });
  // 點遮罩背景（非面板）關閉；面板內點擊不關（✕ 由 modal-close-btn 統一綁定）
  overlay.addEventListener("click", function (e) {
    e.stopPropagation();
    if (e.target === overlay) closeMatchInfo();
  });
})();
/* 任務十八：訓練常駐按鈕顯示條件——僅訓練模式戰鬥中（暫停/彈窗開啟時
   由 overlay z30 覆蓋，同其他 HUD）；一般模式/主選單/結算隱藏。髒檢查零重複寫入。 */
var trainQuickPrev = null;
function updateTrainQuickBtn() {
  var show = !!(G && G.training && G.mode !== "menu" && G.mode !== "ended");
  if (show === trainQuickPrev) return;
  trainQuickPrev = show;
  $("trainQuickBtn").classList.toggle("hidden", !show);
}
(function initTrainQuickBtn() {
  var btn = $("trainQuickBtn");
  if (!btn) return;
  // 攔截 pointer/touch 避免誤觸跟手搖桿；點擊先釋放瞄準/搖桿再開訓練面板
  btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  btn.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!G || !G.training || G.mode !== "playing") return;
    endAim(false);
    resetFloatingJoy();
    openTrain();
  });
})();
/* v1.1-q：單機 AI 託管（自動觀戰）與 1×/2×/4× 倍速開關（不動線上 Lockstep） */
var aiWatch = false, simSpeed = 1, aiWatchSig = "";
function setAiWatch(on) {
  if (G && G.online) { aiWatch = false; return false; }
  aiWatch = !!on;
  input.atkHeld = attackPressed = false;
  input.atkTapPending = false;
  input.moving = false;
  if (typeof resetFloatingJoy === "function") resetFloatingJoy();
  if (typeof clearAtkChase === "function" && G && G.player) clearAtkChase(G.player);
  aiWatchSig = "";
  updateAiWatchUI();
  if (typeof toast === "function") toast(aiWatch ? "🤖 已開啟 AI 託管（自動觀戰）" : "🎮 已關閉 AI 託管");
  return aiWatch;
}
function setSimSpeed(spd) {
  if (G && G.online) { simSpeed = 1; return 1; }
  simSpeed = (spd === 4 || spd === 2) ? spd : 1;
  aiWatchSig = "";
  updateAiWatchUI();
  return simSpeed;
}
function updateAiWatchUI() {
  var bar = $("aiWatchBar");
  if (!bar) return;
  var show = !!(G && !G.online && G.mode !== "menu" && G.mode !== "ended");
  var sig = (show ? "1" : "0") + "|" + (aiWatch ? "1" : "0") + "|" + simSpeed;
  if (sig === aiWatchSig) return;
  aiWatchSig = sig;
  bar.classList.toggle("hidden", !show);
  if (!show) return;
  var bW = $("btnAiWatch"), bS = $("btnSimSpeed");
  if (bW) { bW.classList.toggle("active", aiWatch); bW.textContent = aiWatch ? "🤖 託管中" : "🤖 託管"; }
  if (bS) { bS.classList.toggle("active", simSpeed > 1); bS.textContent = simSpeed + "×"; }
}
(function initAiWatchBar() {
  var bar = $("aiWatchBar"), bW = $("btnAiWatch"), bS = $("btnSimSpeed");
  if (!bar) return;
  bar.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  bar.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
  if (bW) bW.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!G || G.online || G.mode !== "playing") return;
    setAiWatch(!aiWatch);
  });
  if (bS) bS.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!G || G.online || G.mode !== "playing") return;
    setSimSpeed(simSpeed === 1 ? 2 : (simSpeed === 2 ? 4 : 1));
  });
})();
/* 任務二十四底部三鍵：pointerdown 立即觸發（stop/prevent 防誤觸搖桿/普攻），
   click 僅供鍵盤 Enter/Space（600ms 內不重複）；冷卻遮罩/秒數與吟唱高亮
   走簽章髒檢查（整秒變化才寫 DOM）。桌面鍵 H/G/V 避開 B 商店/F=W 技能/D 右移。 */
var utilBtnCache = {};
["recall", "heal", "flicker"].forEach(function (k) {
  var btn = document.querySelector('.util-btn[data-util="' + k + '"]');
  if (btn) {
    var uMaskEl = btn.querySelector(".util-cd-mask");
    var uTextEl = btn.querySelector(".util-cd-text");
    utilBtnCache[k] = { btn: btn, mask: uMaskEl, text: uTextEl,
                        maskEl: uMaskEl, textEl: uTextEl,
                        _cdOn: false, _cdDeg: -1, _cdTxt: "" };
  }
});
function playerUtil(kind) {
  if (!G || G.mode !== "playing" || !G.player) return false;
  var p = G.player;
  if (!p.alive) { toast("復活後才能使用"); return false; }
  if (kind === "recall") {
    if (p.recallActive) return false;
    // 任務二十六：泉水內也可回城，不再阻擋
    if (isStunned(p) || isSleeping(p) || kongLocked(p) || p.kongChargingQ || p.peachChannelR || p.brickHookActive) {
      toast("目前無法回城"); return false;
    }
    if (isOnlineLockstep()) return NET.queueEvent(["ut", "recall"]);
    return castRecall(p);
  }
  if (kind === "heal") {
    if (p.brickHookActive) { toast("出鉤中無法使用"); return false; }
    if (p.utilCds && p.utilCds.heal > 0) {
      toast("恢復冷卻中（" + formatCdText(p.utilCds.heal) + " 秒）"); return false;
    }
    if (isOnlineLockstep()) return NET.queueEvent(["ut", "heal"]);
    return castRecovery(p);
  }
  if (kind === "flicker") {
    if (p.utilCds && p.utilCds.flicker > 0) {
      toast("瞬移冷卻中（" + formatCdText(p.utilCds.flicker) + " 秒）"); return false;
    }
    if (isStunned(p) || isSleeping(p) || isKongFlying(p) || p.brickHookActive) { toast("目前無法瞬移"); return false; }
    if (isOnlineLockstep()) return NET.queueEvent(["ut", "flicker", defaultAim("flicker").angle]);
    return castFlicker(p);
  }
  return false;
}
/* 任務二十五：回城/恢復 pointerdown 即時觸發不變；瞬移改瞄準流程——
   按下檢查存活/冷卻/暈眩/猩猩飛行後進 aiming.key="flicker"（startAim），
   拖曳方向瞄準（距離固定 96）、放開瞬移、拖回中心放開取消不扣冷卻、
   輕點朝搖桿/鍵盤方向（靜止 facing）。桌面 V 與鍵盤 click 維持即時。
   pointerup 更新 lastPointerUtil，防長拖後 click 重複觸發即時瞬移。 */
document.querySelectorAll(".util-btn").forEach(function (btn) {
  var lastPointerUtil = 0;
  var kind = btn.getAttribute("data-util");
  btn.addEventListener("pointerdown", function (e) {
    e.stopPropagation(); e.preventDefault();
    lastPointerUtil = Date.now();
    if (e.pointerType === "touch" || e.pointerType === "pen") input.mouseActive = false;
    if (kind === "flicker") {
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
      startAim("flicker", e.pointerType, e.pointerId, btn, e.clientX, e.clientY);
    } else playerUtil(kind);
  });
  btn.addEventListener("pointermove", function (e) {
    if (kind === "flicker" && aiming && aiming.key === "flicker" &&
        aiming.pointerId === e.pointerId) {
      e.preventDefault();
      updateAimDrag(e.clientX, e.clientY);
    }
  });
  btn.addEventListener("pointerup", function (e) {
    if (kind === "flicker" && aiming && aiming.key === "flicker" &&
        aiming.pointerId === e.pointerId) {
      e.preventDefault();
      lastPointerUtil = Date.now();
      updateAimDrag(e.clientX, e.clientY, true);
      endAim(true);
    }
  });
  btn.addEventListener("pointercancel", function (e) {
    if (kind === "flicker" && aiming && aiming.key === "flicker" &&
        aiming.pointerId === e.pointerId) {
      lastPointerUtil = Date.now();
      endAim(false);
    }
  });
  btn.addEventListener("touchstart", function (e) {
    e.stopPropagation(); e.preventDefault();
  }, { passive: false });
  btn.addEventListener("click", function (e) {
    e.stopPropagation(); e.preventDefault();
    if (Date.now() - lastPointerUtil < 600) return;
    playerUtil(kind);
  });
});
var utilSig = "";
function updateUtilBar() {
  if (!G || !G.player || !utilBtnCache.recall) return;
  var p = G.player;
  var healCd = p.utilCds ? p.utilCds.heal : 0;
  var flickCd = p.utilCds ? p.utilCds.flicker : 0;
  var healTotal = (p.utilCdTotals && p.utilCdTotals.heal) || RECOVERY_CD;
  var flickTotal = (p.utilCdTotals && p.utilCdTotals.flicker) || FLICKER_CD;
  var canFlash = G.mode === "playing";
  applyCdVisual(utilBtnCache.heal, healCd, healTotal, canFlash);
  applyCdVisual(utilBtnCache.flicker, flickCd, flickTotal, canFlash);
  var sig = G.mode + "|" + (p.alive ? 1 : 0) + "|" + (p.recallActive ? 1 : 0) + "|" +
    (G.time < (p.recoveryUntil || 0) ? 1 : 0);
  if (sig === utilSig) return;
  utilSig = sig;
  utilBtnCache.recall.btn.classList.toggle("util-active", !!p.recallActive);
  utilBtnCache.heal.btn.classList.toggle("util-active", G.time < (p.recoveryUntil || 0));
  ["recall", "heal", "flicker"].forEach(function (k) {
    utilBtnCache[k].btn.classList.toggle("util-dead", !p.alive);
  });
}
/* 任務二十五三鍵上方狀態圖示列：只上高價值限時狀態（最多 5 顆、重要度排序）。
   Buff：藍 buff🔵藍框/恢復💚綠/霸體🛡️金（猩猩蓄力/大招 kongSuperArmorUntil）/
   加速⚡青（speedBuffUntil-G.time>0.2）/遊俠核心🏹金（rapidUntil 與
   overloadUntil 合併取較長）；Debuff：暈眩💫紅/緩速❄️紫紅/重傷🩸暗紅
   （healCutUntil）/破甲🎯紅（armorBreakUntil）。
   不上：回城（按鈕高亮+法陣）、護盾（血條覆蓋段）、猩猩強化普攻（無時限）、
   劍士標記（swordMarkUntil 瞬態）、被塔鎖定（頭頂警告）、泉水禁療（0.6s）。
   秒數整數 ceil、簽章髒檢查變動才重繪、無狀態隱藏；死亡不顯示。 */
var statusSig = "";
function updateStatusBar() {
  var bar = $("statusBar");
  if (!bar || !G || !G.player) return;
  var p = G.player, now = G.time, list = [];
  if (p.alive && G.mode === "playing") {
    function add(pri, id, icon, cls, label, until) {
      var rem = until - now;
      if (rem > 0) list.push({ pri: pri, id: id, icon: icon, cls: cls,
                                label: label, sec: Math.ceil(rem) });
    }
    add(1, "stun", "💫", "st-red", "暈眩", p.stunUntil || 0);
    add(1, "sleep", "😴", "st-sleep", "睡眠", p.sleepUntil || 0);   // 任務二十六
    add(2, "poison", "☠️", "st-poison", "中毒", p.poisonUntil || 0);
    add(2, "epic", "🐉", "st-gold", "巨龍之力", p.epicBuffUntil || 0);
    add(2, "blue", "🔵", "st-blue", "藍 buff", p.blueBuffUntil || 0);
    add(2, "red", "🔴", "st-red", "紅 buff", p.redBuffUntil || 0);
    add(3, "rec", "💚", "st-green", "恢復中", p.recoveryUntil || 0);
    add(4, "super", "🛡️", "st-gold", "霸體", p.kongSuperArmorUntil || 0);
    add(5, "break", "🎯", "st-red", "破甲", p.armorBreakUntil || 0);
    add(5, "shred", "💣", "st-magenta", "破防", p.sheikArmorShredUntil || 0);
    add(6, "healcut", "🩸", "st-darkred", "重傷", p.healCutUntil || 0);
    add(7, "slow", "❄️", "st-magenta", "緩速", p.slowUntil || 0);
    add(8, "core", "🏹", "st-gold", "遊俠核心強化",
        Math.max(p.rapidUntil || 0, p.overloadUntil || 0));
    add(8, "foxSpd", "🦊", "st-gold", "連攜攻速", p.foxAtkSpdUntil || 0);
    if (p.archetype === "assassin" && (p.yoneQStacks || 0) >= 2 && now < (p.yoneQStackUntil || 0))
      add(3, "yoneQ", "🌪️", "st-cyan", "旋風就緒", p.yoneQStackUntil || 0);
    if (p.archetype === "assassin" && p.yoneE)
      add(2, "yoneE", "👻", "st-magenta", "靈魂解放", now + Math.max(0, p.yoneE.dur - p.yoneE.t));
    if (p.archetype === "mage") {
      var permAp = Math.round(p.magePermAp || 0);
      list.push({ pri: 3, id: "mageAp", icon: "✨", cls: "st-gold",
                  label: "秘法蓄積 +" + permAp + " AP", sec: "+" + permAp });
    }
    if ((p.speedBuffUntil || 0) - now > 0.2)
      add(9, "speed", "⚡", "st-cyan", "加速", p.speedBuffUntil || 0);
    // 任務三十四希克煙霧：區分隱匿中/現形中，顯示煙霧剩餘秒數
    if (p.archetype === "sheik" && typeof sheikSmokeZone === "function") {
      var smokeZone = sheikSmokeZone(p);
      if (smokeZone) {
        var stealthedNow = typeof sheikIsStealthed === "function" && sheikIsStealthed(p);
        add(8, stealthedNow ? "smokeStealth" : "smokeReveal", "🌫️", "st-cyan",
            stealthedNow ? "隱匿中" : "煙霧現形",
            now + Math.max(0, smokeZone.dur - smokeZone.t));
      }
    }
    list.sort(function (a, b) { return a.pri - b.pri; });
    list = list.slice(0, 5);
  }
  var sig = list.map(function (it) { return it.id + ":" + it.sec; }).join("|");
  if (sig === statusSig) return;
  statusSig = sig;
  if (!list.length) { bar.style.display = "none"; bar.innerHTML = ""; return; }
  bar.innerHTML = list.map(function (it) {
    return '<span class="status-cell ' + it.cls + '" data-status="' + it.id +
      '" title="' + it.label + ' ' + it.sec + ' 秒" aria-label="' + it.label +
      '，剩餘 ' + it.sec + ' 秒"><span class="st-icon">' + it.icon +
      '</span><span class="st-sec">' + it.sec + "</span></span>";
  }).join("");
  bar.style.display = "flex";
}
var netBadgeSig = "";
var _lastMiDiagAt = 0;
function updateNetHudBadge() {
  var el = $("netHudBadge");
  if (!el) return;
  var show = !!(G && G.online && typeof NET !== "undefined" && NET.isOnline() && G.mode !== "menu" && G.mode !== "ended");
  var txt = "";
  var diagLine = "";
  if (show) {
    diagLine = formatNetDiagLine();
    if (!NET.connected) {
      txt = (NET.isHost() && NET.humanSlotIds && NET.humanSlotIds.length <= 1) ? "🌐 自訂對戰" : "🔴 斷線重連中";
    }
    else if (NET.desyncCount > 0) txt = "⚠️ 同步偏差";
    else if (NET.waitingSince && Date.now() - NET.waitingSince > 350) txt = "⏳ 等輸入…";
    else if (NET.latency >= 0) {
      var dot = NET.latency < 100 ? "🟢" : (NET.latency < 220 ? "🟡" : "🔴");
      txt = dot + " " + NET.latency + "ms";
    } else txt = "🟢 連線中";
    if (matchInfoOpen && $("miNetDiag")) {
      var nowDiag = Date.now();
      if (nowDiag - _lastMiDiagAt >= 500) {
        _lastMiDiagAt = nowDiag;
        $("miNetDiag").textContent = diagLine;
      }
    }
  }
  var sig = (show ? "1" : "0") + "|" + txt + "|" + (show ? diagLine : "");
  if (sig === netBadgeSig) return;
  netBadgeSig = sig;
  el.classList.toggle("hidden", !show);
  if (show) {
    el.textContent = txt;
    el.title = diagLine;
  }
}
var respawnBarSig = "";
function updateRespawnBar() {
  var bar = $("respawnBar");
  if (!bar) return;
  var list = [];
  if (G && G.heroes && G.mode !== "menu" && G.mode !== "ended") {
    for (var i = 0; i < G.heroes.length; i++) {
      var h = G.heroes[i];
      if (h && !h.alive && h.respawn > 0) {
        list.push({
          team: h.team,
          archId: h.archetype,
          sec: Math.ceil(h.respawn)
        });
      }
    }
  }
  var sig = list.map(function (r) { return r.team + ":" + r.archId + ":" + r.sec; }).join("|");
  if (sig === respawnBarSig) return;
  respawnBarSig = sig;
  if (!list.length) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }
  bar.innerHTML = list.map(function (r) {
    var arch = ARCHETYPES[r.archId] || {};
    var nm = typeof shortHeroName === "function" ? shortHeroName(arch) : (arch.name || "");
    var cls = r.team === "blue" ? "rsp-blue" : "rsp-red";
    return '<span class="rsp-pill ' + cls + '">' +
      '<span class="rsp-ico">' + (arch.icon || "⏳") + '</span>' +
      '<span class="rsp-nm">' + nm + '</span>' +
      '<span class="rsp-sec">' + r.sec + 's</span></span>';
  }).join("");
  bar.classList.remove("hidden");
}
function updateHUD() {
  if (!G || !G.player) return;
  var p = G.player;
  updateScoreChip();
  updateRespawnBar();
  updateTrainQuickBtn();
  updateAiWatchUI();
  updateNetHudBadge();
  updateUtilBar();   // 任務二十四：三鍵冷卻/吟唱（簽章髒檢查）
  updateStatusBar();   // 任務二十五：三鍵上方狀態圖示列（簽章髒檢查）
  var gVal = Math.floor(p.gold);
  if (gVal !== goldPrev) { goldPrev = gVal; $("shopGoldVal").textContent = gVal; }
  var cdMul = (G.training && G.train) ? G.train.cdMul : 1;
  var canFlash = G.mode === "playing";
  ["q", "w", "e", "r"].forEach(function (k) {
    var cache = skillBtnCache[k];
    var def = skillDef(p, k);
    var total = (p.cdTotals && p.cdTotals[k] > 0)
      ? p.cdTotals[k]
      : Math.max(0.05, skillBaseCd(def, skillRankOf(p, k), k) * (1 - heroStats(p).cdr) * cdMul);
    applyCdVisual(cache, p.cds[k], total, canFlash);
    var recastE = (k === "e" && p.archetype === "assassin" && !!p.yoneE);
    cache.btn.classList.toggle("noMana", !recastE && p.mp < def.mana);
  });
  updateSkillRankUI();   // 任務二十：鎖定/圓點/+ 鈕（簽章髒檢查）
  // 普攻不顯示冷卻，只顯示按住狀態
  var atkHold = !!input.atkHeld && G.mode === "playing";
  $("btnAtk").classList.toggle("held", atkHold && (!input.atkMode || input.atkMode === 0));
  if ($("btnAtkMinion")) $("btnAtkMinion").classList.toggle("held", atkHold && input.atkMode === 1);
  if ($("btnAtkTower")) $("btnAtkTower").classList.toggle("held", atkHold && input.atkMode === 2);
  renderQuickRec();
  var db = $("deathBanner");
  var kbShowing = !!(KB_DOM && KB_DOM.el && KB_DOM.el.classList.contains("show"));
  if (!p.alive && G.mode === "playing" && !kbShowing) {
    db.style.display = "flex";
    var dbSig = p.archetype + ":" + p.team;
    if (db._avatarSig !== dbSig) {
      db._avatarSig = dbSig;
      var dbCv = $("dbAvatarCanvas");
      if (dbCv && typeof drawHeroPortraitCanvas === "function") {
        drawHeroPortraitCanvas(dbCv, p.archetype, p.team, "💀");
      }
    }
    $("deathText").textContent = "復活倒數 " + Math.ceil(Math.max(0, p.respawn)) + " 秒";
  } else db.style.display = "none";
  // 任務十七：戰況資訊彈窗開啟時渲染一次，updateHUD 不再寫入（收合零 DOM）
}

/* ---------- 快速推薦購買 ---------- */
var lastRecSig = "";
function renderQuickRec(force) {
  if (!G || !G.player) return;
  var p = G.player;
  // 任務十九：recommendedItems 推買得起的大裝（折抵價）或其散件（最多 2 件）；
  // 滿 6 格持散件仍可能推合成，故不再以格數直接擋下
  var recs = recommendedItems(p);
  // dirty check：簽名含推薦 id＋折抵後價格＋預購狀態
  var sig = p.archetype + "|" + (p.preOrderItemId || "") + "|" + recs.map(function (it) {
    return it.id + ":" + getItemPurchaseInfo(p, it).cost;
  }).join(",") + "|" + p.items.length;
  if (!force && sig === lastRecSig) return;
  lastRecSig = sig;
  var list = $("recList");
  list.innerHTML = "";
  // 0 件買得起（或裝備已滿）整區隱藏；1 件只顯示 1 顆，不顯示買不起的灰暗按鈕
  $("quickRec").style.display = recs.length ? "" : "none";
  if (!recs.length) return;
  var isPreOrder = !!p.preOrderItemId;
  recs.forEach(function (item) {
    var btn = document.createElement("button");
    btn.className = "recBtn";
    btn.setAttribute("data-rec", item.id);
    btn.innerHTML = '<span class="ric">' + item.icon + '</span><span class="rtx">' +
      '<span class="rline"><span class="rnm">' + (isPreOrder ? "📌 " : "") + item.name + '</span>' +
      '<span class="rpr">🪙' + getItemPurchaseInfo(p, item).cost + '</span></span>' +
      '<span class="rtag">' + (isPreOrder ? "預購推薦" : (item.shortTag || "")) + "</span></span>";
    btn.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      lastPointerRecAt = Date.now();
      buyQuick(item.id, btn);
    });
    btn.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (Date.now() - lastPointerRecAt < 600) return;
      buyQuick(item.id, btn);
    });
    list.appendChild(btn);
  });
}
var lastPointerRecAt = 0;
var lastPointerShopBtnAt = 0;
var lastPointerShopActAt = 0;
var lastPointerShopPreAt = 0;
var lastPointerCloseShopAt = 0;
function bindShopInstantBtn(btn, getLast, setLast) {
  if (!btn || btn._shopInstantBound) return;
  btn._shopInstantBound = true;
  btn.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled || typeof btn._action !== "function") return;
    setLast(Date.now());
    btn._action();
  });
  btn.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (Date.now() - getLast() < 600) return;
    if (btn.disabled || typeof btn._action !== "function") return;
    btn._action();
  });
}

function buyQuick(id, btn) {
  if (!G || (G.mode !== "playing" && G.mode !== "shop")) return;
  var item = itemById(id);
  var cost = getItemPurchaseInfo(G.player, item).cost;   // 任務十九：折抵後價格
  if (G.player.gold < cost) {
    toast("金錢不足：還差 " + Math.ceil(cost - G.player.gold) + " 金錢");
    if (btn) { btn.classList.remove("flash"); void btn.offsetWidth; btn.classList.add("flash"); }
    beep(220, 0.16, "square", 0.05, 160);
    return;
  }
  // 任務二十五：購買成功不跳中央文字/浮字（金錢與裝備格刷新已足夠），僅保留粒子
  if (buyItem(id, true))
    addParticles(G.player.x, G.player.y - 16, 22, "#ffd97a", 170, 0.6, 5);
}

/* ---------- 輸入 ---------- */
var input = {
  keys: {}, joyX: 0, joyY: 0, joyActive: false,
  mouseX: 0, mouseY: 0, mouseActive: false, atkHeld: false, atkTapPending: false,
  atkMode: 0, moveAngle: 0, moving: false
};
function atkModeName(m) { return m === 1 ? "minion" : (m === 2 ? "tower" : "auto"); }
/* 任務三十普攻距離圈狀態：普攻鍵 pointerdown/touchstart（及空白鍵/滑鼠
   左鍵）設 true，pointerup/pointercancel/touchend/blur 與既有 atkHeld
   清除路徑同步設 false；render drawAttackRange 讀取。 */
var attackPressed = false;
function viewScale() { return clamp(Math.min(VW, VH) / 520, 0.58, 1.08); }
function mouseWorld() {
  var s = viewScale();
  return { x: G.cam.x + (input.mouseX - VW / 2) / s, y: G.cam.y + (input.mouseY - VH / 2) / s };
}
function playerAim() {
  if (input.mouseActive) {
    var mw = mouseWorld(), p = G.player;
    return { angle: Math.atan2(mw.y - p.y, mw.x - p.x), x: mw.x, y: mw.y };
  }
  return smartAim(G.player);
}
function defaultAim(key, source) {
  var p = G.player;
  var mv = (typeof readLocalMoveVector === "function") ? readLocalMoveVector() : { moving: input.moving, angle: input.moveAngle };
  // 任務二十五瞬移輕點方向：搖桿/鍵盤移動向量優先，靜止取 facing（同 castFlicker）
  if (key === "flicker") {
    var fang = mv.moving ? mv.angle : p.facing;
    return { angle: fang, x: p.x + Math.cos(fang) * FLICKER_DIST,
             y: p.y + Math.sin(fang) * FLICKER_DIST };
  }
  if ((source === "key" || source === undefined) && input.mouseActive) return playerAim();
  return smartSkillAim(p, key, mv);
}
function playerCast(key) {
  if (G.mode !== "playing" || !G.player.alive) return;
  var a = defaultAim(key);
  if (isOnlineLockstep()) {
    NET.queueEvent(["sk", key, a.angle, a.x, a.y]);
    return;
  }
  castSkill(G.player, key, a);
}

/* ---------- 技能瞄準（按住顯示指示器、拖曳瞄準、放開施放） ---------- */
var aiming = null;
function isRotated() { return window.innerHeight >= window.innerWidth; }   // 與 CSS orientation:portrait（含正方形）一致，依 viewport 長寬比而非裝置方向
/* 直向視窗時舞台旋轉 -90 度：把螢幕座標換算成舞台（橫向）座標，
   搖桿/瞄準的相對位移才會正確。旋轉 -90 度時螢幕位移 (dx,dy)
   對應舞台位移 (-dy, dx)。 */
function toStagePoint(x, y) {
  if (!isRotated()) return { x: x, y: y };
  var dx = x - window.innerWidth / 2, dy = y - window.innerHeight / 2;
  return { x: VW / 2 - dy, y: VH / 2 + dx };
}
function aimFromDrag(dx, dy) {
  var p = G.player;
  var angle = Math.atan2(dy, dx);
  // 任務二十五瞬移拖曳：只取方向、距離固定 96（不因拖短只瞬一小段）
  if (aiming && aiming.key === "flicker")
    return { angle: angle, x: p.x + Math.cos(angle) * FLICKER_DIST,
             y: p.y + Math.sin(angle) * FLICKER_DIST };
  var drag = Math.sqrt(dx * dx + dy * dy);
  var def = aiming ? skillDef(p, aiming.key) : null;
  // 任務七十：依按鈕起點到螢幕邊緣剩餘空間動態計算該方向最大拖曳半徑，避免靠右/靠下邊緣時滑不到 100% 最遠距離
  var ox = (aiming && typeof aiming.startX === "number") ? aiming.startX : (aiming ? aiming.cx : VW / 2);
  var oy = (aiming && typeof aiming.startY === "number") ? aiming.startY : (aiming ? aiming.cy : VH / 2);
  var availEdge = Infinity;
  if (VW > 0 && VH > 0) {
    var edgePad = 12;
    var ux = Math.cos(angle), uy = Math.sin(angle);
    var tX = ux > 0.001 ? Math.max(0, (VW - edgePad) - ox) / ux
      : (ux < -0.001 ? Math.max(0, ox - edgePad) / (-ux) : Infinity);
    var tY = uy > 0.001 ? Math.max(0, (VH - edgePad) - oy) / uy
      : (uy < -0.001 ? Math.max(0, oy - edgePad) / (-uy) : Infinity);
    availEdge = Math.min(tX, tY);
  }
  var minDrag = 14;
  var baseDragR = (def && def.castRange && def.castRange > 520) ? 135
    : ((def && def.aim === "area" && def.castRange) ? 115 : 120);
  var maxDragR = Math.max(minDrag + 18, Math.min(baseDragR, availEdge));
  var ratio = clamp((drag - minDrag) / Math.max(1, maxDragR - minDrag), 0, 1);
  if (ratio >= 0.92) ratio = 1;
  if (def && def.castRange && def.castRange > 520) {
    // 任務十一/七十全場支援瞄準（猩猩 R castRange 3400）：拖曳比例映射至 120~castRange
    var reachFar = 120 + ratio * (def.castRange - 120);
    return { angle: angle,
             x: clamp(p.x + Math.cos(angle) * reachFar, 46, WORLD.w - 46),
             y: clamp(p.y + Math.sin(angle) * reachFar, 60, WORLD.h - 60) };
  }
  if (def && def.aim === "area" && def.castRange) {
    // 任務七十：區域指定技（如莉安格 Q/R、希克 E）同樣支援邊緣滿距吸附
    var minReach = Math.min(80, def.castRange * 0.25);
    var reachArea = minReach + ratio * (def.castRange - minReach);
    return { angle: angle,
             x: clamp(p.x + Math.cos(angle) * reachArea, 46, WORLD.w - 46),
             y: clamp(p.y + Math.sin(angle) * reachArea, 60, WORLD.h - 60) };
  }
  var reach = Math.min(520, Math.max(120, 120 + ratio * 400));
  return { angle: angle, x: p.x + Math.cos(angle) * reach, y: p.y + Math.sin(angle) * reach };
}
function startAim(key, source, pointerId, btn, cx, cy) {
  if (!G || G.mode !== "playing" || !G.player.alive) return false;
  // 任務二十五瞬移瞄準入口：存活（上方）/冷卻/暈眩/猩猩飛行檢查，不走技能點/魔力
  if (key === "flicker") {
    var fp = G.player;
    if (fp.utilCds && fp.utilCds.flicker > 0) {
      toast("瞬移冷卻中（" + formatCdText(fp.utilCds.flicker) + " 秒）"); return false;
    }
    if (isStunned(fp) || isSleeping(fp) || isKongFlying(fp) || fp.brickHookActive) { toast("目前無法瞬移"); return false; }
    if (aiming) endAim(false);
    var frect = btn ? btn.getBoundingClientRect() : null;
    var fcenter = frect
      ? toStagePoint(frect.left + frect.width / 2, frect.top + frect.height / 2)
      : toStagePoint(cx, cy);
    var fdown = (typeof cx === "number" && typeof cy === "number" && isFinite(cx) && isFinite(cy))
      ? toStagePoint(cx, cy) : fcenter;
    aiming = { key: "flicker", source: source, pointerId: pointerId, btn: btn,
               cx: fcenter.x, cy: fcenter.y, startX: fdown.x, startY: fdown.y,
               dragged: false, kongCharge: false, samusCharge: false,
               maxDrag: 0, cancel: false, aim: defaultAim("flicker", source) };
    if (btn) btn.classList.add("aiming");
    return true;
  }
  // 任務二十：未學技能不可瞄準/蓄力（按鈕鎖定態，點按給提示）
  if (skillRankOf(G.player, key) <= 0) {
    skillFail(key, key === "r" && G.player.level < 6
      ? "大招需 Lv6 才能學" : "尚未學會，先點金色 + 升級");
    return false;
  }
  if (isSleeping(G.player)) { skillFail(key, "睡眠中，無法施放"); return false; }
  if (G.player.peachChannelR) { skillFail(key, "吟唱中"); return false; }
  if (key === "e" && G.player.archetype === "assassin" && G.player.yoneE) {
    if (isStunned(G.player)) { skillFail("e", "暈眩中，無法施放"); return false; }
    if (isOnlineLockstep()) NET.queueEvent(["sk", "e", G.player.facing, G.player.x, G.player.y]);
    else castSkill(G.player, "e");
    return false;
  }
  if (G.player.yoneRWindup || G.player.brickEWindup || G.player.brickRChannel || G.player.brickHookActive || (G.player.castLockTimer || 0) > 0) { skillFail(key, "施放中"); return false; }
  // 任務二十八：薩姆斯雷射發射期間按住 R 拖曳轉向（不重施放、不查冷卻/魔力；
  // targetAngle 由 updateAimDrag/鍵盤迴圈更新，轉速上限 2.5 rad/s 在戰鬥層）
  if (key === "r" && G.player.archetype === "samus" && G.player.samusBeam) {
    if (aiming) endAim(false);
    var brect = btn ? btn.getBoundingClientRect() : null;
    var bcenter = brect
      ? toStagePoint(brect.left + brect.width / 2, brect.top + brect.height / 2)
      : toStagePoint(cx, cy);
    var bdown = (typeof cx === "number" && typeof cy === "number" && isFinite(cx) && isFinite(cy))
      ? toStagePoint(cx, cy) : bcenter;
    aiming = { key: "r", source: source, pointerId: pointerId, btn: btn,
               cx: bcenter.x, cy: bcenter.y, startX: bdown.x, startY: bdown.y,
               dragged: false, kongCharge: false, samusCharge: false,
               samusBeamAim: true, maxDrag: 0, cancel: false,
               aim: { angle: G.player.samusBeam.targetAngle,
                      x: G.player.x + Math.cos(G.player.samusBeam.targetAngle) * 440,
                      y: G.player.y + Math.sin(G.player.samusBeam.targetAngle) * 440 } };   // 任務二十九雷射長 440
    if (btn) btn.classList.add("aiming");
    return true;
  }
  if (aiming) endAim(false);
  // 任務十：森喜鋼 Q 按下即開始蓄力（任務十七：只扣魔力、放開才進冷卻），
  // aiming 僅追蹤放開時機；拖回中心不取消（魔力已扣，放開一律轉強化普攻）
  var kongCharge = (key === "q" && G.player.archetype === "kong");
  var samusCharge = (key === "q" && G.player.archetype === "samus");
  if (isOnlineLockstep()) {
    var cdDef = skillDef(G.player, key);
    if (G.player.cds[key] > 0) { skillFail(key, cdDef.name + " 冷卻中"); return false; }
    if (G.player.mp < cdDef.mana) { skillFail(key, "魔力不足"); return false; }
    if (kongCharge) {
      if (isStunned(G.player)) { skillFail("q", "暈眩中，無法施放"); return false; }
      NET.queueEvent(["cs", "q", defaultAim("q", source).angle]);
    } else if (samusCharge) {
      if (isStunned(G.player)) { skillFail("q", "暈眩中，無法施放"); return false; }
      if (G.player.samusBeam) { skillFail("q", "雷射發射中"); return false; }
      NET.queueEvent(["cs", "q", defaultAim("q", source).angle]);
    }
  } else {
    if (kongCharge && !kongStartCharge(G.player)) return false;
    // 任務二十八：薩姆斯 Q 按下即開始蓄能（只扣魔力、放開才進冷卻並發射），
    // 拖曳調整 samusChargeAngle、拖回中心不取消；輕點放開朝最近敵英雄
    if (samusCharge && !samusStartCharge(G.player, defaultAim(key, source).angle)) return false;
  }
  var def = skillDef(G.player, key);
  if (!kongCharge && !samusCharge && G.player.cds[key] > 0) { skillFail(key, def.name + " 冷卻中"); return false; }
  if (!kongCharge && !samusCharge && G.player.mp < def.mana) { skillFail(key, "魔力不足"); return false; }
  var rect = btn ? btn.getBoundingClientRect() : null;
  var center = rect
    ? toStagePoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    : toStagePoint(cx, cy);
  var downPt = (typeof cx === "number" && typeof cy === "number" && isFinite(cx) && isFinite(cy))
    ? toStagePoint(cx, cy) : center;
  aiming = {
    key: key, source: source, pointerId: pointerId, btn: btn,
    cx: center.x, cy: center.y, startX: downPt.x, startY: downPt.y,
    dragged: false, kongCharge: kongCharge, samusCharge: samusCharge,
    maxDrag: 0, cancel: false, aim: defaultAim(key, source)
  };
  if (btn) btn.classList.add("aiming");
  return true;
}
function updateAimDrag(cx, cy, isRelease) {
  if (!aiming) return;
  var sp = toStagePoint(cx, cy);
  var ox = (typeof aiming.startX === "number") ? aiming.startX : aiming.cx;
  var oy = (typeof aiming.startY === "number") ? aiming.startY : aiming.cy;
  var dx = sp.x - ox, dy = sp.y - oy;
  var drag = Math.sqrt(dx * dx + dy * dy);
  aiming.maxDrag = Math.max(aiming.maxDrag, drag);
  if (!aiming.dragged && drag >= (isRelease ? 26 : 20)) aiming.dragged = true;
  if (!aiming.dragged) {
    aiming.cancel = false;
    if (!aiming.samusBeamAim) aiming.aim = defaultAim(aiming.key, aiming.source);
  } else {
    aiming.cancel = !aiming.kongCharge && !aiming.samusCharge && !aiming.samusBeamAim &&
      aiming.maxDrag > 42 && drag < 18;   // 蓄力/蓄能/雷射轉向不可拖回取消
    if (drag >= 14) aiming.aim = aimFromDrag(dx, dy);
    else if (!aiming.cancel && !aiming.samusBeamAim) aiming.aim = defaultAim(aiming.key, aiming.source);
  }
  // 任務二十八：蓄能拖曳即時調發射角；雷射拖曳更新目標轉向角
  if (aiming.samusCharge && aiming.dragged && drag >= 14) {
    if (isOnlineLockstep()) NET.queueEvent(["ca", "q", aiming.aim.angle]);
    else if (G.player.samusChargingQ) G.player.samusChargeAngle = aiming.aim.angle;
  }
  if (aiming.samusBeamAim && aiming.dragged && drag >= 14) {
    if (isOnlineLockstep()) NET.queueEvent(["ca", "r", aiming.aim.angle]);
    else if (G.player.samusBeam) G.player.samusBeam.targetAngle = aiming.aim.angle;
  }
  if (aiming.btn && aiming.domCancel !== aiming.cancel) {
    aiming.domCancel = aiming.cancel;
    aiming.btn.classList.toggle("aiming", !aiming.cancel);
    aiming.btn.classList.toggle("aimCancel", !!aiming.cancel);
  }
}
function endAim(castIt) {
  if (!aiming) return false;
  var a = aiming;
  aiming = null;
  if (a.btn) a.btn.classList.remove("aiming", "aimCancel");
  // 任務十：森喜鋼 Q 放開（或中斷/失焦）一律結束蓄力轉強化普攻保留
  if (a.kongCharge) {
    if (isOnlineLockstep()) return NET.queueEvent(["cr", "q", null]);
    return kongReleaseCharge(G.player);
  }
  // 任務二十八：薩姆斯 Q 放開（或中斷/失焦）一律發射能量球；輕點（未拖曳）
  // 放開時重算朝最近敵人/面向，拖曳則朝拖曳角
  if (a.samusCharge) {
    var relAngle = a.dragged ? a.aim.angle : defaultAim("q", a.source).angle;
    if (isOnlineLockstep()) return NET.queueEvent(["cr", "q", relAngle]);
    return samusReleaseCharge(G.player, relAngle);
  }
  // 任務二十八：雷射轉向放開僅結束拖曳，雷射照常發射至 2.6s
  if (a.samusBeamAim) return true;
  // 任務二十五瞬移放開：拖曳方向/輕點預設方向瞬移；拖回取消不扣冷卻
  if (a.key === "flicker") {
    if (castIt && !a.cancel && G.mode === "playing" && G.player.alive) {
      var fAng = a.dragged ? a.aim.angle : defaultAim("flicker", a.source).angle;
      if (isOnlineLockstep()) return NET.queueEvent(["ut", "flicker", fAng]);
      return castFlicker(G.player, fAng);
    }
    if (castIt && a.cancel) toast("已取消施放");
    return false;
  }
  if (castIt && !a.cancel && G.mode === "playing" && G.player.alive) {
    var finalAim = (a.dragged || a.source === "key") ? a.aim : defaultAim(a.key, a.source);
    if (isOnlineLockstep()) return NET.queueEvent(["sk", a.key, finalAim.angle, finalAim.x, finalAim.y]);
    return castSkill(G.player, a.key, finalAim);
  }
  if (castIt && a.cancel) toast("已取消施放");
  return false;
}

var joyEl = $("joy"), joyKnob = $("joyKnob"), joyPointerId = null;
var joyRectCache = null;   // pointerdown / resize 時快取，pointermove 不再 getBoundingClientRect
function joySet(dx, dy) {
  var max = Math.max(30, joyEl.clientWidth / 2 - 16), d = Math.sqrt(dx * dx + dy * dy);
  if (d > max) { dx = dx / d * max; dy = dy / d * max; d = max; }
  joyKnob.style.transform = "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px))";
  if (d < 10) { input.joyX = 0; input.joyY = 0; }
  else {
    var scale = (d - 10) / Math.max(1, max - 10);
    input.joyX = (dx / d) * scale;
    input.joyY = (dy / d) * scale;
  }
}
function joyFromEvent(e) {
  if (!joyRectCache) joyRectCache = joyEl.getBoundingClientRect();
  var r = joyRectCache;
  var center = toStagePoint(r.left + r.width / 2, r.top + r.height / 2);
  var sp = toStagePoint(e.clientX, e.clientY);
  joySet(sp.x - center.x, sp.y - center.y);
}
joyEl.addEventListener("pointerdown", function (e) {
  if (JOY_MODE !== "fixed") return;   // 跟手模式由舞台層接管，舊搖桿不重複觸發
  e.preventDefault();
  joyRectCache = joyEl.getBoundingClientRect();
  joyPointerId = e.pointerId;
  try { joyEl.setPointerCapture(e.pointerId); } catch (err) {}
  input.joyActive = true; input.mouseActive = false;
  joyFromEvent(e);
});
joyEl.addEventListener("pointermove", function (e) {
  if (JOY_MODE !== "fixed" || e.pointerId !== joyPointerId) return;
  e.preventDefault();
  joyFromEvent(e);
});
function joyEnd(e) {
  if (e.pointerId !== joyPointerId) return;
  joyPointerId = null; input.joyActive = false;
  joySet(0, 0);
}
joyEl.addEventListener("pointerup", joyEnd);
joyEl.addEventListener("pointercancel", joyEnd);

/* ===== Gemini 任務三：跟手搖桿 + 旋轉舞台慣性捲動 =====
   整合適配（對照實際程式碼）：
   - 搖桿底座 id 為 #joy（非 #joyBase），輸入欄位為 input.joyX/joyY
     （非 input.jx/jy），搖桿頭 transform 需保留 translate(-50%,-50%)
     置中，故向量計算直接重用既有 joySet()（死區 7px、最大半徑
     joyEl.clientWidth/2-16：手機旋轉 52px、平板 58px），固定/跟手
     兩模式手感一致；Gemini 的 JOY_MAX_R/JOY_DEADZONE 常數不另設。
   - 既有輸入全為 Pointer Events（技能/普攻以 pointerId 追蹤多點），
     跟手搖桿改用 pointerdown/move/up + pointerId 追蹤（僅 touch/pen），
     與右手普攻/瞄準互不干擾；座標仍全面經 toStagePoint()，
     move 內不呼叫 getBoundingClientRect()。
   - 底座中心夾制在安全邊距內顯示，但向量原點用實際觸碰點，
     避免貼邊按下時出現反向假輸入。 */
var JOY_MODE = "floating";   // "floating" | "fixed"，預設跟手
var joyTouchId = null;
var joyOrigin = { x: 0, y: 0 };
var stageEl = document.getElementById("stage");

function isBlockedForFloatingJoy(target) {
  var el = target;
  while (el && el !== document.body && el.id !== "stage") {
    var tag = el.tagName;
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "A") return true;
    var id = el.id || "";
    var cls = typeof el.className === "string" ? el.className : "";
    if (id === "scoreChip" || id === "matchInfoOverlay" || id === "statusBar" ||
        id === "topBtns" || id === "shopCol" || id === "shopGoldTag" ||
        id === "quickRec" || id === "recList" || id === "shopOverlay" || id === "minimapWrap" ||
        id === "shopBtn" || id === "settingsBtn" || id === "skills" || id === "joy" ||
        id === "trainQuickBtn" || id === "utilBar" ||
        id === "aiWatchBar" || id === "btnAiWatch" || id === "btnSimSpeed" ||
        cls.indexOf("panel") !== -1 || cls.indexOf("overlay") !== -1 ||
        cls.indexOf("recBtn") !== -1 || cls.indexOf("skillBtn") !== -1 ||
        cls.indexOf("train-quick-btn") !== -1 || cls.indexOf("skill-up-hex") !== -1 ||
        cls.indexOf("util-btn") !== -1 ||
        cls.indexOf("iconBtn") !== -1) {
      return true;
    }
    el = el.parentNode;
  }
  return false;
}

function resetFloatingJoy() {
  joyTouchId = null;
  input.joyActive = false;
  joySet(0, 0);
  if (JOY_MODE === "floating" && joyEl) {
    joyEl.classList.remove("floating-active");
    joyEl.classList.add("floating-idle");
  }
}

function setJoystickMode(mode) {
  JOY_MODE = (mode === "fixed") ? "fixed" : "floating";
  joyTouchId = null;
  joyPointerId = null;
  input.joyActive = false;
  joySet(0, 0);
  if (JOY_MODE === "fixed") {
    joyEl.classList.remove("floating-idle");
    joyEl.classList.remove("floating-active");
    joyEl.style.left = "";
    joyEl.style.top = "";
    joyEl.style.bottom = "";
    joyRectCache = joyEl.getBoundingClientRect();
  } else {
    joyEl.classList.remove("floating-active");
    joyEl.classList.add("floating-idle");
  }
  var labels = document.querySelectorAll(".joy-mode-label");
  for (var i = 0; i < labels.length; i++) {
    labels[i].textContent = (JOY_MODE === "floating") ? "跟手" : "固定";
  }
}

function updateJoyVectorFromStagePoint(pt) {
  joySet(pt.x - joyOrigin.x, pt.y - joyOrigin.y);
}

function isInShopSafeZone(stagePt) {
  var pad = 22;
  var ids = ["shopCol", "shopBtn", "settingsBtn", "quickRec"];
  for (var i = 0; i < ids.length; i++) {
    var el = document.getElementById(ids[i]);
    if (!el || el.offsetParent === null) continue;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    var tl = toStagePoint(r.left, r.top), br = toStagePoint(r.right, r.bottom);
    var minX = Math.min(tl.x, br.x) - pad, maxX = Math.max(tl.x, br.x) + pad;
    var minY = Math.min(tl.y, br.y) - pad, maxY = Math.max(tl.y, br.y) + pad;
    if (stagePt.x >= minX && stagePt.x <= maxX && stagePt.y >= minY && stagePt.y <= maxY) return true;
  }
  return false;
}

function initFloatingJoystickEvents(stage) {
  stage.addEventListener("pointerdown", function (e) {
    if (JOY_MODE !== "floating") return;
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    if (!G || G.mode !== "playing") return;
    if (joyTouchId !== null) return;   // 左手已在控搖桿，右手去按技能/普攻
    if (isBlockedForFloatingJoy(e.target)) return;
    var pt = toStagePoint(e.clientX, e.clientY);
    if (isInShopSafeZone(pt)) return;
    if (pt.x > VW * 0.48) return;      // 僅限左半邊空白區域觸發
    joyTouchId = e.pointerId;
    joyOrigin.x = pt.x;
    joyOrigin.y = pt.y;
    var pad = 64;
    var bx = Math.max(pad, Math.min(VW * 0.48, pt.x));
    var by = Math.max(pad, Math.min(VH - pad, pt.y));
    var halfW = (joyEl.offsetWidth || 120) * 0.5;
    var halfH = (joyEl.offsetHeight || 120) * 0.5;
    joyEl.style.left = Math.round(bx - halfW) + "px";
    joyEl.style.top = Math.round(by - halfH) + "px";
    joyEl.style.bottom = "auto";
    joyEl.classList.remove("floating-idle");
    joyEl.classList.add("floating-active");
    input.joyActive = true;
    input.mouseActive = false;
    updateJoyVectorFromStagePoint(pt);
  }, { passive: true });

  stage.addEventListener("pointermove", function (e) {
    if (JOY_MODE !== "floating" || joyTouchId === null) return;
    if (e.pointerId !== joyTouchId) return;
    updateJoyVectorFromStagePoint(toStagePoint(e.clientX, e.clientY));
  }, { passive: true });

  function onJoyEnd(e) {
    if (joyTouchId === null || e.pointerId !== joyTouchId) return;
    resetFloatingJoy();
  }
  stage.addEventListener("pointerup", onJoyEnd, { passive: true });
  stage.addEventListener("pointercancel", onJoyEnd, { passive: true });
}

/* 旋轉舞台專用慣性捲動：rotate(-90deg) 下原生 overflow-y 與物理
   螢幕軸向錯位，改以 toStagePoint() 的舞台 Y 位移驅動 scrollTop；
   非旋轉（平板橫向）完全不介入，維持原生捲動。
   適配：實際捲動容器為選單/結算整片 .panel 與任務十七彈窗的 .panel-body
   （shop/pause/matchInfo/train，head 固定 ✕ 不捲），無 .shop-list/.train-body；
   拖曳後 click 抑制改用時間窗並在下一次 touchstart 清除，避免誤吃下一次正常點按。 */
function enableRotatedScroll(el) {
  if (!el || el._rotScrollBound) return;
  el._rotScrollBound = true;

  var activeId = null;
  var startY = 0;
  var lastY = 0;
  var lastT = 0;
  var velY = 0;   // px per ms
  var dragged = false;
  var rafId = 0;
  var suppressClickUntil = 0;

  function stopInertia() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    velY = 0;
  }

  function runInertia() {
    if (Math.abs(velY) < 0.04) {
      rafId = 0;
      return;
    }
    var prev = el.scrollTop;
    el.scrollTop -= velY * 16;
    velY *= 0.92;   // 慣性阻尼
    if (el.scrollTop === prev) {
      velY = 0;
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(runInertia);
  }

  el.addEventListener("touchstart", function (e) {
    if (!isRotated()) return;
    if (e.touches.length !== 1) return;
    stopInertia();
    suppressClickUntil = 0;   // 上一次拖曳的 click 已在本次觸碰前處理完
    var t = e.touches[0];
    var pt = toStagePoint(t.clientX, t.clientY);
    activeId = t.identifier;
    startY = pt.y;
    lastY = pt.y;
    lastT = Date.now();
    velY = 0;
    dragged = false;
    e.stopPropagation();   // 阻止冒泡到遊戲搖桿/技能
  }, { passive: true });

  el.addEventListener("touchmove", function (e) {
    if (!isRotated() || activeId === null) return;
    var t = null;
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeId) { t = e.changedTouches[i]; break; }
    }
    if (!t) return;
    var pt = toStagePoint(t.clientX, t.clientY);
    var dy = pt.y - lastY;
    var totalMove = Math.abs(pt.y - startY);
    if (!dragged && totalMove > 6) dragged = true;
    if (dragged) {
      // 手指在旋轉畫面往上滑 -> pt.y 變小 (dy < 0) -> scrollTop 增加
      el.scrollTop -= dy;
      var now = Date.now();
      var dt = Math.max(1, now - lastT);
      velY = velY * 0.4 + (dy / dt) * 0.6;
      lastT = now;
      e.preventDefault();   // 防止整個舞台被拖動
    }
    lastY = pt.y;
    e.stopPropagation();
  }, { passive: false });

  function onEnd(e) {
    if (activeId === null) return;
    var matched = false;
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeId) { matched = true; break; }
    }
    if (!matched) return;
    activeId = null;
    if (dragged) {
      suppressClickUntil = Date.now() + 400;
      if (Math.abs(velY) > 0.08) rafId = requestAnimationFrame(runInertia);
    }
    dragged = false;
    e.stopPropagation();
  }

  el.addEventListener("touchend", onEnd, { passive: true });
  el.addEventListener("touchcancel", onEnd, { passive: true });

  // 剛完成拖曳時攔截隨後可能誤觸的 click，正常點按完全放行
  el.addEventListener("click", function (e) {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntil = 0;
    }
  }, true);
}

function initRotatedScrollPanels() {
  var selectors = [".panel:not(.modalPanel)", ".panel-body", ".hs-hero-grid", ".hs-right", ".home-left", ".room-body", ".aov-shop-cats", ".aov-shop-center", ".aov-detail-body"];   // 選角雙排＋彈窗＋商店三欄各自捲動
  for (var i = 0; i < selectors.length; i++) {
    var nodes = document.querySelectorAll(selectors[i]);
    for (var j = 0; j < nodes.length; j++) enableRotatedScroll(nodes[j]);
  }
  // 面板外層遮罩不讓觸控透穿到背後的跟手搖桿/普攻
  var overlays = document.querySelectorAll(".overlay");
  for (var k = 0; k < overlays.length; k++) {
    overlays[k].addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
    overlays[k].addEventListener("touchmove", function (e) { e.stopPropagation(); }, { passive: true });
    overlays[k].addEventListener("pointerdown", function (e) { e.stopPropagation(); }, { passive: true });
  }
}

document.querySelectorAll(".joyModeBtn").forEach(function (btn) {
  btn.addEventListener("click", function () {
    setJoystickMode(JOY_MODE === "floating" ? "fixed" : "floating");
    beep(880, 0.08, "triangle", 0.04);
  });
});
var minimapPreview = { active: false, pointerId: null, x: 0, y: 0, snapBack: false };
function resetMinimapPreview(shouldSnapBack) {
  if (shouldSnapBack && minimapPreview.active) minimapPreview.snapBack = true;
  minimapPreview.active = false;
  minimapPreview.pointerId = null;
  if (shouldSnapBack && typeof updateCamera === "function") updateCamera(0);
}
function minimapEventToWorld(e) {
  if (!mm) return null;
  var r = mm.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  var pt = toStagePoint(e.clientX, e.clientY);
  var tl = toStagePoint(r.left, r.top);
  var br = toStagePoint(r.right, r.bottom);
  var minX = Math.min(tl.x, br.x), maxX = Math.max(tl.x, br.x);
  var minY = Math.min(tl.y, br.y), maxY = Math.max(tl.y, br.y);
  var u = clamp((pt.x - minX) / Math.max(1, maxX - minX), 0, 1);
  var v = clamp((pt.y - minY) / Math.max(1, maxY - minY), 0, 1);
  return { x: u * WORLD.w, y: v * WORLD.h };
}
(function initMinimapPreviewEvents() {
  var wrap = $("minimapWrap");
  if (wrap) {
    wrap.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
    wrap.addEventListener("touchmove", function (e) { e.stopPropagation(); }, { passive: true });
  }
  if (!mm) return;
  mm.addEventListener("pointerdown", function (e) {
    if (!G || G.mode !== "playing") return;
    e.preventDefault();
    e.stopPropagation();
    var w = minimapEventToWorld(e);
    if (!w) return;
    minimapPreview.active = true;
    minimapPreview.snapBack = false;
    minimapPreview.pointerId = e.pointerId;
    minimapPreview.x = w.x;
    minimapPreview.y = w.y;
    if (typeof updateCamera === "function") updateCamera(0);
    try { mm.setPointerCapture(e.pointerId); } catch (err) {}
  });
  mm.addEventListener("pointermove", function (e) {
    if (!minimapPreview.active || e.pointerId !== minimapPreview.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    var w = minimapEventToWorld(e);
    if (!w) return;
    minimapPreview.x = w.x;
    minimapPreview.y = w.y;
    if (typeof updateCamera === "function") updateCamera(0);
  });
  function onMmEnd(e) {
    if (!minimapPreview.active) return;
    if (e && e.pointerId != null && minimapPreview.pointerId != null && e.pointerId !== minimapPreview.pointerId) return;
    resetMinimapPreview(true);
  }
  mm.addEventListener("pointerup", onMmEnd);
  mm.addEventListener("pointercancel", onMmEnd);
  mm.addEventListener("lostpointercapture", onMmEnd);
})();

initFloatingJoystickEvents(stageEl);
initRotatedScrollPanels();
setJoystickMode("floating");

var atkPointerId = null;
function atkModeFromBtnId(id) {
  return id === "btnAtkMinion" ? 1 : (id === "btnAtkTower" ? 2 : 0);
}
function isAtkBtnId(id) {
  return id === "btnAtk" || id === "btnAtkMinion" || id === "btnAtkTower";
}
document.querySelectorAll(".skillBtn").forEach(function (btn) {
  btn.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    if (e.pointerType === "touch" || e.pointerType === "pen") input.mouseActive = false;
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    if (isAtkBtnId(btn.id)) {
      atkPointerId = e.pointerId;
      input.atkMode = atkModeFromBtnId(btn.id);
      input.atkHeld = attackPressed = true;
      input.atkTapPending = true;
      var atkAng = input.mouseActive ? playerAim().angle : null;
      if (!isOnlineLockstep() && G.mode === "playing" && G.player.alive) {
        var mvAtk = readLocalMoveVector();
        triggerHeroAttackIntent(G.player, atkAng, atkModeName(input.atkMode), mvAtk.moving);
        input.atkTapPending = false;
      }
    } else {
      startAim(btn.getAttribute("data-skill"), e.pointerType, e.pointerId, btn, e.clientX, e.clientY);
    }
  });
  btn.addEventListener("pointermove", function (e) {
    if (aiming && aiming.pointerId === e.pointerId) {
      e.preventDefault();
      updateAimDrag(e.clientX, e.clientY);
    }
  });
  btn.addEventListener("pointerup", function (e) {
    e.preventDefault();
    if (isAtkBtnId(btn.id)) {
      if (e.pointerId === atkPointerId) {
        atkPointerId = null; input.atkHeld = attackPressed = false; input.atkMode = 0;
      }
    } else if (aiming && aiming.pointerId === e.pointerId) {
      updateAimDrag(e.clientX, e.clientY, true);
      endAim(true);
    }
  });
  btn.addEventListener("pointercancel", function (e) {
    if (isAtkBtnId(btn.id)) {
      if (e.pointerId === atkPointerId) {
        atkPointerId = null; input.atkHeld = attackPressed = false; input.atkMode = 0;
      }
    } else if (aiming && aiming.pointerId === e.pointerId) endAim(false);
  });
});

/* 任務三十：普攻鍵 touchstart/touchend/touchcancel/blur 同步 attackPressed */
["btnAtk", "btnAtkMinion", "btnAtkTower"].forEach(function (bid) {
  var ab = $(bid);
  if (!ab) return;
  ab.addEventListener("touchstart", function () { attackPressed = true; input.atkMode = atkModeFromBtnId(bid); }, { passive: true });
  ab.addEventListener("touchend", function () { attackPressed = false; }, { passive: true });
  ab.addEventListener("touchcancel", function () { attackPressed = false; }, { passive: true });
  ab.addEventListener("blur", function () { attackPressed = false; input.atkMode = 0; });
});
cv.addEventListener("pointermove", function (e) {
  if (e.pointerType !== "mouse") return;
  var sp = toStagePoint(e.clientX, e.clientY);
  input.mouseX = sp.x; input.mouseY = sp.y; input.mouseActive = true;
});
cv.addEventListener("pointerdown", function (e) {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  var sp = toStagePoint(e.clientX, e.clientY);
  input.mouseX = sp.x; input.mouseY = sp.y; input.mouseActive = true;
  input.atkMode = 0;
  input.atkHeld = attackPressed = true;
  input.atkTapPending = true;
  if (!isOnlineLockstep() && G.mode === "playing" && G.player.alive) {
    var mvAtk2 = readLocalMoveVector();
    triggerHeroAttackIntent(G.player, playerAim().angle, "auto", mvAtk2.moving);
    input.atkTapPending = false;
  }
});
window.addEventListener("pointerup", function (e) {
  if (e.pointerType === "mouse" && !input.keys["Space"]) {
    input.atkHeld = attackPressed = false;
  }
});
document.addEventListener("contextmenu", function (e) { e.preventDefault(); });

window.addEventListener("keydown", function (e) {
  var ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) return;
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(e.code) >= 0) e.preventDefault();
  if (e.repeat) { input.keys[e.code] = true; return; }
  input.keys[e.code] = true;
  if (G.mode === "menu" && (e.code === "Enter" || e.code === "Space")) {
    if (typeof NET !== "undefined" && NET.isOnline()) return;
    startGame(selectedDiff, selectedHero); return;
  }
  if (e.code === "KeyM") { toggleSound(); return; }
  if (G.mode === "playing") {
    var skillKey = { KeyQ: "q", Digit1: "q", KeyF: "w", Digit2: "w",
                     KeyE: "e", Digit3: "e", KeyR: "r", Digit4: "r" }[e.code];
    // 任務二十：Alt+Q/W/E/R 直接點技（不進瞄準）
    if (e.altKey && skillKey) {
      e.preventDefault();
      upgradePlayerSkill(skillKey);
      return;
    }
    if (skillKey) {
      var sbtn = document.querySelector('.skillBtn[data-skill="' + skillKey + '"]');
      startAim(skillKey, "key", null, sbtn, input.mouseX, input.mouseY);
    }
    else if (e.code === "Space") {
      input.atkMode = 0;
      input.atkHeld = attackPressed = true;
      input.atkTapPending = true;
    }
    // 任務二十四三鍵鍵盤：H 回城 / G 恢復 / V 瞬移（B 商店、F=W 技能、D 右移皆已佔用）
    else if (e.code === "KeyH") playerUtil("recall");
    else if (e.code === "KeyG") playerUtil("heal");
    else if (e.code === "KeyV") playerUtil("flicker");
    else if (e.code === "KeyB") toggleShop();
    else if (e.code === "KeyT" && G.training) openTrain();
    else if (e.code === "KeyP" || e.code === "Escape") {
      if ($("shopOverlay") && $("shopOverlay").classList.contains("show")) closeShop();
      else openPause("pause");
    }
  } else if (G.mode === "train") {
    if (e.code === "KeyT" || e.code === "Escape") closeTrain();
  } else if (G.mode === "paused") {
    if (e.code === "KeyP" || e.code === "Escape") closePause();
  } else if (G.mode === "shop") {
    if (e.code === "KeyB" || e.code === "Escape") toggleShop();
  } else if (G.mode === "info") {
    if (e.code === "Escape") closeMatchInfo();
  } else if (G.mode === "ended" && e.code === "Enter") {
    restartGame();
  }
});
window.addEventListener("keyup", function (e) {
  input.keys[e.code] = false;
  if (e.code === "Space") {
    input.atkHeld = attackPressed = false;
  }
  var skillKey = { KeyQ: "q", Digit1: "q", KeyF: "w", Digit2: "w",
                   KeyE: "e", Digit3: "e", KeyR: "r", Digit4: "r" }[e.code];
  if (skillKey && aiming && aiming.source === "key" && aiming.key === skillKey) endAim(true);
});
window.addEventListener("blur", function () {
  input.keys = {}; input.atkHeld = attackPressed = false; input.atkTapPending = false; input.atkMode = 0;
  if (!isOnlineLockstep() && G && G.player && typeof clearAtkChase === "function") clearAtkChase(G.player);
  endAim(false); resetFloatingJoy(); resetMinimapPreview();
});
document.addEventListener("gesturestart", function (e) { e.preventDefault(); });
document.addEventListener("dblclick", function (e) { e.preventDefault(); });
document.addEventListener("visibilitychange", function () {
  if (document.hidden && G && G.mode === "playing" && !G.online) openPause("pause");
});

/* ---------- 流程控制 ---------- */
var selectedDiff = "normal";
var selectedHero = "ranged";
var selectedAiHeroId = "random";   // 任務十一自選對手："random"（預設，玩家以外隨機）或 archetype id（允許鏡像）
var selectedMode = "normal";   // normal | training
var menuTab = "mine";          // mine（我方角色）| foe（對手角色）
var menuView = "home";         // home | room | select
var hsState = {
  mode: "bot",                 // bot | training | online
  step: 1,                     // 1=選己方 | 2=選對手(僅打電腦/訓練場)
  blueHero: null,
  redHero: "random",
  previewId: null,
  activeSkill: "p",
  locked: false
};
var pickCountdownTimer = 0;

function shortHeroName(arch) { return arch.blueName.slice(2); }   // 蒼藍森喜鋼 -> 森喜鋼
function makeHeroAvatarHtml(id) {
  if (id === "random") return "🎲";
  var arch = ARCHETYPES[id];
  if (!arch) return "?";
  return '<img src="assets/img/heroes/' + id + '.png" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline\'" /><span style="display:none">' + arch.icon + "</span>";
}
function stopPickCountdown() {
  if (pickCountdownTimer) { clearInterval(pickCountdownTimer); pickCountdownTimer = 0; }
}
function showMenuView(viewName) {
  menuView = viewName || "home";
  if ($("viewHome")) $("viewHome").classList.toggle("hidden", menuView !== "home");
  if ($("viewOnlineRoom")) $("viewOnlineRoom").classList.toggle("hidden", menuView !== "room");
  if ($("viewHeroSelect")) $("viewHeroSelect").classList.toggle("hidden", menuView !== "select");
  if (menuView === "room") renderOnlineRoom();
  else if (menuView === "select") renderHeroSelect();
}
function renderHeroDetail(id) { renderHeroSelect(); }
function renderSkillList(archId) { renderHeroSelect(); }
function renderHeroGrid() { renderHeroSelect(); }

function openHeroSelect(mode) {
  hsState.mode = mode || "bot";
  hsState.step = 1;
  hsState.blueHero = null;
  hsState.redHero = hsState.mode === "online" ? null : "random";
  hsState.previewId = null;
  hsState.activeSkill = "p";
  hsState.locked = false;
  selectedMode = hsState.mode === "training" ? "training" : "normal";
  showMenuView("select");
}

function renderHsHeroGrid() {
  var grid = $("hsHeroGrid");
  if (!grid) return;
  grid.innerHTML = "";
  var curPick = (hsState.mode !== "online" && hsState.step === 2) ? hsState.redHero : hsState.previewId;
  var locked = !!(hsState.mode === "online" && (hsState.locked || (typeof NET !== "undefined" && NET.localLocked)));
  if (hsState.mode !== "online" && hsState.step === 2) {
    var rndBtn = document.createElement("button");
    rndBtn.type = "button";
    rndBtn.className = "hs-hero-item" + (curPick === "random" ? " sel" : "");
    rndBtn.innerHTML = '<div class="hs-av">🎲</div><span class="hs-nm">隨機</span><span class="hs-rl">系統指派</span>';
    rndBtn.addEventListener("click", function () { selectHeroOption("random"); });
    grid.appendChild(rndBtn);
  }
  Object.keys(ARCHETYPES).forEach(function (id) {
    var arch = ARCHETYPES[id];
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hs-hero-item" + (curPick === id ? " sel" : "");
    btn.disabled = locked;
    btn.innerHTML = '<div class="hs-av">' + makeHeroAvatarHtml(id) + '</div>' +
      '<span class="hs-nm">' + shortHeroName(arch) + '</span>' +
      '<span class="hs-rl">' + arch.role + "</span>";
    btn.addEventListener("click", function () { selectHeroOption(id); });
    grid.appendChild(btn);
  });
}

function renderHsSkillTip() {
  var tip = $("hsSkillTip");
  if (!tip) return;
  var id = hsState.previewId;
  if (!id || id === "random" || !ARCHETYPES[id]) {
    tip.classList.add("hidden");
    return;
  }
  var arch = ARCHETYPES[id];
  var skKey = hsState.activeSkill || "p";
  tip.classList.remove("hidden");
  if (skKey === "p") {
    var pas = arch.passive || { name: "", icon: "✨", desc: "" };
    tip.innerHTML = "<b>" + pas.icon + " 被動 · " + pas.name + "</b>：" + pas.desc;
  } else {
    var d = arch.skills[skKey];
    tip.innerHTML = "<b>" + d.icon + " " + skKey.toUpperCase() + " · " + d.name +
      "</b>（魔 " + d.mana + " · 冷卻 " + d.cd + "s）：" + d.desc;
  }
}

function renderHsCenter() {
  var id = hsState.previewId;
  var isEmpty = !id;
  var isRnd = id === "random";
  if ($("hsEmptyPrompt")) $("hsEmptyPrompt").classList.toggle("hidden", !isEmpty);
  if ($("hsRandomPrompt")) $("hsRandomPrompt").classList.toggle("hidden", !isRnd);
  if ($("hsPreviewWrap")) $("hsPreviewWrap").classList.toggle("hidden", isEmpty || isRnd);
  if (isEmpty || isRnd || !ARCHETYPES[id]) {
    if ($("hsSkillTip")) $("hsSkillTip").classList.add("hidden");
    return;
  }
  var arch = ARCHETYPES[id];
  if ($("hsHeroName")) $("hsHeroName").textContent = shortHeroName(arch);
  if ($("hsHeroRole")) $("hsHeroRole").textContent = arch.role;
  if ($("hsHeroStats")) {
    $("hsHeroStats").textContent = "生命 " + arch.hp + " · 魔力 " + arch.mp +
      " · 攻擊 " + arch.ad + (arch.ap > 0 ? " · 法強 " + arch.ap : "") +
      " · 射程 " + arch.range + " · 移速 " + arch.speed;
  }
  var skCol = $("hsSkillCol");
  if (skCol) {
    skCol.innerHTML = "";
    var entries = [{ key: "p", icon: (arch.passive && arch.passive.icon) || "✨", label: "被動" }];
    ["q", "w", "e", "r"].forEach(function (k) {
      entries.push({ key: k, icon: arch.skills[k].icon, label: k.toUpperCase() });
    });
    entries.forEach(function (en) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "hs-sk-btn" + (hsState.activeSkill === en.key ? " sel" : "");
      b.innerHTML = en.icon + '<span class="hs-sk-k">' + en.label + "</span>";
      b.addEventListener("click", function () {
        hsState.activeSkill = en.key;
        renderHsCenter();
      });
      b.addEventListener("mouseenter", function () {
        if (hsState.activeSkill !== en.key) {
          hsState.activeSkill = en.key;
          renderHsCenter();
        }
      });
      skCol.appendChild(b);
    });
  }
  renderHsSkillTip();
  var previewTeam = (hsState.mode === "online" && typeof NET !== "undefined")
    ? (NET.localTeam || "blue") : (hsState.step === 2 ? "red" : "blue");
  if (typeof drawHeroPreviewCanvas === "function" && $("hsPreviewCanvas")) {
    drawHeroPreviewCanvas($("hsPreviewCanvas"), id, previewTeam, performance.now());
  }
}

function renderHsRight() {
  var isOnline = hsState.mode === "online";
  var myTeam = (isOnline && typeof NET !== "undefined") ? (NET.localTeam || "blue") : "blue";
  var blueId = isOnline ? (myTeam === "blue" ? hsState.previewId : null) : hsState.blueHero;
  var redId = isOnline ? (myTeam === "red" ? hsState.previewId : null) : (hsState.step === 2 ? hsState.redHero : null);

  function fillSlot(teamKey, heroId, locked, subText, hiddenEnemy) {
    var icoEl = $(teamKey === "blue" ? "hsBlueIco" : "hsRedIco");
    var nmEl = $(teamKey === "blue" ? "hsBlueName" : "hsRedName");
    var subEl = $(teamKey === "blue" ? "hsBlueSub" : "hsRedSub");
    var boxEl = $(teamKey === "blue" ? "hsSlotBlue" : "hsSlotRed");
    if (!icoEl || !nmEl || !subEl || !boxEl) return;
    boxEl.classList.toggle("locked", !!locked);
    if (hiddenEnemy) {
      icoEl.innerHTML = locked ? "🔒" : "?";
      nmEl.textContent = locked ? "對手已鎖定" : "對手挑選中…";
      subEl.textContent = locked ? "盲選已確認" : "隱藏對手英雄";
      return;
    }
    if (!heroId) {
      icoEl.innerHTML = "?";
      nmEl.textContent = "尚未選擇";
      subEl.textContent = subText;
    } else if (heroId === "random") {
      icoEl.innerHTML = "🎲";
      nmEl.textContent = "隨機英雄";
      subEl.textContent = subText;
    } else if (ARCHETYPES[heroId]) {
      icoEl.innerHTML = makeHeroAvatarHtml(heroId);
      nmEl.textContent = shortHeroName(ARCHETYPES[heroId]);
      subEl.textContent = locked ? "✅ " + subText : subText;
    }
  }

  if (isOnline) {
    var netLocLock = !!(typeof NET !== "undefined" && NET.localLocked);
    var prog = (typeof NET !== "undefined" && typeof NET.getLockProgress === "function")
      ? NET.getLockProgress() : { locked: netLocLock ? 1 : 0, total: 2 };
    var counts = (typeof NET !== "undefined" && typeof NET.getSlotCounts === "function")
      ? NET.getSlotCounts() : { blue: 1, red: 1, bots: 0, modeLabel: "1v1" };
    var myDisp = (typeof NET !== "undefined" && NET.localName) ? NET.localName : (myTeam === "blue" ? "藍方玩家" : "紅方玩家");
    var allySub = myDisp + "（你 · " + (typeof NET !== "undefined" && NET.localSlotId ? NET.localSlotId : "") + "）";
    var foeSub = "盲選進度 " + prog.locked + "/" + prog.total + (counts.bots > 0 ? " · 含電腦 " + counts.bots : "");
    fillSlot(myTeam, myTeam === "blue" ? blueId : redId, netLocLock, allySub, false);
    fillSlot(myTeam === "blue" ? "red" : "blue", null, prog.locked >= prog.total, foeSub, true);
  } else {
    fillSlot("blue", blueId, hsState.step === 2, "我方出戰", false);
    fillSlot("red", redId, false, hsState.step === 2 ? "電腦出戰" : "待挑選對手", false);
  }

  if ($("hsDiffBox")) $("hsDiffBox").classList.toggle("hidden", isOnline || hsState.step !== 2);
  if ($("hsOnlineHint")) $("hsOnlineHint").classList.toggle("hidden", !isOnline);
  document.querySelectorAll("#hsDiffRow .diffBtn").forEach(function (b) {
    b.classList.toggle("sel", b.getAttribute("data-diff") === selectedDiff);
  });

  var btn = $("btnHsPrimary");
  if (!btn) return;
  if (isOnline) {
    var lockedNow = !!(typeof NET !== "undefined" && NET.localLocked);
    var progBtn = (typeof NET !== "undefined" && typeof NET.getLockProgress === "function")
      ? NET.getLockProgress() : { locked: lockedNow ? 1 : 0, total: 2 };
    if (lockedNow) {
      btn.disabled = true;
      btn.textContent = (progBtn.locked >= progBtn.total) ? "⚔️ 即將進入戰場…" : ("✔ 已鎖定（" + progBtn.locked + "/" + progBtn.total + "）");
    } else if (!hsState.previewId) {
      btn.disabled = true;
      btn.textContent = "請先選擇英雄";
    } else {
      btn.disabled = false;
      btn.textContent = "✔ 確認鎖定";
    }
  } else if (hsState.step === 1) {
    if (!hsState.blueHero) {
      btn.disabled = true;
      btn.textContent = "請先選擇英雄";
    } else {
      btn.disabled = false;
      btn.textContent = "挑選對手 →";
    }
  } else {
    btn.disabled = false;
    btn.textContent = hsState.mode === "training" ? "🎯 進入訓練場" : "⚔️ 開始遊戲";
  }
}

function renderHeroSelect() {
  if ($("hsModePill")) {
    $("hsModePill").textContent = hsState.mode === "online" ? "線上 1v1 盲選"
      : (hsState.mode === "training" ? "訓練場" : "打電腦");
  }
  if ($("hsTitle")) {
    $("hsTitle").textContent = hsState.mode === "online" ? "60 秒盲選英雄"
      : (hsState.step === 1 ? "第一步：選擇我方英雄" : "第二步：選擇電腦對手與難度");
  }
  if ($("hsLeftHead")) {
    $("hsLeftHead").textContent = (hsState.mode !== "online" && hsState.step === 2) ? "電腦英雄清單" : "我方英雄清單";
  }
  if ($("hsTimer")) $("hsTimer").classList.toggle("hidden", hsState.mode !== "online");
  if ($("btnHsBack")) {
    $("btnHsBack").textContent = hsState.mode === "online" ? "✕ 離開房間"
      : (hsState.step === 2 ? "← 重選我方" : "← 返回主畫面");
  }
  renderHsHeroGrid();
  renderHsCenter();
  renderHsRight();
}

function selectHeroOption(id) {
  if (hsState.mode === "online" && (hsState.locked || (typeof NET !== "undefined" && NET.localLocked))) return;
  hsState.previewId = id;
  hsState.activeSkill = "p";
  if (hsState.mode === "online") {
    selectedHero = id;
    if (typeof NET !== "undefined" && NET.setLocalPick) NET.setLocalPick(id);
    updateSkillButtons(id);
  } else if (hsState.step === 1) {
    hsState.blueHero = id;
    selectedHero = id;
    updateSkillButtons(id);
  } else {
    hsState.redHero = id;
    selectedAiHeroId = id;
  }
  renderHeroSelect();
}

document.querySelectorAll("#hsDiffRow .diffBtn").forEach(function (btn) {
  btn.addEventListener("click", function () {
    selectedDiff = btn.getAttribute("data-diff") || "normal";
    renderHsRight();
  });
});
if ($("btnModeBot")) {
  $("btnModeBot").addEventListener("click", function () { openHeroSelect("bot"); });
}
if ($("btnHomeTrain")) {
  $("btnHomeTrain").addEventListener("click", function () { openHeroSelect("training"); });
}
if ($("btnModeOnline")) {
  $("btnModeOnline").addEventListener("click", function () { showMenuView("room"); });
}
if ($("btnHomeHelp")) {
  $("btnHomeHelp").addEventListener("click", function () {
    if ($("homeHelpOverlay")) $("homeHelpOverlay").classList.add("show");
  });
}
if ($("homeHelpOverlay")) {
  $("homeHelpOverlay").addEventListener("click", function (e) {
    if (e.target === $("homeHelpOverlay")) $("homeHelpOverlay").classList.remove("show");
  });
}
if ($("btnHsPrimary")) {
  $("btnHsPrimary").addEventListener("click", function () {
    if (hsState.mode === "online") {
      if (!hsState.previewId || (typeof NET !== "undefined" && NET.localLocked)) return;
      hsState.locked = true;
      if (typeof NET !== "undefined") NET.lockBlindPick(hsState.previewId);
      renderHeroSelect();
    } else if (hsState.step === 1) {
      if (!hsState.blueHero) return;
      hsState.step = 2;
      hsState.previewId = hsState.redHero || "random";
      hsState.activeSkill = "p";
      renderHeroSelect();
    } else {
      startGame(selectedDiff, hsState.blueHero || selectedHero, hsState.redHero || "random",
        hsState.mode === "training" ? "training" : "normal");
    }
  });
}
if ($("btnHsBack")) {
  $("btnHsBack").addEventListener("click", function () {
    if (hsState.mode === "online") {
      stopPickCountdown();
      if (typeof NET !== "undefined") NET.leaveRoom("", true);
      showMenuView("room");
      return;
    }
    if (hsState.step === 2) {
      hsState.step = 1;
      hsState.previewId = hsState.blueHero;
      hsState.activeSkill = "p";
      renderHeroSelect();
      return;
    }
    showMenuView("home");
  });
}
function updateSkillButtons(archId) {
  var arch = ARCHETYPES[archId];
  var tags = SKILL_TAGS[archId] || {};
  ["q", "w", "e", "r"].forEach(function (k) {
    var btn = document.querySelector('.skillBtn[data-skill="' + k + '"]');
    var d = arch.skills[k];
    btn.querySelector(".icon").textContent = d.icon;
    btn.querySelector(".cost").textContent = "魔 " + d.mana;
    if (skillBtnCache[k] && skillBtnCache[k].tag) {
      skillBtnCache[k].tag.textContent = tags[k] || "";
    }
    btn.setAttribute("aria-label", k.toUpperCase() + " 技能 " + d.name + "（按住拖曳瞄準）");
    var hex = document.querySelector('.skill-up-hex[data-up="' + k + '"]');
    if (hex) hex.setAttribute("aria-label", "升級 " + k.toUpperCase() + " 技能 " + d.name);
  });
  $("atkIcon").textContent = { ranged: "🏹", melee: "🗡️", mage: "✨", tank: "🪝", assassin: "⚔️", kong: "🦍", peach: "👑", samus: "🔫", fox: "🦊", sheik: "🥷" }[archId] || "⚔️";
}
function hideOverlays(keepMenu) {
  ["menuOverlay", "homeHelpOverlay", "pauseOverlay", "shopOverlay", "endOverlay", "trainOverlay", "matchInfoOverlay", "vsOverlay"].forEach(function (id) {
    if (keepMenu && id === "menuOverlay") return;
    if ($(id)) $(id).classList.remove("show", "vs-in", "vs-out");
  });
}
/* v1.1-m：選角確認 → 轉場切入 VS 列陣（380ms 滑入淡入覆蓋選角）→ 列陣約 5 秒 →
   立即切為 playing（Lockstep 同步起算點）並播放 380ms 單次平滑淡出離場（.vs-out，不閃兩次）。 */
var VS_DURATION_MS = 5000, VS_ENTER_MS = 380, VS_EXIT_MS = 380;
var vsTimers = { enter: 0, done: 0, exit: 0, tick: 0 };
function cancelVsTransition() {
  clearTimeout(vsTimers.enter); clearTimeout(vsTimers.done); clearTimeout(vsTimers.exit); clearInterval(vsTimers.tick);
  vsTimers.enter = vsTimers.done = vsTimers.exit = vsTimers.tick = 0;
  var ov = $("vsOverlay");
  if (ov) ov.classList.remove("show", "vs-in", "vs-out");
}
function buildVsCard(h) {
  var arch = ARCHETYPES[h.archetype];
  var card = document.createElement("div");
  card.className = "vs-card";
  var cv = document.createElement("canvas");
  cv.className = "vs-av-canvas"; cv.width = 112; cv.height = 112;
  if (typeof drawHeroPortraitCanvas === "function") drawHeroPortraitCanvas(cv, h.archetype, h.team, "⚔️");
  var heroName = (typeof shortHeroName === "function" && arch) ? shortHeroName(arch) : h.name;
  var player;
  if (G.online) {
    player = h.isBot ? (h.playerName || "標準電腦") : (h.playerName || (h.team === "blue" ? "藍方玩家" : "紅方玩家"));
  } else {
    player = h.isPlayer ? (h.playerName || "玩家") : ("電腦 AI" + (G.training ? "" : " · " + G.diff.label));
  }
  var info = document.createElement("div");
  info.className = "vs-card-info";
  var n1 = document.createElement("div"); n1.className = "vs-hero"; n1.textContent = heroName;
  var n2 = document.createElement("div"); n2.className = "vs-role"; n2.textContent = arch ? arch.role : "";
  var n3 = document.createElement("div"); n3.className = "vs-player"; n3.textContent = player;
  info.appendChild(n1); info.appendChild(n2); info.appendChild(n3);
  card.appendChild(cv); card.appendChild(info);
  return card;
}
function enterVsTransition(modeLabel, onReady) {
  cancelVsTransition();
  var ov = $("vsOverlay");
  if (!ov || !G) { if (onReady) onReady(); return; }
  G.mode = "vs";
  ["blue", "red"].forEach(function (team) {
    var box = $(team === "blue" ? "vsBlueCards" : "vsRedCards");
    box.innerHTML = "";
    G.heroes.forEach(function (h) { if (h.team === team) box.appendChild(buildVsCard(h)); });
  });
  var fill = $("vsBarFill"), tag = $("vsModeTag");
  var t0 = performance.now();
  fill.style.transition = "none"; fill.style.width = "0%";
  tag.textContent = modeLabel + " · " + Math.ceil(VS_DURATION_MS / 1000) + "s";
  ov.classList.remove("vs-in", "vs-out");
  ov.classList.add("show");
  void ov.offsetWidth;
  ov.classList.add("vs-in");
  fill.style.transition = "width " + VS_DURATION_MS + "ms linear"; fill.style.width = "100%";
  beep(440, 0.12, "triangle", 0.05);
  vsTimers.enter = setTimeout(function () {
    var menuOv = $("menuOverlay");
    if (menuOv) menuOv.classList.remove("show");
  }, VS_ENTER_MS);
  vsTimers.tick = setInterval(function () {
    var rem = Math.max(0, Math.ceil((VS_DURATION_MS - (performance.now() - t0)) / 1000));
    tag.textContent = modeLabel + " · " + rem + "s";
  }, 200);
  vsTimers.done = setTimeout(function () {
    clearTimeout(vsTimers.enter); clearInterval(vsTimers.tick);
    vsTimers.enter = vsTimers.tick = vsTimers.done = 0;
    var menuOv2 = $("menuOverlay");
    if (menuOv2) menuOv2.classList.remove("show");
    if (!G || G.mode !== "vs") { cancelVsTransition(); return; }
    G.mode = "playing";
    lastTs = performance.now();
    lockstepAccum = 0;
    if (onReady) onReady();
    // 單次平滑淡出切入戰鬥（pointer-events: none 不擋操作，不影響雙端同步起算點）
    ov.classList.remove("vs-in");
    ov.classList.add("vs-out");
    vsTimers.exit = setTimeout(function () {
      vsTimers.exit = 0;
      ov.classList.remove("show", "vs-out");
    }, VS_EXIT_MS);
  }, VS_DURATION_MS);
}
function startGame(diffKey, heroId, aiHeroId, modeKey) {
  // 任務十一：未明示對手時用選角畫面的 selectedAiHeroId（一般/訓練/重開皆適用，
  // "random" 每局重抽、指定角色含鏡像固定生成）
  setupWorld(diffKey || selectedDiff, heroId || selectedHero, aiHeroId || selectedAiHeroId);
  initGameRng((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
  if (typeof initEpicMatch === "function") initEpicMatch();
  selectedHero = G.heroId;
  if (G.player && typeof getSavedPlayerName === "function") G.player.playerName = getSavedPlayerName();
  G.training = (modeKey || selectedMode) === "training";
  G.train = G.training ? trainSettings : null;
  G.mode = "playing";
  lastTs = performance.now();
  hideOverlays(true);
  closeMatchInfo();   // 任務十七：新局自動關閉戰況彈窗
  endAim(false);
  input.atkHeld = attackPressed = false;
  resetFloatingJoy();
  resetMinimapPreview();
  $("feed").innerHTML = "";
  resetKillBanner();
  scoreSig = ""; goldPrev = -1; statusSig = "";   // 任務十六/二十五：比分/金錢/狀態列髒檢查重置
  skillRankSig = ""; respawnBarSig = "";   // 任務二十/五十七：技能點/復活倒數簽章重置
  lastRecSig = "";
  resetCdVisualCache();
  updateSkillButtons(G.heroId);
  updateHUD();
  enterVsTransition(G.training ? "訓練場" : ("對戰 · " + G.diff.label), function () {
    announce(G.training ? "🎯 訓練場" : "⚔️ 戰鬥開始",
      G.training ? "點小地圖下方「🛠️ 訓練」可調冷卻/無敵/金錢/等級/AI，死亡 1.5 秒復活"
                 : G.player.name + " vs " + G.aiHero.name + "，摧毀敵方主堡！");
    feed("難度：" + G.diff.label + " · 你是" + G.player.name + "，AI 是" + G.aiHero.name +
      "（" + ARCHETYPES[G.aiHero.archetype].role + "）");
    feed("🪙 左上推薦裝備點了直接買，或開商店挑裝備（上限 6 件）");
    feed("✨ 開局有 1 技能點：點技能左上金色 + 學第一招，大招 Lv6 解鎖");
    feed("🔵 河道左上方有藍 buff 野怪；⚠️ 塔連續打你會越打越痛");
    beep(523, 0.15, "triangle", 0.07); setTimeout(function () { beep(784, 0.2, "triangle", 0.07); }, 120);
    updateHUD();
  });
}
function startOnlineGame(matchConfigOrTeam, blueArch, redArch, seed) {
  var cfg = null;
  if (matchConfigOrTeam && typeof matchConfigOrTeam === "object" && Array.isArray(matchConfigOrTeam.slots)) {
    cfg = matchConfigOrTeam;
  } else {
    var legacyMyTeam = matchConfigOrTeam === "red" ? "red" : "blue";
    cfg = {
      seed: seed || (typeof NET !== "undefined" ? NET.seed : 0x12345678),
      hz: (typeof NET !== "undefined" ? NET.lockstepHz : 30),
      delay: (typeof NET !== "undefined" ? NET.inputDelay : 3),
      diffKey: "normal",
      slots: [
        { slotId: "B1", team: "blue", heroId: blueArch || "ranged", isBot: false, peerId: legacyMyTeam === "blue" ? "me" : "other", name: (typeof NET !== "undefined" && NET.hostName) ? NET.hostName : "藍方玩家" },
        { slotId: "R1", team: "red", heroId: redArch || "ranged", isBot: false, peerId: legacyMyTeam === "red" ? "me" : "other", name: (typeof NET !== "undefined" && NET.clientName) ? NET.clientName : "紅方玩家" }
      ]
    };
  }
  var myPid = (matchConfigOrTeam && typeof matchConfigOrTeam === "object")
    ? (typeof NET !== "undefined" ? NET.localPeerId : "host") : "me";
  if (typeof setupCustomWorld === "function") {
    setupCustomWorld(cfg, myPid);
  } else {
    setupWorld("normal", blueArch || "ranged", redArch || "ranged");
  }
  initGameRng(cfg.seed || (typeof NET !== "undefined" ? NET.seed : 0x12345678));
  if (typeof initEpicMatch === "function") initEpicMatch();
  G.tick = 0;
  G.time = 0;
  G.renderAlpha = 1;
  lockstepAccum = 0;
  lastTs = performance.now();
  G.online = true;
  aiWatch = false; simSpeed = 1; aiWatchSig = "";
  G.onlineRole = (typeof NET !== "undefined" && NET.isClient()) ? "client" : "host";
  G.training = false;
  G.train = null;
  G.mode = "playing";
  var blueCount = G.heroes.filter(function (h) { return h.team === "blue"; }).length;
  var redCount = G.heroes.filter(function (h) { return h.team === "red"; }).length;
  var modeText = blueCount + "v" + redCount;
  G.heroId = G.player.archetype;
  selectedHero = G.heroId;
  G.cam.x = G.player.x;
  G.cam.y = G.player.y;
  hideOverlays(true);
  closeMatchInfo();
  endAim(false);
  input.atkHeld = attackPressed = false;
  input.atkTapPending = false;
  resetFloatingJoy();
  resetMinimapPreview();
  $("feed").innerHTML = "";
  resetKillBanner();
  scoreSig = ""; goldPrev = -1; statusSig = ""; skillRankSig = ""; lastRecSig = ""; netBadgeSig = ""; respawnBarSig = "";
  resetCdVisualCache();
  updateSkillButtons(G.heroId);
  updateHUD();
  enterVsTransition("線上自訂 " + modeText, function () {
    if (typeof NET !== "undefined" && NET.isOnline()) emitLocalLockstepTurn(NET.inputDelay);
    announce("🌐 線上自訂 " + modeText + " 開始", "摧毀敵方主堡，奪取勝利！");
    feed("🌐 連線自訂對戰 " + modeText + "（" + (typeof NET !== "undefined" ? NET.lockstepHz : 30) + "Hz Lockstep）已啟動");
    feed(G.player.team === "blue" ? "🔵 你目前位於藍方陣營" : "🔴 你目前位於紅方陣營");
    beep(523, 0.15, "triangle", 0.07); setTimeout(function () { beep(784, 0.2, "triangle", 0.07); }, 120);
    updateHUD();
  });
}
function restartGame() {
  if (G && G.online) return;
  startGame(G ? G.diffKey : selectedDiff, G ? G.heroId : selectedHero, null,
    G && G.training ? "training" : "normal");
}
function toMenu(skipNetLeave) {
  stopPickCountdown();
  cancelVsTransition();
  if (skipNetLeave !== true && typeof NET !== "undefined" && NET.isOnline()) {
    NET.leaveRoom("", true);
  }
  setupWorld(selectedDiff, selectedHero, selectedAiHeroId);
  G.mode = "menu";
  G.training = false; G.train = null; G.online = false; G.onlineRole = "offline";
  closeMatchInfo();   // 任務十七：回選單自動關閉戰況彈窗
  resetKillBanner();
  endAim(false);
  input.atkHeld = attackPressed = false;
  resetFloatingJoy();
  resetMinimapPreview();
  hideOverlays();
  lastRecSig = "";
  updateSkillButtons(selectedHero);
  showMenuView("home");
  $("menuOverlay").classList.add("show");
  scoreSig = ""; goldPrev = -1; statusSig = ""; skillRankSig = ""; netBadgeSig = ""; respawnBarSig = "";
  resetCdVisualCache();
  updateHUD();
}
function openPause(kind) {
  if (G.mode !== "playing") return;
  endAim(false);
  input.atkHeld = attackPressed = false;
  resetFloatingJoy();   // 任務十六：點 ⚙️ 先釋放跟手搖桿再暫停開設定面板
  if (!G.online) G.mode = "paused";
  // 訓練設定僅訓練模式顯示；線上模式隱藏訓練與重開；操作說明每次開啟先收合
  $("btnTrainSettings").style.display = (G.training && !G.online) ? "" : "none";
  $("btnRestart").style.display = G.online ? "none" : "";
  $("btnToMenu").textContent = G.online ? "離開房間（返回主選單）" : "返回主選單";
  $("pauseHelp").style.display = "none";
  $("btnHelpToggle").setAttribute("aria-expanded", "false");
  $("btnHelpToggle").textContent = "📖 操作說明（點按展開）";
  syncSoundLabel();
  if (kind === "restart" && !G.online) {
    $("pauseTitle").textContent = "重新開始？";
    $("pauseText").textContent = "目前這局的進度將會放棄，重新開始一局。";
    $("btnResume").textContent = "取消，繼續遊戲";
    $("btnRestart").textContent = "確認重新開始";
  } else {
    $("pauseTitle").textContent = "⚙️ 設定";
    $("pauseText").textContent = G.online ? "線上對戰進行中（開啟設定不會暫停遊戲）。" : "戰鬥暫停中，喝口水再上。";
    $("btnResume").textContent = G.online ? "關閉設定" : "繼續遊戲";
    $("btnRestart").textContent = "重新開始";
  }
  $("pauseOverlay").classList.add("show");
}
function closePause() {
  if (G.mode === "paused") G.mode = "playing";
  $("pauseOverlay").classList.remove("show");
}
function endGame(winner) {
  if (G.mode === "ended" || G.training) return;
  G.mode = "ended"; G.winner = winner;
  resetFloatingJoy();
  var myTeam = (G.player && G.player.team) ? G.player.team : "blue";
  var win = winner === myTeam;
  if (!(KB_DOM && KB_DOM.el && KB_DOM.el.classList.contains("show"))) {
    enqueueKillBanner({
      killerArch: null,
      killerBadge: "team_crest",
      killerTeam: winner,
      killerName: TEAM[winner].name + "方",
      victimArch: null,
      victimBadge: "nexus",
      victimTeam: enemyOf(winner),
      victimName: "主堡",
      label: win ? "主堡告捷" : "主堡淪陷",
      tag: win ? "敵方主堡已摧毀" : "我方主堡已摧毀",
      tone: winner,
      showSlash: true,
      durMs: 2800
    });
  }
  sfx(win ? "win" : "lose");
  if (!reducedMotion) G.cam.shake = 14;
  setTimeout(function () {
    if (G.mode !== "ended") return;
    $("endTitle").textContent = win ? "🏆 勝利！" : "💀 敗北";
    $("endTitle").style.color = win ? "#ffd97a" : "#ff8fa0";
    var blueN = G.heroes.filter(function (h) { return h.team === "blue"; }).length;
    var redN = G.heroes.filter(function (h) { return h.team === "red"; }).length;
    $("endText").textContent = (win ? "敵方主堡已被摧毀，漂亮的一局！" : "我方主堡已被摧毀，再挑戰一次吧。") +
      (G.online ? ("（線上自訂 " + blueN + "v" + redN + "）") : "（難度：" + G.diff.label + "）");
    if ($("endMatchup")) {
      var fmtSide = function (team) {
        return G.heroes.filter(function (h) { return h.team === team; }).map(function (h) {
          var a = ARCHETYPES[h.archetype];
          var hn = (typeof shortHeroName === "function" && a) ? shortHeroName(a) : h.name;
          var dn = (typeof getHeroDisplayName === "function") ? getHeroDisplayName(h, false) : hn;
          return (h.playerName || G.online || h.isBot) ? (dn + "（" + hn + "）") : hn;
        }).join(" / ");
      };
      $("endMatchup").textContent = fmtSide("blue") + "  VS  " + fmtSide("red");
    }
    $("endTime").textContent = fmtTime(G.time);
    $("endKills").textContent = G.player.kills;
    $("endDeaths").textContent = G.player.deaths;
    $("endLevel").textContent = G.player.level;
    $("btnAgain").style.display = G.online ? "none" : "";
    $("endOverlay").classList.add("show");
  }, 1200);
}
$("settingsBtn").addEventListener("click", function () {
  if (G.mode === "playing") openPause("pause");
  else if (G.mode === "paused") closePause();
});
$("btnResume").addEventListener("click", closePause);
$("btnRestart").addEventListener("click", restartGame);
$("btnToMenu").addEventListener("click", toMenu);
$("btnAgain").addEventListener("click", restartGame);
$("btnEndMenu").addEventListener("click", toMenu);
function syncSoundLabel() {
  var el = $("soundStateLabel");
  if (el) el.textContent = soundOn ? "開" : "關";
  var btn = $("btnSoundToggle");
  if (btn) btn.firstChild.textContent = (soundOn ? "🔊" : "🔇") + " 音效：";
  var hEl = $("homeSoundLabel");
  if (hEl) hEl.textContent = soundOn ? "開" : "關";
  var hBtn = $("btnHomeSound");
  if (hBtn) hBtn.firstChild.textContent = (soundOn ? "🔊" : "🔇") + " 音效：";
}
function toggleSound() {
  soundOn = !soundOn;
  syncSoundLabel();
  if (soundOn) beep(784, 0.12, "triangle", 0.06);
}
$("btnSoundToggle").addEventListener("click", toggleSound);
if ($("btnHomeSound")) $("btnHomeSound").addEventListener("click", toggleSound);
$("btnHelpToggle").addEventListener("click", function () {
  var help = $("pauseHelp");
  var open = help.style.display === "none";
  help.style.display = open ? "" : "none";
  this.setAttribute("aria-expanded", open ? "true" : "false");
  this.textContent = open ? "📖 操作說明（點按收合）" : "📖 操作說明（點按展開）";
});
$("btnTrainSettings").addEventListener("click", function () {
  if (!G.training) return;
  if (G.mode === "paused") {   // 從設定面板切到訓練面板
    $("pauseOverlay").classList.remove("show");
    G.mode = "playing";
    openTrain();
  } else if (G.mode === "playing") openTrain();
});

/* ---------- 商店（任務五十二：移除合成樹、修復關閉鈕、解除大裝重複購買與唯一被動不疊加） ---------- */
var SHOP_CATS = ["推薦", "物理", "法術", "防禦", "移速", "散件", "全部"];
var shopTab = "推薦";
var shopSel = { mode: "shop", itemId: null, slotIdx: -1 };

function parseItemDesc(desc) {
  var s = String(desc || "").trim();
  var idx = s.indexOf("被動");
  var statPart = idx >= 0 ? s.slice(0, idx).trim() : s;
  var passivePart = idx >= 0 ? s.slice(idx).trim() : "";
  var stats = statPart.split(/[，。]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  return { stats: stats, passive: passivePart };
}

function getShopItemsForTab(p, tab) {
  if (tab === "推薦") {
    var order = (p && REC_ORDER[p.archetype]) ? REC_ORDER[p.archetype] : REC_ORDER.ranged;
    var list = order.map(itemById).filter(Boolean);
    return list.length ? list : ITEMS.slice();
  }
  if (tab === "全部") return ITEMS.slice();
  return ITEMS.filter(function (it) { return it.cat === tab; });
}

function buildShopCard(p, item, selId) {
  var info = getItemPurchaseInfo(p, item);
  var ownedCount = p.items.filter(function (id) { return id === item.id; }).length;
  var isSel = selId === item.id;
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "aov-card" + (isSel ? " sel" : "") +
    (ownedCount > 0 ? " owned" : "") + (!info.canBuy ? " cant" : "");
  btn.setAttribute("data-item", item.id);

  var isPre = p && p.preOrderItemId === item.id;
  var badgeHtml = ownedCount > 0
    ? '<span class="aov-chk">✓</span>'
    : (info.canBuy ? '<span class="aov-can"></span>' : "");
  var preTagHtml = isPre ? '<span class="aov-pre-tag">預購中</span>' : "";
  var priceHtml = info.deduct > 0
    ? "<s>" + info.origPrice + "</s>🪙 " + info.cost
    : "🪙 " + info.cost;
  if (ownedCount > 0) priceHtml += " (x" + ownedCount + ")";

  btn.innerHTML =
    '<div class="aov-ico">' + item.icon + badgeHtml + '</div>' +
    preTagHtml +
    '<div class="aov-meta">' +
      '<div class="aov-nm">' + item.name + '</div>' +
      '<div class="aov-tag">' + (item.shortTag || item.cat) + '</div>' +
      '<div class="aov-pr">' + priceHtml + '</div>' +
    '</div>';
  btn.addEventListener("click", function () {
    shopSel = { mode: "shop", itemId: item.id, slotIdx: -1 };
    renderShop("");
  });
  btn.addEventListener("dblclick", function () { buyItem(item.id); });
  return btn;
}

function togglePreOrderItem(itemId) {
  var p = G && G.player;
  if (!p || !itemId) return;
  p.preOrderItemId = (p.preOrderItemId === itemId) ? null : itemId;
  lastRecSig = "";
  updateHUD();
  if ($("shopOverlay") && $("shopOverlay").classList.contains("show")) renderShop("");
}

function renderShopDetail(p, msg) {
  var head = $("shopDetailHead");
  var body = $("shopDetailBody");
  var act = $("shopActionBtn");
  var preBtn = $("shopPreOrderBtn");
  $("shopMsg").textContent = msg || "";

  var isSlot = shopSel.mode === "slot" && shopSel.slotIdx >= 0 && shopSel.slotIdx < p.items.length;
  var item = isSlot ? itemById(p.items[shopSel.slotIdx]) : itemById(shopSel.itemId);
  if (!item) {
    head.innerHTML = "";
    body.innerHTML = '<div class="aov-passive">請點選裝備查看詳情</div>';
    act.className = "aov-action-btn";
    act.textContent = "請選擇裝備";
    act.disabled = true;
    act.onclick = null;
    if (preBtn) preBtn.classList.add("hidden");
    return;
  }

  var ownedCount = p.items.filter(function (id) { return id === item.id; }).length;
  head.innerHTML =
    '<div class="aov-ico">' + item.icon + '</div>' +
    '<div><div class="aov-dtitle">' + item.name + '</div>' +
    '<div class="aov-dsub">' + item.cat + ' · ' + (item.fit || item.shortTag || "") +
    ' · 原價 🪙 ' + item.price + (ownedCount > 0 ? ' · 已持有 x' + ownedCount : '') + '</div></div>';

  var parsed = parseItemDesc(item.desc);
  var html = "";
  if (parsed.stats.length) {
    html += '<ul class="aov-stat-list">' + parsed.stats.map(function (st) {
      return "<li>" + st + "</li>";
    }).join("") + "</ul>";
  }
  if (parsed.passive) {
    html += '<div class="aov-passive"><b>' + parsed.passive.slice(0, 2) + '</b>' +
      parsed.passive.slice(2) + "</div>";
  }
  if (parsed.passive || item.applyUnique || item.bootsSpeed) {
    html += '<div class="aov-unique-note">※ 唯一被動不疊加（重複持有僅基礎屬性疊加）</div>';
  }

  if (item.tier === 2 && item.recipe) {
    var info = getItemPurchaseInfo(p, item);
    var matched = {};
    info.consumeIdx.forEach(function (idx) { matched[p.items[idx]] = (matched[p.items[idx]] || 0) + 1; });
    html += '<div class="aov-recipe-sec"><div class="aov-recipe-lbl">合成路徑（點選可切換檢視）</div><div class="aov-recipe-row">' +
      item.recipe.map(function (cid) {
        var comp = itemById(cid);
        var has = matched[cid] > 0;
        if (has) matched[cid]--;
        return '<button type="button" class="aov-rchip' + (has ? " owned" : "") + '" data-jump="' + cid + '">' +
          comp.icon + " " + comp.name + (has ? " ✓" : " 🪙" + comp.price) + "</button>";
      }).join("") + "</div></div>";
  } else if (item.tier === 1) {
    var upg = ITEMS.filter(function (it) {
      return it.tier === 2 && it.recipe && it.recipe.indexOf(item.id) >= 0;
    });
    if (upg.length) {
      html += '<div class="aov-recipe-sec"><div class="aov-recipe-lbl">可合成裝備</div><div class="aov-recipe-row">' +
        upg.slice(0, 6).map(function (u) {
          return '<button type="button" class="aov-rchip" data-jump="' + u.id + '">' +
            u.icon + " " + u.name + "</button>";
        }).join("") + "</div></div>";
    }
  }
  body.innerHTML = html;
  body.querySelectorAll(".aov-rchip[data-jump]").forEach(function (chip) {
    chip.addEventListener("click", function () {
      shopSel = { mode: "shop", itemId: chip.getAttribute("data-jump"), slotIdx: -1 };
      renderShop("");
    });
  });

  if (preBtn) {
    if (isSlot) {
      preBtn.classList.add("hidden");
      preBtn.onclick = null;
    } else {
      var isPreNow = p.preOrderItemId === item.id;
      preBtn.classList.remove("hidden");
      preBtn.classList.toggle("active", isPreNow);
      preBtn.textContent = isPreNow ? "✕ 取消預購" : "📌 預購";
      preBtn._action = function () { togglePreOrderItem(item.id); };
    }
  }
  if (isSlot) {
    var refund = sellItemPrice(item);
    act.className = "aov-action-btn sell";
    if (Date.now() < shopPendingUntil) {
      act.disabled = true;
      act.textContent = "處理中…";
      act._action = null;
    } else {
      act.disabled = false;
      act.textContent = "出售（+🪙 " + refund + "）";
      act._action = function () { sellPlayerItem(shopSel.slotIdx); };
    }
  } else {
    var pinfo = getItemPurchaseInfo(p, item);
    act.className = "aov-action-btn";
    if (Date.now() < shopPendingUntil) {
      act.disabled = true;
      act.textContent = "處理中…";
      act._action = null;
    } else if (!pinfo.canFit) {
      act.disabled = true;
      act.textContent = "裝備欄已滿 (" + MAX_ITEMS + "/" + MAX_ITEMS + ")";
      act._action = null;
    } else if (p.gold < pinfo.cost) {
      act.disabled = true;
      act.textContent = "🪙 " + pinfo.cost + " 金幣不足";
      act._action = null;
    } else {
      act.disabled = false;
      act.textContent = "🪙 " + pinfo.cost + (pinfo.deduct > 0 ? " 合成" : " 購買");
      act._action = function () { buyItem(item.id); };
    }
  }
  bindShopInstantBtn(act, function () { return lastPointerShopActAt; }, function (v) { lastPointerShopActAt = v; });
  bindShopInstantBtn(preBtn, function () { return lastPointerShopPreAt; }, function (v) { lastPointerShopPreAt = v; });
}

var shopPendingUntil = 0;
var shopPendingTimer = 0;
function setShopActionPending() {
  shopPendingUntil = Date.now() + 180;
  var act = $("shopActionBtn");
  if (act) {
    act.disabled = true;
    act.textContent = "處理中…";
  }
  clearTimeout(shopPendingTimer);
  shopPendingTimer = setTimeout(function () {
    shopPendingUntil = 0;
    if ($("shopOverlay") && $("shopOverlay").classList.contains("show")) {
      refreshShopGoldOnly();
    }
  }, 220);
}
function refreshShopGoldOnly() {
  if (!G || !G.player || !$("shopOverlay") || !$("shopOverlay").classList.contains("show")) return;
  var p = G.player;
  $("shopGoldLine").textContent = "🪙 " + Math.floor(p.gold);
  var cards = document.querySelectorAll("#shopGrid .aov-card");
  for (var i = 0; i < cards.length; i++) {
    var card = cards[i];
    var it = itemById(card.getAttribute("data-item"));
    if (!it) continue;
    var info = getItemPurchaseInfo(p, it);
    card.classList.toggle("cant", !info.canBuy);
    var ico = card.querySelector(".aov-ico");
    if (ico && !ico.querySelector(".aov-chk")) {
      var dot = ico.querySelector(".aov-can");
      if (info.canBuy && !dot) {
        var sp = document.createElement("span");
        sp.className = "aov-can";
        ico.appendChild(sp);
      } else if (!info.canBuy && dot) {
        dot.parentNode.removeChild(dot);
      }
    }
  }
  if (Date.now() < shopPendingUntil) return;
  var act = $("shopActionBtn");
  var preBtn = $("shopPreOrderBtn");
  if (!act) return;
  var isSlot = shopSel.mode === "slot" && shopSel.slotIdx >= 0 && shopSel.slotIdx < p.items.length;
  var item = isSlot ? itemById(p.items[shopSel.slotIdx]) : itemById(shopSel.itemId);
  if (!item) return;
  if (preBtn) {
    if (isSlot) {
      preBtn.classList.add("hidden");
      preBtn._action = null;
    } else {
      var isPreNow = p.preOrderItemId === item.id;
      preBtn.classList.remove("hidden");
      preBtn.classList.toggle("active", isPreNow);
      preBtn.textContent = isPreNow ? "✕ 取消預購" : "📌 預購";
      preBtn._action = function () { togglePreOrderItem(item.id); };
    }
  }
  if (isSlot) {
    act.className = "aov-action-btn sell";
    act.disabled = false;
    act.textContent = "出售（+🪙 " + sellItemPrice(item) + "）";
    act._action = function () { sellPlayerItem(shopSel.slotIdx); };
  } else {
    var pinfo = getItemPurchaseInfo(p, item);
    act.className = "aov-action-btn";
    if (!pinfo.canFit) {
      act.disabled = true;
      act.textContent = "裝備欄已滿 (" + MAX_ITEMS + "/" + MAX_ITEMS + ")";
      act._action = null;
    } else if (p.gold < pinfo.cost) {
      act.disabled = true;
      act.textContent = "🪙 " + pinfo.cost + " 金幣不足";
      act._action = null;
    } else {
      act.disabled = false;
      act.textContent = "🪙 " + pinfo.cost + (pinfo.deduct > 0 ? " 合成" : " 購買");
      act._action = function () { buyItem(item.id); };
    }
  }
  bindShopInstantBtn(act, function () { return lastPointerShopActAt; }, function (v) { lastPointerShopActAt = v; });
  bindShopInstantBtn(preBtn, function () { return lastPointerShopPreAt; }, function (v) { lastPointerShopPreAt = v; });
}

function renderShopInvBar(p) {
  var bar = $("shopInvBar");
  bar.innerHTML = "";
  for (var i = 0; i < MAX_ITEMS; i++) {
    (function (idx) {
      var id = p.items[idx];
      var it = id ? itemById(id) : null;
      var slot = document.createElement("button");
      slot.type = "button";
      var isSel = shopSel.mode === "slot" && shopSel.slotIdx === idx && !!it;
      slot.className = "aov-slot" + (it ? " filled" : "") + (isSel ? " sel" : "");
      slot.textContent = it ? it.icon : "";
      slot.title = it ? (it.name + "（點按查看／出售）") : "空裝備格";
      if (it) {
        slot.addEventListener("click", function () {
          shopSel = { mode: "slot", itemId: it.id, slotIdx: idx };
          renderShop("");
        });
      }
      bar.appendChild(slot);
    })(i);
  }
}

function renderShop(msg) {
  var p = G.player;
  $("shopGoldLine").textContent = "🪙 " + Math.floor(p.gold);
  $("shopSlots").textContent = "已裝備 " + p.items.length + "/" + MAX_ITEMS;

  var tabs = $("shopTabs");
  tabs.innerHTML = "";
  SHOP_CATS.forEach(function (cat) {
    var tb = document.createElement("button");
    tb.type = "button";
    tb.className = "shopTab" + (shopTab === cat ? " sel" : "");
    tb.textContent = cat;
    tb.setAttribute("data-cat", cat);
    tb.addEventListener("click", function () {
      shopTab = cat;
      var nextList = getShopItemsForTab(p, shopTab);
      shopSel = { mode: "shop", itemId: nextList[0] ? nextList[0].id : null, slotIdx: -1 };
      renderShop("");
    });
    tabs.appendChild(tb);
  });

  var tabItems = getShopItemsForTab(p, shopTab);
  if (shopSel.mode === "slot") {
    if (shopSel.slotIdx < 0 || shopSel.slotIdx >= p.items.length) {
      shopSel = { mode: "shop", itemId: tabItems[0] ? tabItems[0].id : null, slotIdx: -1 };
    }
  } else if (!shopSel.itemId || !itemById(shopSel.itemId)) {
    shopSel = { mode: "shop", itemId: tabItems[0] ? tabItems[0].id : null, slotIdx: -1 };
  }

  var selId = shopSel.mode === "slot" ? p.items[shopSel.slotIdx] : shopSel.itemId;
  var grid = $("shopGrid");
  grid.innerHTML = "";
  tabItems.forEach(function (it) { grid.appendChild(buildShopCard(p, it, selId)); });

  renderShopDetail(p, msg);
  renderShopInvBar(p);
}

function sellPlayerItem(slotIndex) {
  var p = G && G.player;
  if (!p) return false;
  if (isOnlineLockstep()) {
    if (Date.now() < shopPendingUntil) return false;
    if (!p.items || slotIndex < 0 || slotIndex >= p.items.length) return false;
    NET.queueEvent(["sl", slotIndex]);
    setShopActionPending();
    return true;
  }
  var res = sellItem(p, slotIndex);
  if (!res) return false;
  sfx("buy");
  lastRecSig = "";
  if (p.items.length > 0) {
    var nextSlot = Math.min(slotIndex, p.items.length - 1);
    shopSel = { mode: "slot", itemId: p.items[nextSlot], slotIdx: nextSlot };
  } else {
    var tabItems = getShopItemsForTab(p, shopTab);
    shopSel = { mode: "shop", itemId: tabItems[0] ? tabItems[0].id : null, slotIdx: -1 };
  }
  updateHUD();
  if ($("shopOverlay").classList.contains("show")) renderShop("");
  return true;
}

function buyItem(id, fromQuick) {
  var p = G.player;
  var item = itemById(id);
  if (!item) return false;
  function shopMsg(m) { if ($("shopOverlay").classList.contains("show")) renderShop(m); }
  var info = getItemPurchaseInfo(p, item);
  if (!info.canFit) {
    shopMsg("裝備欄已滿（" + MAX_ITEMS + " / " + MAX_ITEMS + "），可點下方已裝備出售騰出格位。");
    toast("裝備欄已滿");
    return false;
  }
  if (p.gold < info.cost) {
    shopMsg("金錢不足：還差 " + Math.ceil(info.cost - p.gold) + " 金錢，補刀推塔再來！");
    if (!fromQuick) toast("金錢不足");
    return false;
  }
  if (isOnlineLockstep()) {
    if (Date.now() < shopPendingUntil) return false;
    NET.queueEvent(["by", id]);
    setShopActionPending();
    return true;
  }
  purchaseItem(p, item);
  sfx("buy");
  // 任務二十五：購買/合成成功不寫中央橫幅/浮字/feed/商店成功訊息，
  // 保留金錢扣除、裝備格與商店/快速推薦刷新、購買音效（失敗訊息維持）
  if (shopSel.mode === "slot") shopSel = { mode: "shop", itemId: item.id, slotIdx: -1 };
  shopMsg("");
  lastRecSig = "";
  updateHUD();
  return true;
}
function toggleShop() {
  if (!G) return;
  var ov = $("shopOverlay");
  var isOpen = G.mode === "shop" || !!(ov && ov.classList.contains("show"));
  if (isOpen) closeShop();
  else if (G.mode === "playing") openShop();
}
function openShop() {
  if (G.mode !== "playing") return;
  if (!G.online) {
    endAim(false);
    input.atkHeld = attackPressed = false;
    resetFloatingJoy();
    G.mode = "shop";
  }
  var tabItems = getShopItemsForTab(G.player, shopTab);
  if (shopSel.mode !== "shop" || !shopSel.itemId)
    shopSel = { mode: "shop", itemId: tabItems[0] ? tabItems[0].id : null, slotIdx: -1 };
  renderShop("");
  $("shopOverlay").classList.add("show");
}
function closeShop() {
  if (G.mode !== "shop" && !$("shopOverlay").classList.contains("show")) return;
  if (G.mode === "shop") G.mode = "playing";
  $("shopOverlay").classList.remove("show");
}
$("shopBtn").addEventListener("pointerdown", function (e) {
  e.preventDefault();
  e.stopPropagation();
  lastPointerShopBtnAt = Date.now();
  toggleShop();
});
$("shopBtn").addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
$("shopBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  if (Date.now() - lastPointerShopBtnAt < 600) return;
  toggleShop();
});
$("shopOverlay").addEventListener("click", function (e) {
  e.stopPropagation();
  if (e.target === $("shopOverlay")) closeShop();
});
["shopCol", "quickRec"].forEach(function (id) {
  var el = $(id);
  if (el) el.addEventListener("pointerdown", function (e) { e.stopPropagation(); }, { passive: true });
});

function clearItems(h) {
  h.items = [];
  recalcHeroItems(h);   // 任務十九：歸零重套（空裝備）＋比例維持 HP/MP
  lastRecSig = "";   // 裝備清空後快速推薦下次更新（戰況彈窗開啟時即時渲染）
}
function setAiMode(mode) {
  trainSettings.aiMode = mode;
  var ai = G.aiHero;
  if (mode === "dummy") {
    ai.alive = true;
    var midP2 = lanePoint(LANE.midS, 0);   // 任務十四：木樁站兵線中點
    ai.x = midP2.x; ai.y = midP2.y; ai.facing = LANE.angle + Math.PI;
    ai.hp = ai.maxHp; ai.mp = ai.maxMp; ai.shield = 0;
    ai.recallActive = false; ai.recallTimer = 0; ai.recoveryUntil = 0;   // 任務二十四
    ai.ai.state = "push";
    addParticles(ai.x, ai.y, 30, "#fde68a", 200, 0.7, 5);
  } else if (mode === "off") {
    ai.alive = false; ai.hp = 0; ai.shield = 0;
    ai.recallActive = false; ai.recallTimer = 0; ai.recoveryUntil = 0;   // 任務二十四
  } else {
    if (!ai.alive) {
      var n = nexusOf("red");
      var np = lanePoint(toLaneCoord(n.x, n.y).s - 110, 0);   // 任務十四：主堡前方 110px（沿 s）
      ai.alive = true; ai.x = np.x; ai.y = np.y;
      ai.hp = ai.maxHp; ai.mp = ai.maxMp;
    }
    ai.ai.state = "push"; ai.ai.think = 0;
  }
}
function renderTrainPanel() {
  if (!G || !G.training) return;
  var t = trainSettings, p = G.player;
  var ai = G.aiHero;
  $("trainStateLine").textContent =
    "我方：" + p.name + " Lv." + p.level + " · 技能點 " + (p.skillPoints || 0) +
    " · 🪙 " + Math.floor(p.gold) +
    " · 裝備 " + p.items.length + "/" + MAX_ITEMS +
    "｜對手：" + ai.name + " Lv." + ai.level +
    " · 🪙 " + Math.floor(ai.gold) +
    " · 裝備 " + ai.items.length + "/" + MAX_ITEMS +
    " · 冷卻 " + Math.round(t.cdMul * 100) + "%" +
    (t.invincible ? " · 🛡️無敵開" : "") +
    (t.infMana ? " · ♾️無限魔力開" : "") +
    " · AI：" + ({ normal: "正常", dummy: "木樁", off: "關閉" })[t.aiMode];
  var states = {
    cd0: ["sel", t.cdMul === 0], cd50: ["sel", t.cdMul === 0.5], cd100: ["sel", t.cdMul === 1],
    invincible: ["on", t.invincible], infMana: ["on", t.infMana],
    aiNormal: ["sel", t.aiMode === "normal"], aiDummy: ["sel", t.aiMode === "dummy"],
    aiOff: ["sel", t.aiMode === "off"],
    minions: ["on", t.minions], towerDmg: ["on", t.towerDmg],
    buildingInv: ["on", t.buildingInvincible], showDmg: ["on", t.showDmg]
  };
  document.querySelectorAll("[data-train]").forEach(function (btn) {
    var st = states[btn.getAttribute("data-train")];
    btn.classList.remove("on", "sel");
    if (st && st[1]) btn.classList.add(st[0]);
  });
  updateHUD();
}
function trainAction(act) {
  if (!G || !G.training) return;
  var t = trainSettings, p = G.player, ai = G.aiHero;
  if (act === "cd0") { t.cdMul = 0; p.cds = { q: 0, w: 0, e: 0, r: 0 }; p.utilCds = { heal: 0, flicker: 0 }; resetCdVisualCache(); }
  else if (act === "cd50") t.cdMul = 0.5;
  else if (act === "cd100") t.cdMul = 1;
  else if (act === "resetCd") { p.cds = { q: 0, w: 0, e: 0, r: 0 }; p.utilCds = { heal: 0, flicker: 0 }; resetCdVisualCache(); }
  else if (act === "invincible") t.invincible = !t.invincible;
  else if (act === "infMana") { t.infMana = !t.infMana; if (t.infMana) p.mp = p.maxMp; }
  else if (act === "refill") { p.hp = p.maxHp; p.mp = p.maxMp; }
  else if (act === "reviveNow") { if (!p.alive) p.respawn = 0.01; }
  else if (act === "gold2000") p.gold += 2000;
  else if (act === "gold12000") p.gold += 14000;
  else if (act === "clearItems") clearItems(p);
  else if (act === "resetGold") p.gold = 500;
  else if (act === "levelUp") setLevel(p, p.level + 1);
  else if (act === "levelMax") setLevel(p, MAX_LEVEL);
  else if (act === "skillFull") {
    p.skillRanks = { q: 5, w: 5, e: 5, r: 3 }; p.skillPoints = 0;
    updateSkillRankUI();
  }
  else if (act === "level1") setLevel(p, 1);
  // 任務二十對手控制：升級同步 aiSpendSkillPoints（setLevel 內）、
  // +14000 立即迴圈（任務三十七新裝滿裝價最高約 12950） aiBuy(force) 買齊合成 6 大裝、清空對手裝備
  else if (act === "aiLevelUp") setLevel(ai, ai.level + 1);
  else if (act === "aiLevelMax") setLevel(ai, MAX_LEVEL);
  else if (act === "aiGold2000") ai.gold += 2000;
  else if (act === "aiGold12000") {
    ai.gold += 14000;
    for (var bi = 0; bi < 12; bi++) {
      var before = ai.items.join(",") + "|" + Math.floor(ai.gold);
      aiBuy(ai, true);
      if (ai.items.join(",") + "|" + Math.floor(ai.gold) === before) break;
    }
  }
  else if (act === "aiClearItems") clearItems(ai);
  else if (act === "aiNormal") setAiMode("normal");
  else if (act === "aiDummy") setAiMode("dummy");
  else if (act === "aiOff") setAiMode("off");
  else if (act === "aiRefill") { if (ai.alive) { ai.hp = ai.maxHp; ai.mp = ai.maxMp; } }
  else if (act === "dummyHp") {
    ai.trainHpBonus += 2000; refreshHero(ai, false); ai.hp = ai.maxHp;
  }
  else if (act === "dummyHpReset") {
    ai.trainHpBonus = 0; refreshHero(ai, false); ai.hp = Math.min(ai.hp, ai.maxHp);
  }
  else if (act === "respawnBuff") {
    (G.monsters || []).forEach(function (mon) {
      if (!mon) return;
      if (mon.isEpic && typeof spawnEpicMonsterNow === "function") {
        spawnEpicMonsterNow(mon, true);
        return;
      }
      var spec = JUNGLE_CAMP_TYPES[mon.campType] || JUNGLE_CAMP_TYPES.blue;
      mon.alive = true; mon.spawnedOnce = true;
      mon.x = mon.homeX; mon.y = mon.homeY; mon.aggro = null;
      mon.maxHp = Math.round(spec.hp + mon.respawns * spec.hpPerRespawn + G.time / 60 * spec.hpPerMin);
      mon.hp = mon.maxHp; mon.respawnAt = 0;
      addParticles(mon.x, mon.y, mon.campType === "small" ? 18 : 34,
        mon.campType === "red" ? "#ef4444" : (mon.campType === "small" ? "#4ade80" : "#60a5fa"), 220, 0.75, 5);
    });
  }
  else if (act === "minions") {
    t.minions = !t.minions;
    if (!t.minions) G.minions.forEach(function (m) { m.alive = false; });
    else G.waveTimer = Math.min(G.waveTimer, 1);
  }
  else if (act === "towerDmg") t.towerDmg = !t.towerDmg;
  else if (act === "buildingInv") t.buildingInvincible = !t.buildingInvincible;
  else if (act === "showDmg") t.showDmg = !t.showDmg;
  beep(880, 0.08, "triangle", 0.04);
  renderTrainPanel();
}
function openTrain() {
  if (!G || !G.training || G.mode !== "playing") return;
  endAim(false);
  input.atkHeld = attackPressed = false;
  resetFloatingJoy();
  G.mode = "train";
  renderTrainPanel();
  $("trainOverlay").classList.add("show");
}
function closeTrain() {
  if (!G || G.mode !== "train") return;
  G.mode = "playing";
  $("trainOverlay").classList.remove("show");
  updateHUD();
}
document.querySelectorAll("[data-train]").forEach(function (btn) {
  btn.addEventListener("click", function () { trainAction(btn.getAttribute("data-train")); });
});
$("btnCloseTrain").addEventListener("click", closeTrain);
$("btnTrainReset").addEventListener("click", function () { restartGame(); });
$("btnTrainMenu").addEventListener("click", toMenu);
/* 任務十七：四彈窗右上固定 ✕ 統一綁定（head 固定列，捲動不消失；
   stopPropagation 防誤觸底層搖桿/技能，data-close 分派對應關閉函式） */
document.querySelectorAll("[data-close]").forEach(function (btn) {
  btn.addEventListener("pointerdown", function (e) {
    e.stopPropagation();
    if (btn.getAttribute("data-close") === "shop") {
      e.preventDefault();
      lastPointerCloseShopAt = Date.now();
      closeShop();
    }
  });
  btn.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    var t = btn.getAttribute("data-close");
    if (t === "shop") {
      if (Date.now() - lastPointerCloseShopAt < 600) return;
      closeShop();
    }
    else if (t === "pause") closePause();
    else if (t === "train") closeTrain();
    else if (t === "info") closeMatchInfo();
    else if (t === "homeHelp" && $("homeHelpOverlay")) $("homeHelpOverlay").classList.remove("show");
  });
});

/* ---------- 主更新 ---------- */
function readLocalMoveVector() {
  var vx = input.joyX, vy = input.joyY;
  if (input.keys["KeyA"] || input.keys["ArrowLeft"]) vx -= 1;
  if (input.keys["KeyD"] || input.keys["ArrowRight"]) vx += 1;
  if (input.keys["KeyW"] || input.keys["ArrowUp"]) vy -= 1;
  if (input.keys["KeyS"] || input.keys["ArrowDown"]) vy += 1;
  var len = Math.sqrt(vx * vx + vy * vy);
  var moving = len > 0.22;
  if (moving && len > 1) { vx /= len; vy /= len; len = 1; }
  return { vx: vx, vy: vy, len: len, moving: moving, angle: moving ? Math.atan2(vy, vx) : 0 };
}
function updatePlayer(dt) {
  var p = G.player;
  if (!p.alive || isStunned(p) || isSleeping(p)) {
    if (typeof clearAtkChase === "function") clearAtkChase(p);
    input.moving = false; p.moving = false; return;
  }
  var mv = readLocalMoveVector();
  if (kongLocked(p) || p.peachChannelR || p.samusBeam || p.meleeRWindup || p.yoneRWindup || p.brickEWindup || p.brickRChannel || p.brickHookActive || (p.castLockTimer || 0) > 0 || G.time < (p.attackLockUntil || 0) || G.time < (p.nirvanaUntil || 0)) {
    if (mv.moving && typeof clearAtkChase === "function") clearAtkChase(p);
    input.moving = false; p.moving = false; return;
  }
  var atkActive = !!(input.atkHeld || input.atkTapPending);
  var atkAng = input.mouseActive ? playerAim().angle : null;
  var atkMode = atkModeName(input.atkMode);
  input.atkTapPending = false;
  input.moving = mv.moving;
  if (input.moving && p.recallActive) interruptRecall(p);   // 任務二十四：主動移動中斷回城
  if (input.moving) {
    if (typeof clearAtkChase === "function") clearAtkChase(p);
    input.moveAngle = mv.angle;
    var speed = heroStats(p).speed * (G.time < p.slowUntil ? 1 - p.slowFactor : 1);
    p.x += mv.vx * speed * dt;
    p.y += mv.vy * speed * dt;
    p.walkPhase += dt * (speed / 22);
    p.moving = true;
    if (!input.mouseActive) p.facing = input.moveAngle;
    if (atkActive) triggerHeroAttackIntent(p, atkAng, atkMode, true);
  } else {
    p.moving = false;
    if (input.mouseActive) p.facing = playerAim().angle;
    if (atkActive) triggerHeroAttackIntent(p, atkAng, atkMode, false);
    if (p.atkChaseTarget && G.time >= (p.attackLockUntil || 0)) {
      stepHeroAtkChase(p, dt, !!input.atkHeld);
    }
  }
}
function stepHeroByTurn(h, frame, dt) {
  if (!h || !frame) return;
  var evs = frame.ev;
  if (Array.isArray(evs) && evs.length) {
    for (var ei = 0; ei < evs.length; ei++) {
      var ev = evs[ei];
      if (!Array.isArray(ev) || !ev.length) continue;
      var op = ev[0];
      if (op === "lv") {
        levelUpSkill(h, ev[1]);
      } else if (op === "by") {
        var it = itemById(ev[1]);
        if (it && purchaseItem(h, it) && h.isPlayer) {
          sfx("buy");
          shopPendingUntil = 0;
          clearTimeout(shopPendingTimer);
          lastRecSig = "";
          if (shopSel.mode === "slot") shopSel = { mode: "shop", itemId: it.id, slotIdx: -1 };
          if ($("shopOverlay") && $("shopOverlay").classList.contains("show")) renderShop("");
          updateHUD();
        }
      } else if (op === "sl") {
        var slotIdx = ev[1] | 0;
        if (sellItem(h, slotIdx) && h.isPlayer) {
          sfx("buy");
          shopPendingUntil = 0;
          clearTimeout(shopPendingTimer);
          lastRecSig = "";
          if (h.items.length > 0) {
            var ns = Math.min(slotIdx, h.items.length - 1);
            shopSel = { mode: "slot", itemId: h.items[ns], slotIdx: ns };
          } else {
            var tItems = getShopItemsForTab(h, shopTab);
            shopSel = { mode: "shop", itemId: tItems[0] ? tItems[0].id : null, slotIdx: -1 };
          }
          if ($("shopOverlay") && $("shopOverlay").classList.contains("show")) renderShop("");
          updateHUD();
        }
      } else if (op === "ut") {
        if (ev[1] === "recall") castRecall(h);
        else if (ev[1] === "heal") castRecovery(h);
        else if (ev[1] === "flicker") castFlicker(h, typeof ev[2] === "number" ? ev[2] : h.facing);
      } else if (op === "cs") {
        if (h.archetype === "kong") kongStartCharge(h);
        else if (h.archetype === "samus") samusStartCharge(h, typeof ev[2] === "number" ? ev[2] : h.facing);
      } else if (op === "ca") {
        if (typeof ev[2] === "number" && isFinite(ev[2])) {
          if (ev[1] === "q" && h.samusChargingQ) h.samusChargeAngle = ev[2];
          else if (ev[1] === "r" && h.samusBeam) h.samusBeam.targetAngle = ev[2];
        }
      } else if (op === "cr") {
        if (h.archetype === "kong") kongReleaseCharge(h);
        else if (h.archetype === "samus") samusReleaseCharge(h, typeof ev[2] === "number" ? ev[2] : null);
      } else if (op === "sk") {
        var k = ev[1];
        if (k === "q" || k === "w" || k === "e" || k === "r") {
          var ang = (typeof ev[2] === "number" && isFinite(ev[2])) ? ev[2] : h.facing;
          var ax = (typeof ev[3] === "number" && isFinite(ev[3])) ? ev[3] : h.x + Math.cos(ang) * 240;
          var ay = (typeof ev[4] === "number" && isFinite(ev[4])) ? ev[4] : h.y + Math.sin(ang) * 240;
          castSkill(h, k, { angle: ang, x: ax, y: ay });
        }
      }
    }
  }
  var vx = Number(frame.mx) || 0, vy = Number(frame.my) || 0;
  var len = Math.sqrt(vx * vx + vy * vy);
  var moving = len > 0.22;
  if (!h.alive || isStunned(h) || isSleeping(h)) {
    if (typeof clearAtkChase === "function") clearAtkChase(h);
    h.moving = false;
    return;
  }
  if (kongLocked(h) || h.peachChannelR || h.samusBeam || h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0 || G.time < (h.attackLockUntil || 0) || G.time < (h.nirvanaUntil || 0)) {
    if (moving && typeof clearAtkChase === "function") clearAtkChase(h);
    h.moving = false;
    return;
  }
  var atkAng = (typeof frame.aa === "number" && isFinite(frame.aa)) ? frame.aa : null;
  var atkMode = atkModeName(frame.am || 0);
  if (moving && h.recallActive) interruptRecall(h);
  if (moving) {
    if (typeof clearAtkChase === "function") clearAtkChase(h);
    if (len > 1) { vx /= len; vy /= len; }
    var speed = heroStats(h).speed * (G.time < h.slowUntil ? 1 - h.slowFactor : 1);
    h.x += vx * speed * dt;
    h.y += vy * speed * dt;
    h.walkPhase += dt * (speed / 22);
    h.moving = true;
    h.facing = (typeof frame.f === "number" && isFinite(frame.f)) ? frame.f : Math.atan2(vy, vx);
    if (frame.ak) triggerHeroAttackIntent(h, atkAng, atkMode, true);
  } else {
    h.moving = false;
    if (typeof frame.f === "number" && isFinite(frame.f)) h.facing = frame.f;
    if (frame.ak) triggerHeroAttackIntent(h, atkAng, atkMode, false);
    if (h.atkChaseTarget && G.time >= (h.attackLockUntil || 0)) {
      stepHeroAtkChase(h, dt, !!frame.ak);
    }
  }
}
function capturePrevPositions() {
  if (!G) return;
  function markList(list) {
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      var u = list[i];
      if (u) { u._prevX = u.x; u._prevY = u.y; }
    }
  }
  markList(G.heroes);
  markList(G.minions);
  markList(G.monsters);
  markList(G.projectiles);
}
function computeLockstepChecksum(gameState) {
  if (!gameState) return { cs: 0, diag: null };
  var h = 2166136261 >>> 0;
  function mix(v) {
    h ^= (v | 0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  mix(gameState.tick || 0);
  mix(gameState.rngState || 0);
  mix(gameState.kills ? gameState.kills.blue : 0);
  mix(gameState.kills ? gameState.kills.red : 0);
  mix(gameState.minions ? gameState.minions.length : 0);
  mix(gameState.epic ? gameState.epic.pitIndex : 0);
  mix(gameState.epic ? gameState.epic.kills : 0);
  mix(gameState.heroes ? gameState.heroes.length : 0);
  var diagH = [];
  for (var i = 0; i < (gameState.heroes || []).length; i++) {
    var u = gameState.heroes[i];
    var hx = Math.round(u.x), hy = Math.round(u.y), hhp = Math.round(u.hp);
    var hmp = Math.round(u.mp), hg = Math.floor(u.gold || 0);
    mix(hx); mix(hy); mix(hhp); mix(hmp); mix(hg);
    mix(u.level || 1); mix(u.items ? u.items.length : 0); mix(u.alive ? 1 : 0);
    diagH.push({ tm: u.team, x: hx, y: hy, hp: hhp, g: hg, lv: u.level, it: u.items.length });
  }
  return { cs: h >>> 0, diag: { t: gameState.tick, rng: gameState.rngState >>> 0, mn: gameState.minions.length, h: diagH } };
}
function updateLockstepTick(turnPair, stepDt) {
  G.tick = (G.tick || 0) + 1;
  G.time = G.tick * stepDt;
  if (!G.minionRampAnnounced && G.time >= MINION_RAMP_START) {
    G.minionRampAnnounced = true;
    feed("⚔️ 兵線強化：小兵血量、攻擊與拆塔傷害開始隨時間成長");
  }
  if (!G.finaleAnnounced && G.time > FINALE_TIME) {
    G.finaleAnnounced = true;
    announce("🔥 決戰時刻", "小兵出兵加快、拆塔傷害大幅提升，守好主堡！");
    feed("決戰時刻：出兵與小兵拆塔加速");
  }
  G.waveTimer -= stepDt;
  if (G.waveTimer <= 0) {
    spawnWave();
    G.waveTimer = G.time > FINALE_TIME ? 15 : 21;
  }
  for (var hi = 0; hi < G.heroes.length; hi++) {
    var hh = G.heroes[hi];
    if (hh.isBot) {
      updateAI(hh, stepDt);
    } else {
      var hFrame = (hh.slotId && turnPair[hh.slotId]) ? turnPair[hh.slotId] : turnPair[hh.team];
      if (hFrame) stepHeroByTurn(hh, hFrame, stepDt);
    }
  }
  G.heroes.forEach(function (h) { updateHeroCommon(h, stepDt); });
  G.minions.forEach(function (m) { updateMinion(m, stepDt); });
  (G.monsters || []).forEach(function (mon) { updateMonster(mon, stepDt); });
  G.structures.forEach(function (s) { updateTower(s, stepDt); s.flash = Math.max(0, (s.flash || 0) - stepDt); });
  updateFountains(stepDt);
  separateUnits();
  updateProjectiles(stepDt);
  updateAoes(stepDt);
  updatePickups(stepDt);
  if (G.minions.length > 90) G.minions = G.minions.filter(function (m) { return m.alive; });
}
function emitLocalLockstepTurn(targetTick) {
  if (typeof NET === "undefined" || !NET.isOnline() || !G) return;
  var p = G.player;
  var canAct = !!(p && p.alive && !isStunned(p) && !isSleeping(p) &&
    !kongLocked(p) && !p.peachChannelR && !p.samusBeam && !p.meleeRWindup && !p.yoneRWindup && !p.brickEWindup && !p.brickRChannel && !p.brickHookActive && (p.castLockTimer || 0) <= 0 && G.time >= (p.nirvanaUntil || 0));
  var mx = 0, my = 0, facing = null;
  if (canAct) {
    var mv = readLocalMoveVector();
    input.moving = mv.moving;
    if (mv.moving) {
      input.moveAngle = mv.angle;
      mx = mv.vx; my = mv.vy;
    }
    facing = input.mouseActive ? playerAim().angle : (mv.moving ? mv.angle : null);
  } else {
    input.moving = false;
  }
  var atkActive = !!(input.atkHeld || input.atkTapPending);
  var atkAng = (atkActive && input.mouseActive) ? playerAim().angle : null;
  var atkM = atkActive ? (input.atkMode || 0) : 0;
  input.atkTapPending = false;
  NET.commitLocalTurn(targetTick, mx, my, facing, atkActive, atkAng, atkM);
}
var lockstepAccum = 0;
function stepOnlineLockstep(renderDt) {
  if (typeof NET === "undefined" || !NET.isOnline() || !G) return;
  var hz = NET.lockstepHz || (typeof LOCKSTEP_HZ !== "undefined" ? LOCKSTEP_HZ : 30);
  var stepDt = 1 / hz;
  var delay = typeof NET.inputDelay === "number" ? NET.inputDelay : 3;
  // 任務五十九：嚴格依實際經過時間累積，避免正常 INPUT_DELAY 緩衝被誤判成落後而加速到 1.5 倍速
  lockstepAccum = Math.min(stepDt * 3, lockstepAccum + renderDt);
  if (NET.bufferedReadyCount(G.tick) >= delay + 2) {
    lockstepAccum = Math.min(stepDt * 3, lockstepAccum + renderDt * 0.25);
  }
  while (NET.sentUpTo < (G.tick || 0) + delay) {
    emitLocalLockstepTurn(NET.sentUpTo + 1);
  }
  var steps = 0;
  var waitedThisFrame = false;
  var csInterval = typeof LOCKSTEP_CHECKSUM_INTERVAL === "number" ? LOCKSTEP_CHECKSUM_INTERVAL : 60;
  while (lockstepAccum >= stepDt && steps < 3) {
    var curTick = G.tick || 0;
    if (!NET.hasTurnReady(curTick)) {
      if (!NET.waitingSince) NET.waitingSince = Date.now();
      waitedThisFrame = true;
      lockstepAccum = Math.min(lockstepAccum, stepDt);
      break;
    }
    NET.waitingSince = 0;
    capturePrevPositions();
    var pair = NET.consumeTurn(curTick);
    updateLockstepTick(pair, stepDt);
    if (G.tick % csInterval === 0) {
      var csObj = computeLockstepChecksum(G);
      NET.recordLocalChecksum(G.tick, csObj.cs, csObj.diag);
    }
    lockstepAccum -= stepDt;
    steps++;
    while (NET.sentUpTo < G.tick + delay) {
      emitLocalLockstepTurn(NET.sentUpTo + 1);
    }
  }
  if (typeof NET.recordLockstepFrame === "function") {
    NET.recordLockstepFrame(renderDt, steps, waitedThisFrame, Date.now());
  }
  G.renderAlpha = clamp(lockstepAccum / stepDt, 0, 1);
  updateFx(renderDt);
}
function update(dt) {
  G.time += dt;
  if (!G.minionRampAnnounced && G.time >= MINION_RAMP_START) {
    G.minionRampAnnounced = true;
    feed("⚔️ 兵線強化：小兵血量、攻擊與拆塔傷害開始隨時間成長");
  }
  if (!G.finaleAnnounced && G.time > FINALE_TIME) {
    G.finaleAnnounced = true;
    announce("🔥 決戰時刻", "小兵出兵加快、拆塔傷害大幅提升，守好主堡！");
    feed("決戰時刻：出兵與小兵拆塔加速");
  }
  G.waveTimer -= dt;
  if (G.waveTimer <= 0) {
    if (!G.training || G.train.minions) spawnWave();
    G.waveTimer = G.time > FINALE_TIME ? 15 : 21;
  }
  // 訓練場建築重生
  if (G.training) G.structures.forEach(function (st) {
    if (!st.alive && st.respawnAt && G.time >= st.respawnAt) {
      st.alive = true; st.hp = st.maxHp; st.respawnAt = 0;
      st.stackTarget = null; st.stackCount = 0; st.currentTarget = null; st.aggroHero = null;
      addParticles(st.x, st.y - 20, 44, TEAM[st.team].main, 260, 0.9, 6);
      feed("🎯 " + TEAM[st.team].name + "方" + st.name + "已重生");
    }
  });
  if (!G.online && aiWatch && G.player) updateAI(G.player, dt);
  else updatePlayer(dt);
  G.heroes.forEach(function (h) { updateHeroCommon(h, dt); });
  if (!G.online) updateAI(G.aiHero, dt);
  G.minions.forEach(function (m) { updateMinion(m, dt); });
  (G.monsters || []).forEach(function (mon) { updateMonster(mon, dt); });
  G.structures.forEach(function (s) { updateTower(s, dt); s.flash = Math.max(0, (s.flash || 0) - dt); });
  updateFountains(dt);   // 任務十二：泉水雷射（獨立於主堡存活）
  separateUnits();
  updateProjectiles(dt);
  updateAoes(dt);
  updatePickups(dt);   // 任務二十六：碧姬大桃子到期/拾取
  updateFx(dt);
  if (G.minions.length > 90) G.minions = G.minions.filter(function (m) { return m.alive; });
}
function updateFx(dt) {
  for (var i = G.particles.length - 1; i >= 0; i--) {
    var pt = G.particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.vx *= 0.92; pt.vy = pt.vy * 0.92 + 60 * dt;
    if (pt.life <= 0) G.particles.splice(i, 1);
  }
  for (var j = G.texts.length - 1; j >= 0; j--) {
    G.texts[j].life -= dt; G.texts[j].y -= 46 * dt;
    if (G.texts[j].life <= 0) G.texts.splice(j, 1);
  }
  if (G.fountainBeams) {
    for (var bi = G.fountainBeams.length - 1; bi >= 0; bi--) {
      G.fountainBeams[bi].t += dt;
      if (G.fountainBeams[bi].t >= G.fountainBeams[bi].dur) G.fountainBeams.splice(bi, 1);
    }
  }
  G.cam.shake = Math.max(0, G.cam.shake - dt * 26);
}

/* ---------- 主迴圈 / 初始化 ---------- */
var lastViewportW = 0, lastViewportH = 0, lastRotated = null;
function resize() {
  var w = window.innerWidth, h = window.innerHeight;
  var vv = window.visualViewport;
  var vvW = vv ? Math.ceil(vv.width) : 0;
  var vvH = vv ? Math.ceil(vv.height) : 0;
  var rotated = h >= w;
  var flipped = lastRotated !== null && rotated !== lastRotated;
  var stageEl = document.getElementById("stage");
  var root = document.documentElement;
  if (!rotated) {
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    // 先清掉舊 --app-h 再量測，避免視窗縮小時卡在舊高度
    root.style.removeProperty("--app-h");
    var sr = stageEl ? stageEl.getBoundingClientRect() : null;
    var srW = (sr && sr.width > 0) ? Math.ceil(sr.width) : 0;
    var srH = (sr && sr.height > 0) ? Math.ceil(sr.height) : 0;
    VW = Math.max(w, vvW, srW);
    VH = Math.max(h, vvH, srH);
    root.style.setProperty("--app-h", VH + "px");
  } else {
    root.style.removeProperty("--app-h");
    var sw = stageEl ? stageEl.clientWidth : 0, sh = stageEl ? stageEl.clientHeight : 0;
    // 邏輯舞台永遠橫向：直向 viewport 旋轉舞台（VW=高、VH=寬）
    VW = (sw > 0 && sh > 0 && sw >= sh) ? sw : h;
    VH = (sw > 0 && sh > 0 && sw >= sh) ? sh : w;
  }
  applyLayoutMode(VW, VH);   // 任務三十八：手機/平板/桌面 class 由邏輯尺寸驅動
  LOW_FX = Math.max(VW, VH) <= 900 && Math.min(VW, VH) <= 560;
  DPR = LOW_FX ? Math.min(1.25, window.devicePixelRatio || 1)
               : Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.ceil(VW * DPR); cv.height = Math.ceil(VH * DPR);
  root.classList.toggle("stage-rotated", rotated);
  root.setAttribute("data-stage-orientation",
    rotated ? "portrait-viewport" : "landscape-viewport");
  if (flipped || w !== lastViewportW || h !== lastViewportH) {
    if (joyTouchId !== null) resetFloatingJoy();   // 方向/尺寸變化時避免搖桿原點失效
    if (flipped) input.mouseActive = false;   // 舊舞台座標滑鼠瞄準失效，避免旋轉後誤瞄
    if (aiming && aiming.btn) {
      var ar = aiming.btn.getBoundingClientRect();
      var ac = toStagePoint(ar.left + ar.width / 2, ar.top + ar.height / 2);
      if (typeof aiming.startX === "number") aiming.startX += ac.x - aiming.cx;
      if (typeof aiming.startY === "number") aiming.startY += ac.y - aiming.cy;
      aiming.cx = ac.x; aiming.cy = ac.y;   // 瞄準原點同步新版面，不取消蓄力/蓄能
    }
  }
  joyRectCache = joyEl.getBoundingClientRect();
  lastViewportW = w; lastViewportH = h; lastRotated = rotated;
}
var resizeRaf = 0;
function scheduleResize() {
  // iOS / iPadOS 鎖定橫向冷啟動或旋轉時，innerHeight / visualViewport 可能分段穩定：
  // rAF 立即同步一次，再於 100/300/600ms 校正，避免底部黑邊。
  if (!resizeRaf) resizeRaf = requestAnimationFrame(function () {
    resizeRaf = 0; resize();
  });
  setTimeout(resize, 100);
  setTimeout(resize, 300);
  setTimeout(resize, 600);
}
window.addEventListener("resize", scheduleResize);
window.addEventListener("orientationchange", scheduleResize);
window.addEventListener("pageshow", scheduleResize);
window.addEventListener("load", scheduleResize);
document.addEventListener("DOMContentLoaded", scheduleResize);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", scheduleResize);
  window.visualViewport.addEventListener("scroll", scheduleResize);
}
resize();
requestAnimationFrame(resize);
setTimeout(resize, 100);
setTimeout(resize, 300);
setTimeout(resize, 600);
setTimeout(resize, 1000);

var lastTs = performance.now();
var frameCount = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  frameCount++;
  var rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
  var dt = Math.min(0.033, rawDt);
  lastTs = ts;
  if (!G) return;

  if (aiming && aiming.source === "key" && !aiming.samusBeamAim) aiming.aim = defaultAim(aiming.key, "key");
  // 任務二十八鍵盤瞄準：蓄能角/雷射目標角跟隨滑鼠（轉速上限在戰鬥層）
  if (aiming && aiming.source === "key" && aiming.samusCharge) {
    if (isOnlineLockstep()) NET.queueEvent(["ca", "q", aiming.aim.angle]);
    else if (G.player.samusChargingQ) G.player.samusChargeAngle = aiming.aim.angle;
  }
  if (aiming && aiming.source === "key" && aiming.samusBeamAim) {
    if (isOnlineLockstep()) NET.queueEvent(["ca", "r", playerAim().angle]);
    else if (G.player.samusBeam) G.player.samusBeam.targetAngle = playerAim().angle;
  }
  var onlineActive = !!(G.online && typeof NET !== "undefined" && NET.isOnline() && G.mode !== "menu" && G.mode !== "ended" && G.mode !== "vs");
  if (G.mode === "playing" || onlineActive) {
    if (onlineActive) stepOnlineLockstep(rawDt);
    else {
      var simMult = (simSpeed === 4 ? 4 : (simSpeed === 2 ? 2 : 1));
      for (var si = 0; si < simMult; si++) {
        if (G.mode !== "playing") break;
        update(dt);
      }
    }
  }
  else if (G.mode === "ended" || G.mode === "menu") updateFx(dt);
  updateCamera(dt);
  render(ts);
  if (G.mode === "menu" && menuView === "select" && hsState.previewId && hsState.previewId !== "random" &&
      typeof drawHeroPreviewCanvas === "function" && $("hsPreviewCanvas")) {
    var pvTeam = (hsState.mode === "online" && typeof NET !== "undefined")
      ? (NET.localTeam || "blue") : (hsState.step === 2 ? "red" : "blue");
    drawHeroPreviewCanvas($("hsPreviewCanvas"), hsState.previewId, pvTeam, ts);
  }
  if (frameCount % 3 === 0) drawMinimap();
  if (frameCount % 4 === 0) updateHUD();
}
function startPickCountdown() {
  stopPickCountdown();
  function tickTimer() {
    if (typeof NET === "undefined" || NET.status !== "picking") {
      stopPickCountdown();
      return;
    }
    var rem = Math.max(0, Math.ceil((NET.pickDeadline - Date.now()) / 1000));
    var el = $("hsTimer");
    if (el) {
      el.textContent = "⏱️ " + rem + "s";
      el.classList.toggle("urgent", rem <= 10);
    }
    if (rem <= 0) {
      stopPickCountdown();
      if (NET.isHost()) NET.triggerPickTimeout();
    }
  }
  tickTimer();
  pickCountdownTimer = setInterval(tickTimer, 200);
}
if (typeof initOnlineLobby === "function") initOnlineLobby();
initKillBanner();
setupWorld("normal", "ranged", selectedAiHeroId);
G.mode = "menu";
showMenuView("home");
updateSkillButtons(selectedHero);
syncSoundLabel();
updateHUD();
requestAnimationFrame(loop);

/* 供自動化檢查使用的小型除錯介面 */
window.MOBA_DEBUG = {
  get G() { return G; },
  get aiming() { return aiming; },
  start: startGame, restart: restartGame, cast: playerCast,
  castSkill: castSkill, heroStats: heroStats, basicDamageOf: basicDamageOf,
  update: update, updateHeroCommon: updateHeroCommon, updateAI: updateAI,
  towerStackMul: towerStackMul, updateMonster: updateMonster, updateTower: updateTower,
  buy: buyItem, buyQuick: buyQuick, openShop: openShop, closeShop: closeShop,
  sellItemRatio: ITEM_SELL_RATIO, sellItem: sellItem, sellPlayerItem: sellPlayerItem,
  damage: damage, spawnWave: spawnWave, basicAttack: basicAttack,
  kongCharge: kongStartCharge, kongRelease: kongReleaseCharge,
  kongChargeMul: kongChargeMul, renderQuickRec: renderQuickRec,
  updateFountains: updateFountains, fountainPos: FOUNTAIN_POS,
  fountainR: FOUNTAIN_R, fountainAtkR: FOUNTAIN_ATK_R, fountainBanR: FOUNTAIN_BAN_R,
  nexusRange: NEXUS_RANGE, towerRange: TOWER_RANGE, structureRange: structureRange,
  pickAttackTarget: pickAttackTarget,   // 任務二十一新增（只增不刪）：建築射程判定驗證
  // 任務十四新增（只增不刪）：LANE 座標系工具，供斜角數學自動化驗證
  LANE: LANE, initLane: initLane, lanePoint: lanePoint, toLaneCoord: toLaneCoord,
  teamPushSign: teamPushSign, teamOwnSign: teamOwnSign, clampSafeS: clampSafeS,
  startAim: startAim, updateAimDrag: updateAimDrag, endAim: endAim,
  // 任務十六新增（只增不刪）：設定面板/比分展開/相機驗證
  openSettings: openPause, closeSettings: closePause, updateCamera: updateCamera,
  toggleMatchInfo: toggleMatchInfo, closeMatchInfo: closeMatchInfo,
  get matchInfoOpen() { return matchInfoOpen; },
  // 任務十七新增（只增不刪）：戰況彈窗/猩猩最長按住驗證
  openMatchInfo: openMatchInfo, renderMatchInfoModal: renderMatchInfoModal,
  kongMaxHold: KONG_MAX_HOLD,
  // 任務十八新增（只增不刪）：敵紅我綠血條配色/訓練常駐按鈕驗證
  hpBarColor: hpBarColor, updateTrainQuickBtn: updateTrainQuickBtn,
  get aiWatch() { return aiWatch; }, get simSpeed() { return simSpeed; },
  setAiWatch: setAiWatch, setSimSpeed: setSimSpeed,
  // 任務十九新增（只增不刪）：散件折抵/合成/屬性重算/AI 購買驗證
  getItemPurchaseInfo: getItemPurchaseInfo, recalcHeroItems: recalcHeroItems,
  purchaseItem: purchaseItem, aiBuy: aiBuy,
  updateProjectiles: updateProjectiles, updateAoes: updateAoes,
  recommended: function () { return recommendedItems(G.player); },
  recommendedFor: recommendedItems,
  trainSettings: trainSettings, trainAction: trainAction,
  isRotated: isRotated, toStagePoint: toStagePoint,
  // 任務三十七新增（只增不刪）：方向鎖定/resize 驗證
  resize: resize, scheduleResize: scheduleResize,
  stageViewport: function () {
    return { vw: VW, vh: VH, rotated: isRotated(), lowFx: LOW_FX, dpr: DPR,
             innerWidth: window.innerWidth, innerHeight: window.innerHeight,
             layoutMode: currentLayoutMode, phoneHudScale: phoneHudScale };
  },
  // 任務三十八新增（只增不刪）：版面模式判定驗證
  layoutMode: function () { return currentLayoutMode; },
  layoutModeFor: layoutModeFor,
  openTrain: openTrain, closeTrain: closeTrain, setAiMode: setAiMode,
  items: ITEMS, archetypes: ARCHETYPES, input: input,
  // 任務二十新增（只增不刪）：等級/技能點/塔泉水驗證
  maxLevel: MAX_LEVEL, xpToNext: xpToNext,
  canLevelSkill: canLevelSkill, levelUpSkill: levelUpSkill,
  skillRankMul: skillRankMul, skillBaseCd: skillBaseCd,
  aiSpendSkillPoints: aiSpendSkillPoints, updateSkillRankUI: updateSkillRankUI,
  setLevel: setLevel, gainXp: gainXp, healHero: healHero,
  // 任務二十四新增（只增不刪）：底部三鍵/藍 buff 重生驗證
  castRecall: castRecall, castRecovery: castRecovery, castFlicker: castFlicker,
  // 任務二十五新增（只增不刪）：瞬移落點預覽/狀態圖示列驗證
  computeFlickerTarget: computeFlickerTarget, updateStatusBar: updateStatusBar,
  // 任務二十六新增（只增不刪）：碧姬公主/睡眠/中毒/桃子驗證
  isSleeping: isSleeping, applySleep: applySleep, peachTriggerPassive: peachTriggerPassive,
  updatePickups: updatePickups, interruptPeachChannel: interruptPeachChannel,
  knockbackUnit: knockbackUnit, updatePoison: updatePoison,
  interruptRecall: interruptRecall, playerUtil: playerUtil, updateUtilBar: updateUtilBar,
  // 任務二十八新增（只增不刪）：薩姆斯蓄能/被動/雷射驗證
  samusCharge: samusStartCharge, samusRelease: samusReleaseCharge,
  samusTriggerPassive: samusTriggerPassive, interruptSamusBeam: interruptSamusBeam,
  // 任務二十九：Q 無自動發射（samusMaxHold 保留鍵名、值 null）、蓄能中斷/安全指向/分離驗證
  samusQAim: samusQAim, samusMaxHold: null,
  interruptSamusCharge: interruptSamusCharge, safeAngleTo: safeAngleTo,
  separateUnits: separateUnits,
  // 任務三十新增（只增不刪）：普攻距離圈狀態/繪製驗證
  get attackPressed() { return attackPressed; },
  drawAttackRange: drawAttackRange,
  // 任務三十二新增（只增不刪）：火狐被動/三連與血條刻度驗證
  foxOpenCombo: foxOpenCombo, foxBasicHitPassive: foxBasicHitPassive,
  foxFireTripleShot: foxFireTripleShot, drawHeroHpTicks: drawHeroHpTicks,
  // 任務三十三新增（只增不刪）：希克印記/引爆/煙霧/飛針驗證
  sheikAddMark: sheikAddMark, sheikDetonate: sheikDetonate,
  sheikMarkStacks: sheikMarkStacks, sheikInSmoke: sheikInSmoke,
  sheikSmokeZone: sheikSmokeZone, sheikFireNeedle: sheikFireNeedle,
  // 任務三十四新增（只增不刪）：希克草叢式隱匿/現形驗證
  sheikIsStealthed: sheikIsStealthed, sheikReveal: sheikReveal,
  // 任務三十六新增（只增不刪）：裝備穿透/韌性/無敵驗證
  effectiveReduction: effectiveReduction, tenacityOf: tenacityOf,
  itemInvincible: itemInvincible, armOmniWeapon: armOmniWeapon,
  recallDur: RECALL_DUR, recoveryCd: RECOVERY_CD, flickerCd: FLICKER_CD,
  flickerDist: FLICKER_DIST, blueBuffRespawn: BLUE_BUFF_RESPAWN,
  jungleCamps: JUNGLE_CAMPS, jungleInitialSpawn: JUNGLE_INITIAL_SPAWN,
  buffDuration: BUFF_DURATION, buffRespawn: BUFF_RESPAWN,
  smallCampRespawn: SMALL_CAMP_RESPAWN, jungleLeashRange: JUNGLE_LEASH_RANGE,
  DIFFS: DIFFS, towerHeroHitCap: TOWER_HERO_HIT_CAP,
  towerMinionDmgMul: TOWER_MINION_DMG_MUL, towerNoMinionMul: TOWER_NO_MINION_MUL,
  jungleLeashHealRate: JUNGLE_LEASH_HEAL_RATE,
  jungleLeashGrace: (typeof JUNGLE_LEASH_GRACE === "number") ? JUNGLE_LEASH_GRACE : 1.1,
  atkLockBase: (typeof ATK_LOCK_BASE === "number") ? ATK_LOCK_BASE : 0.175,
  atkLockMin: (typeof ATK_LOCK_MIN === "number") ? ATK_LOCK_MIN : 0.175,
  atkLockMax: (typeof ATK_LOCK_MAX === "number") ? ATK_LOCK_MAX : 0.175,
  atkChaseExtra: (typeof ATK_CHASE_EXTRA === "number") ? ATK_CHASE_EXTRA : 180,
  atkChaseLeash: (typeof ATK_CHASE_LEASH === "number") ? ATK_CHASE_LEASH : 270,
  atkChaseMaxDur: (typeof ATK_CHASE_MAX_DUR === "number") ? ATK_CHASE_MAX_DUR : 1.8,
  epicConfig: (typeof EPIC_CONFIG !== "undefined") ? EPIC_CONFIG : null,
  epicPits: (typeof EPIC_PITS !== "undefined") ? EPIC_PITS : null,
  towerBaseDmg: TOWER_BASE_DMG, towerDmgPerMin: TOWER_DMG_PER_MIN,
  heroSprites: HERO_SPRITES, getHeroSprite: getHeroSprite,
  heroProps: HERO_PROPS, heroPropsConfig: HERO_PROPS_CONFIG, getPropSprite: getPropSprite,
  getSamusMuzzleWorld: getSamusMuzzleWorld, getFoxMuzzleWorld: getFoxMuzzleWorld,
  formatCdText: formatCdText,
  NET: typeof NET !== "undefined" ? NET : null,
  getNetStats: function () { return (typeof NET !== "undefined" && typeof NET.getNetStats === "function") ? NET.getNetStats() : null; },
  startOnlineGame: startOnlineGame,
  LOCKSTEP_HZ: LOCKSTEP_HZ, LOCKSTEP_STEP_DT: LOCKSTEP_STEP_DT,
  LOCKSTEP_INPUT_DELAY: LOCKSTEP_INPUT_DELAY, RENDER_TELEPORT_SNAP: RENDER_TELEPORT_SNAP,
  initGameRng: initGameRng, nextRand: nextRand,
  computeLockstepChecksum: computeLockstepChecksum,
  stepHeroByTurn: stepHeroByTurn, updateLockstepTick: updateLockstepTick,
  smartSkillAim: smartSkillAim, PASSIVE_GOLD_PER_SEC: PASSIVE_GOLD_PER_SEC,
  MINION_RAMP_START: MINION_RAMP_START, FINALE_TIME: FINALE_TIME,
  showMenuView: showMenuView, openHeroSelect: openHeroSelect,
  drawHeroPreviewCanvas: typeof drawHeroPreviewCanvas === "function" ? drawHeroPreviewCanvas : null,
  get selectedAiHeroId() { return selectedAiHeroId; },
  selectHero: function (id) {
    selectedHero = id;
    hsState.blueHero = id;
    hsState.previewId = id;
    updateSkillButtons(id);
    renderHeroSelect();
  },
  selectAiHero: function (id) {
    selectedAiHeroId = id;
    hsState.redHero = id;
    renderHeroSelect();
  }
};
