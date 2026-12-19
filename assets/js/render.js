"use strict";
/* assets/js/render.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：MAP_CACHE/decor/地圖繪製/updateCamera/血條/drawStructure/Minion/Monster/Hero/瞄準/小地圖/render */
function updateCamera(dt) {
  var p = G.player;
  var tx = p.x, ty = p.y;
  var instantSnap = false;
  if (G.mode === "menu") { var mp0 = lanePoint(LANE.midS + Math.sin(performance.now() / 5200) * 520, 0); tx = mp0.x; ty = mp0.y; }   // 選單沿斜向主軸平移（不偏移）
  // v1.1-h：按住／拖曳小地圖直接瞬切至目標座標，放開瞬回原視角（不中斷操作）
  else if (typeof minimapPreview !== "undefined" && minimapPreview && minimapPreview.active) {
    tx = clamp(minimapPreview.x, 0, WORLD.w);
    ty = clamp(minimapPreview.y, 0, WORLD.h);
    instantSnap = true;
  }
  // 任務十一：瞄準猩猩 R（全場支援）時相機 lerp 至落點預覽，看得見遠處警戒圈；
  // 放開施放/取消後 aiming 清除，目標點回玩家，平滑跟回（下方邊界夾制照常套用，不偏移）
  else if (aiming && aiming.key === "r" && p.archetype === "kong" && p.alive && aiming.aim) {
    tx = clamp(aiming.aim.x, 0, WORLD.w);
    ty = clamp(aiming.aim.y, 0, WORLD.h);
  }
  else if (!p.alive) { var n = nexusOf((p && p.team) || "blue"); tx = n.x; ty = n.y; }   // 死亡看己方主堡（不偏移）
  else {
    // 任務十六：正常跟隨存活玩家時相機目標上移 5.5% VH，角色畫面下移約 5.5% VH，
    // 上方/敵方視野多一點；lerp 與下方 WORLD 邊界夾制照常，泉水不露黑邊
    var camOffsetY = (VH / viewScale()) * 0.055;
    ty = p.y - camOffsetY;
  }
  if (!instantSnap && typeof minimapPreview !== "undefined" && minimapPreview && minimapPreview.snapBack) {
    instantSnap = true;
    minimapPreview.snapBack = false;
  }
  if (instantSnap) {
    G.cam.x = tx;
    G.cam.y = ty;
  } else {
    var k = 1 - Math.pow(0.0018, dt);   // 平滑跟隨
    G.cam.x += (tx - G.cam.x) * k;
    G.cam.y += (ty - G.cam.y) * k;
  }
  var s = viewScale();
  var halfW = VW / 2 / s, halfH = VH / 2 / s;
  G.cam.x = halfW * 2 >= WORLD.w ? WORLD.w / 2 : clamp(G.cam.x, halfW - 60, WORLD.w - halfW + 60);
  G.cam.y = halfH * 2 >= WORLD.h ? WORLD.h / 2 : clamp(G.cam.y, halfH - 40, WORLD.h - halfH + 40);
}

/* ---------- 繪圖 ---------- */
var decor = [];
(function makeDecor() {
  var seed = 20261217;
  function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
  for (var i = 0; i < 440; i++) {   // 任務六十九：全圖 3900x2080 依面積等比增至 440 次填滿斜角森林（離屏快取）
    var x = 40 + rnd() * (WORLD.w - 80), y = 40 + rnd() * (WORLD.h - 80);   // 四邊 40 邊距
    var lc = toLaneCoord(x, y);
    if (Math.abs(lc.d) < 165) continue;                 // 兵線通道留空
    if (Math.abs(lc.s - LANE.midS) < 110) continue;     // 河道走廊留空
    if (lc.s < 370 || lc.s > LANE.len - 370) continue;  // 兩端基地/泉水/主堡區留空
    var nearCamp = JUNGLE_CAMPS.some(function (c) {
      return distXY(x, y, c.x, c.y) < (c.campType === "small" ? 95 : 120);
    });
    if (nearCamp) continue;
    if (typeof isNearEpicPit === "function" && isNearEpicPit(x, y, 52)) continue;
    if (typeof isNearBush === "function" && isNearBush(x, y, 26)) continue;
    decor.push({ x: x, y: y, r: 16 + rnd() * 30, type: rnd() < 0.72 ? "tree" : "rock", tone: rnd() });
  }
})();
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
/* 任務十八：敵紅我綠血條（玩家視角藍方=我方、紅方=敵方）。
   英雄三段漸層（我方 #16a34a->#22c55e->#4ade80、敵方 #dc2626->#ef4444->#f87171），
   小兵深一階（#16a34a/#dc2626）、塔/主堡亮一階（#22c55e/#ef4444），
   中立藍 buff 野怪琥珀 #f59e0b 與敵我明確區隔。
   低血（<30%）不換色——移除舊「低血變紅」邏輯，保留陣營色，
   僅亮度脈動＋白閃邊框提示，避免我方殘血看起來像敵人。 */
var HP_BAR_COLORS = {
  blue:    { hero: ["#16a34a", "#22c55e", "#4ade80"], minion: "#16a34a", structure: "#22c55e" },
  red:     { hero: ["#dc2626", "#ef4444", "#f87171"], minion: "#dc2626", structure: "#ef4444" },
  neutral: { hero: "#f59e0b", minion: "#f59e0b", structure: "#f59e0b", monster: "#f59e0b" }
};
function hpBarColor(team, kind) {
  if (team === "neutral") return HP_BAR_COLORS.neutral[kind] || HP_BAR_COLORS.neutral.hero;
  var allyTeam = (typeof G !== "undefined" && G && G.player && G.player.team) ? G.player.team : "blue";
  var c = team === allyTeam ? HP_BAR_COLORS.blue : HP_BAR_COLORS.red;
  return c[kind] || c.hero;
}
/* color 可為色碼字串或漸層色碼陣列；傳入 now 的血條低血時白閃（魔力條不傳）。
   任務三十二：英雄血條傳 noLowFlash=true，白閃改由 drawHeroLowHpFlash
   在護盾段與每 100 刻度之後繪製（刻度不被白閃蓋住）。 */
function drawBar(x, y, w, h, ratio, color, now, noLowFlash) {
  var r = clamp(ratio, 0, 1);
  var bx = x - w / 2;
  ctx.fillStyle = "rgba(4,10,18,.92)";   // 統一長方外框（對齊英雄血條）
  ctx.fillRect(bx - 1.5, y - 1.5, w + 3, h + 3);
  ctx.strokeStyle = "rgba(255,255,255,.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(bx - 1.5, y - 1.5, w + 3, h + 3);
  ctx.fillStyle = "rgba(15,23,42,.92)";   // 明確底槽
  ctx.fillRect(bx, y, w, h);
  if (r > 0) {
    if (color && typeof color !== "string") {
      var g = ctx.createLinearGradient(bx, y, bx + w, y);
      for (var i = 0; i < color.length; i++)
        g.addColorStop(color.length > 1 ? i / (color.length - 1) : 0, color[i]);
      ctx.fillStyle = g;
    } else ctx.fillStyle = color;
    var fw = Math.max(1, w * r);
    ctx.fillRect(bx, y, fw, h);
    ctx.fillStyle = "rgba(255,255,255,.20)";
    ctx.fillRect(bx, y, fw, Math.min(1.5, h * 0.28));
    if (now != null && !noLowFlash && r < 0.3) {
      var pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now / 150);
      ctx.fillStyle = "rgba(255,255,255," + (0.08 + 0.16 * pulse) + ")";
      ctx.fillRect(bx, y, fw, h);
      ctx.strokeStyle = "rgba(255,255,255," + (0.45 + 0.5 * pulse) + ")";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(bx - 1.5, y - 1.5, w + 3, h + 3);
    }
  }
}
/* 任務三十二：英雄血條每 100 最大血一條統一刻度（拿掉 500 大刻區別，
   全部同寬同高深白搭配），繪製順序為底色→血量→護盾→刻度→低血白閃
   （呼叫端依此順序呼叫）；LOW_FX 且 100 刻度 >40 條時改每 200 抽稀。
   小兵/野怪無刻度無數字，塔/主堡維持剩餘血量數字（drawStructureHpNumber）。 */
function drawHeroHpTicks(x, y, w, h, maxHp) {
  if (!(maxHp > 250)) return;
  var step = maxHp < 1000 ? 250 : 500;
  ctx.lineCap = "butt";
  for (var v = step; v < maxHp; v += step) {
    var tx = Math.round(x - w / 2 + w * (v / maxHp)) + 0.5;
    var isMajor = v % 1000 === 0;
    ctx.strokeStyle = isMajor ? "rgba(4,8,16,.88)" : "rgba(6,12,22,.62)";
    ctx.lineWidth = isMajor ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, y);
    ctx.lineTo(tx, y + (isMajor ? h : h * 0.72));
    ctx.stroke();
  }
}
/* 任務六十四：嚴格等比例低血白閃（僅 hp>0 保留 1px 極細殘血線，移除舊 Math.max(h, w*r) 虛胖問題） */
function drawHeroLowHpFlash(x, y, w, h, ratio, now) {
  var r = clamp(ratio, 0, 1);
  if (!(r > 0 && r < 0.3)) return;
  var pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now / 150);
  var fw = Math.max(1, w * r);
  ctx.fillStyle = "rgba(255,255,255," + (0.08 + 0.16 * pulse) + ")";
  ctx.fillRect(x - w / 2, y, fw, h);
  ctx.strokeStyle = "rgba(255,255,255," + (0.45 + 0.5 * pulse) + ")";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x - w / 2 - 1.2, y - 1.2, w + 2.4, h + 2.4);
}
function drawLevelHexBadge(cx, cy, r, level, glow, now) {
  ctx.save();
  var isBurst = !!(glow && glow.burst);
  var isPulse = !!(glow && glow.pulse);
  var lit = isBurst || isPulse;
  var pulse = 0;
  if (lit) {
    pulse = (typeof reducedMotion !== "undefined" && reducedMotion)
      ? 0.72
      : (0.5 + 0.5 * Math.sin((now || 0) / (isBurst ? 105 : 220)));
    var auraR = r * (isBurst ? 2.15 : 1.75);
    var ag = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, auraR);
    var alphaCore = isBurst ? (0.48 + 0.42 * pulse) : (0.28 + 0.30 * pulse);
    ag.addColorStop(0, "rgba(253,224,71," + alphaCore.toFixed(3) + ")");
    ag.addColorStop(0.55, "rgba(245,158,11," + (alphaCore * 0.48).toFixed(3) + ")");
    ag.addColorStop(1, "rgba(251,191,36,0)");
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
    if (isBurst) {
      var fl = clamp(glow.flashLeft || 0, 0, 1);
      var ringR = r + 2 + (1 - fl) * 7.5;
      ctx.beginPath();
      for (var ri = 0; ri < 6; ri++) {
        var ra = -Math.PI / 2 + ri * Math.PI / 3;
        var rpx = cx + Math.cos(ra) * ringR, rpy = cy + Math.sin(ra) * ringR;
        if (ri === 0) ctx.moveTo(rpx, rpy); else ctx.lineTo(rpx, rpy);
      }
      ctx.closePath();
      ctx.strokeStyle = "rgba(254,240,138," + (fl * 0.9).toFixed(3) + ")";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  ctx.beginPath();
  for (var i = 0; i < 6; i++) {
    var a = -Math.PI / 2 + i * Math.PI / 3;
    var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  var bg = ctx.createRadialGradient(cx, cy - r * 0.25, 1, cx, cy, r);
  if (lit) {
    bg.addColorStop(0, isBurst ? "#fde047" : "#f59e0b");
    bg.addColorStop(0.55, isBurst ? "#b45309" : "#78350f");
    bg.addColorStop(1, "#1e1b0b");
  } else {
    bg.addColorStop(0, "#1e293b");
    bg.addColorStop(1, "#090d16");
  }
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = lit ? (pulse > 0.55 ? "#fef9c3" : "#fde047") : "#facc15";
  ctx.lineWidth = isBurst ? 2.2 : (isPulse ? 1.9 : 1.6);
  ctx.stroke();
  ctx.font = "900 10.5px 'PingFang TC','Microsoft JhengHei',sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (lit) {
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "rgba(15,10,0,.9)";
    ctx.strokeText(String(level), cx, cy + 0.6);
    ctx.fillStyle = "#ffffff";
  } else {
    ctx.fillStyle = "#fef3c7";
  }
  ctx.fillText(String(level), cx, cy + 0.6);
  ctx.textBaseline = "alphabetic";
  ctx.restore();
}
function getHeroOverheadStatus(h) {
  if (!h || !G) return null;
  var stunLeft = (typeof isStunned === "function" && isStunned(h)) ? Math.max(0, (h.stunUntil || 0) - G.time) : 0;
  var sleepLeft = (typeof isSleeping === "function" && isSleeping(h)) ? Math.max(0, (h.sleepUntil || 0) - G.time) : 0;
  if (stunLeft > 0 || sleepLeft > 0) {
    if (sleepLeft > stunLeft) {
      return { kind: "cc", label: "睡眠", ratio: clamp(sleepLeft / Math.max(0.05, h.sleepDur || 2.0), 0, 1) };
    }
    return { kind: "cc", label: h.stunLabel || "暈眩", ratio: clamp(stunLeft / Math.max(0.05, h.stunDur || 0.5), 0, 1) };
  }
  if (typeof hasSuperArmor === "function" && hasSuperArmor(h)) {
    var saRatio = 1;
    if (h.samusBeam) {
      saRatio = clamp((h.samusBeam.dur - h.samusBeam.t) / Math.max(0.05, h.samusBeam.dur), 0, 1);
    } else if (h.kongLaunch) {
      var klCast = h.kongLaunch.castDur || 1.15;
      var klFly = h.kongLaunch.flyDur || 0.45;
      var klTot = Math.max(0.05, klCast + klFly);
      var klEl = h.kongLaunch.phase === "fly" ? (klCast + h.kongLaunch.t) : h.kongLaunch.t;
      saRatio = clamp(1 - klEl / klTot, 0, 1);
    } else if (h.kongChargingQ) {
      var maxH = (typeof KONG_MAX_HOLD === "number" ? KONG_MAX_HOLD : 2.4);
      saRatio = clamp(1 - (h.kongHoldTime || 0) / Math.max(0.05, maxH), 0, 1);
    } else if (h.kongWindup) {
      saRatio = clamp(1 - h.kongWindup.t / Math.max(0.05, h.kongWindup.dur), 0, 1);
    } else {
      saRatio = clamp(((h.kongSuperArmorUntil || 0) - G.time) / Math.max(0.05, h.kongSuperArmorDur || 0.25), 0, 1);
    }
    return { kind: "armor", label: "霸體", ratio: saRatio };
  }
  return null;
}
/* 任務三十一：剩餘血量整數數字僅防禦塔/主堡（英雄僅刻度、小兵野怪皆無）；
   血條中央 9.5px 粗白字＋黑描邊，LOW_FX 無陰影濾鏡。 */
function drawStructureHpNumber(x, y, hp) {
  ctx.font = "900 9.5px 'PingFang TC','Microsoft JhengHei',sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(2,8,16,.9)";
  var txt = String(Math.max(0, Math.ceil(hp)));
  ctx.strokeText(txt, x, y);
  ctx.fillStyle = "#fff";
  ctx.fillText(txt, x, y);
  ctx.textBaseline = "alphabetic";
}
/* Gemini 任務四：地圖離屏快取 + 視野裁剪。
   適配：viewScale 實際是函式（非數值變數）；動態虛線依 render 傳入的
   now（非 G.time）；roundRect 綁全域 ctx，靜態繪圖改用 roundRectOn；
   decor 為載入時種子固定生成（setupWorld 不重生），無需每局 invalidate。 */
var MAP_CACHE = { canvas: null, ctx: null, scale: 0, dirty: true, buildMs: 0 };
function invalidateMapCache() { MAP_CACHE.dirty = true; }
function roundRectOn(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function ensureMapCache() {
  var targetScale = LOW_FX ? 0.65 : 1;   // 任務六十九：手機 2535x1352、桌面 3900x2080
  if (!MAP_CACHE.dirty && MAP_CACHE.canvas && MAP_CACHE.scale === targetScale) return;
  var t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  var cw = Math.round(WORLD.w * targetScale), ch = Math.round(WORLD.h * targetScale);
  if (!MAP_CACHE.canvas) {
    MAP_CACHE.canvas = document.createElement("canvas");
    MAP_CACHE.ctx = MAP_CACHE.canvas.getContext("2d");
  }
  if (MAP_CACHE.canvas.width !== cw || MAP_CACHE.canvas.height !== ch) {
    MAP_CACHE.canvas.width = cw; MAP_CACHE.canvas.height = ch;
  }
  var cctx = MAP_CACHE.ctx;
  cctx.save();
  cctx.setTransform(targetScale, 0, 0, targetScale, 0, 0);
  cctx.clearRect(0, 0, WORLD.w, WORLD.h);
  drawMapStatic(cctx);
  cctx.restore();
  MAP_CACHE.scale = targetScale; MAP_CACHE.dirty = false;
  MAP_CACHE.buildMs = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - t0;
}
/* 靜態地形（烘焙至離屏快取，不得依賴 now/G.time）：
   任務十五斜向地圖：世界座標斜向漸層草地（藍左下->紅右上）+淡棋盤；
   save/translate/rotate 進入兵線局部空間（x=s、y=d）畫垂直河道、主道路、斜橋；
   restore 後正立元素：藍 buff 小島/水晶/標籤+野區小徑、decor 樹石、
   雙泉水平台/回復圈/雷射淡圈/正立標籤、雙主堡底座。 */
function drawMapStatic(ctx) {
  // 草地：斜向陣營漸層（藍左下 (0,1600) -> 紅右上 (3000,0)）
  var g = ctx.createLinearGradient(0, WORLD.h, WORLD.w, 0);
  g.addColorStop(0, "#27684f"); g.addColorStop(0.5, "#357a52"); g.addColorStop(1, "#4d6b40");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  // 草地淡棋盤紋
  ctx.fillStyle = "rgba(255,255,255,.035)";
  for (var gx = 0; gx < WORLD.w / 120; gx++)
    for (var gy = 0; gy < WORLD.h / 120; gy++)
      if ((gx + gy) % 2 === 0) ctx.fillRect(gx * 120, gy * 120, 120, 120);
  // 兵線局部空間：x = s（沿主軸）、y = d（法線）
  ctx.save();
  ctx.translate(LANE.x0, LANE.y0);
  ctx.rotate(LANE.angle);
  // 河道：s=midS 中心、寬 136、沿 d -1300..1300 垂直貫穿兵線（含河岸陰影+水紋）
  ctx.fillStyle = "rgba(16,52,38,.5)";
  ctx.fillRect(LANE.midS - 76, -1300, 152, 2600);   // 河岸陰影
  var wg = ctx.createLinearGradient(LANE.midS - 68, 0, LANE.midS + 68, 0);
  wg.addColorStop(0, "rgba(42,122,190,.62)");
  wg.addColorStop(0.5, "rgba(74,168,232,.72)");
  wg.addColorStop(1, "rgba(42,122,190,.62)");
  ctx.fillStyle = wg;
  ctx.fillRect(LANE.midS - 68, -1300, 136, 2600);
  ctx.strokeStyle = "rgba(160,220,255,.5)"; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(LANE.midS - 68, -1300); ctx.lineTo(LANE.midS - 68, 1300);
  ctx.moveTo(LANE.midS + 68, -1300); ctx.lineTo(LANE.midS + 68, 1300);
  ctx.stroke();
  // 水面波紋（沿河道方向的正弦細線）
  ctx.strokeStyle = "rgba(200,235,255,.35)"; ctx.lineWidth = 2.5;
  [-38, 0, 38].forEach(function (off) {
    ctx.beginPath();
    for (var wy = -1260; wy <= 1260; wy += 56) {
      var wx = LANE.midS + off + Math.sin(wy / 170 + off) * 13;
      if (wy === -1260) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  });
  // 主兵線道路：d=0、s 0..len、路寬 210（路緣/石板/虛線中線）
  ctx.fillStyle = "#a08b66";
  roundRectOn(ctx, 0, -105, LANE.len, 210, 90); ctx.fill();
  ctx.fillStyle = "#b39c72";
  roundRectOn(ctx, 12, -93, LANE.len - 24, 186, 80); ctx.fill();
  ctx.strokeStyle = "rgba(90,72,44,.65)"; ctx.lineWidth = 4;
  roundRectOn(ctx, 0, -105, LANE.len, 210, 90); ctx.stroke();
  // 石板紋（垂直主軸的橫線）
  ctx.strokeStyle = "rgba(120,98,64,.4)"; ctx.lineWidth = 2;
  for (var sx = 100; sx < LANE.len - 60; sx += 92) {
    ctx.beginPath(); ctx.moveTo(sx, -92); ctx.lineTo(sx, 92); ctx.stroke();
  }
  // 虛線中線
  ctx.strokeStyle = "rgba(255,244,214,.5)"; ctx.lineWidth = 4; ctx.setLineDash([26, 22]);
  ctx.beginPath(); ctx.moveTo(50, 0); ctx.lineTo(LANE.len - 50, 0); ctx.stroke();
  ctx.setLineDash([]);
  // 橋面：s=midS 跨河、略寬於路寬（226 > 210）+ 橋欄
  ctx.fillStyle = "#8a6844";
  roundRectOn(ctx, LANE.midS - 78, -113, 156, 226, 12); ctx.fill();
  ctx.strokeStyle = "rgba(70,48,26,.8)"; ctx.lineWidth = 3;
  for (var bx = -64; bx <= 64; bx += 21) {
    ctx.beginPath(); ctx.moveTo(LANE.midS + bx, -110);
    ctx.lineTo(LANE.midS + bx, 110); ctx.stroke();
  }
  ctx.strokeStyle = "#6e5233"; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(LANE.midS - 76, -108); ctx.lineTo(LANE.midS + 76, -108);
  ctx.moveTo(LANE.midS - 76, 108); ctx.lineTo(LANE.midS + 76, 108);
  ctx.stroke();
  ctx.fillStyle = "#5d452b";
  [-70, -35, 0, 35, 70].forEach(function (px2) {
    ctx.beginPath(); ctx.arc(LANE.midS + px2, -108, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(LANE.midS + px2, 108, 5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();
  // 任務五十三：6 組 180° 對稱野區巢穴與連通路徑（離屏靜態快取）
  JUNGLE_CAMPS.forEach(function (c) {
    var px = c.x, py = c.y;
    var isSmall = c.campType === "small";
    var roadEdge = lanePoint(c.s, c.d < 0 ? -104 : 104);
    ctx.strokeStyle = "rgba(160,139,102,.78)"; ctx.lineWidth = isSmall ? 32 : 42; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(roadEdge.x, roadEdge.y); ctx.stroke();
    ctx.strokeStyle = "rgba(179,156,114,.85)"; ctx.lineWidth = isSmall ? 22 : 30;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(roadEdge.x, roadEdge.y); ctx.stroke();

    var rx = isSmall ? 96 : 136, ry = isSmall ? 68 : 94;
    ctx.fillStyle = "rgba(20,60,40,.52)";
    ctx.beginPath(); ctx.ellipse(px, py + 7, rx + 14, ry + 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = isSmall ? "#7e7656" : "#8a7a56";
    ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = isSmall ? "#8f8663" : "#9c8a62";
    ctx.beginPath(); ctx.ellipse(px, py - 3, rx - 14, ry - 11, 0, 0, Math.PI * 2); ctx.fill();

    if (c.campType === "blue" || c.campType === "red") {
      var cDark = c.campType === "blue" ? "#2563eb" : "#dc2626";
      var cLight = c.campType === "blue" ? "#93c5fd" : "#fca5a5";
      [[-104, 28, 19], [104, 24, 17], [-84, -46, 14], [90, -50, 18]].forEach(function (cr) {
        var cx = px + cr[0], cy = py + cr[1], sz = cr[2];
        ctx.fillStyle = cDark;
        ctx.beginPath();
        ctx.moveTo(cx, cy - sz); ctx.lineTo(cx + sz * 0.45, cy + sz * 0.5);
        ctx.lineTo(cx - sz * 0.45, cy + sz * 0.5);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = cLight;
        ctx.beginPath();
        ctx.moveTo(cx, cy - sz); ctx.lineTo(cx + sz * 0.45, cy + sz * 0.5);
        ctx.lineTo(cx, cy + sz * 0.5);
        ctx.closePath(); ctx.fill();
      });
      ctx.font = "900 14px 'PingFang TC','Microsoft JhengHei',sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(4,12,22,.6)";
      roundRectOn(ctx, px - 48, py + 66, 96, 20, 9); ctx.fill();
      ctx.fillStyle = c.campType === "blue" ? "#bfdbfe" : "#fecaca";
      ctx.fillText(c.campType === "blue" ? "🔵 藍區" : "🔴 紅區", px, py + 80);
    }
  });
  // v1.1-c：雙側 180° 對稱 C 字形史詩野坑（烘焙至靜態離屏地圖快取）
  if (typeof drawEpicPitsStatic === "function") drawEpicPitsStatic(ctx);
  // 裝飾樹石（生成時已排除兵線/河道/基地/藍 buff，見 decor）
  decor.forEach(function (d) {
    if (d.type === "tree") {
      // v1.1-d：降階背景裝飾樹對比度與尺寸，避免與高辨識度戰術草叢混淆
      var tr = d.r * 0.80;
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = "rgba(0,0,0,.16)";
      ctx.beginPath(); ctx.ellipse(d.x + 4, d.y + tr * 0.72, tr * 0.88, tr * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = d.tone < 0.5 ? "#173e2b" : "#1c4832";
      ctx.beginPath(); ctx.arc(d.x, d.y, tr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = d.tone < 0.5 ? "#1f4f37" : "#23573d";
      ctx.beginPath(); ctx.arc(d.x - tr * 0.26, d.y - tr * 0.28, tr * 0.58, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(0,0,0,.2)";
      ctx.beginPath(); ctx.ellipse(d.x + 4, d.y + d.r * 0.4, d.r * 0.85, d.r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#7d8a96";
      ctx.beginPath();
      ctx.moveTo(d.x - d.r, d.y + d.r * 0.45);
      ctx.lineTo(d.x - d.r * 0.4, d.y - d.r * 0.7);
      ctx.lineTo(d.x + d.r * 0.45, d.y - d.r * 0.45);
      ctx.lineTo(d.x + d.r, d.y + d.r * 0.45);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#9fb0bd";
      ctx.beginPath();
      ctx.moveTo(d.x - d.r * 0.4, d.y - d.r * 0.7);
      ctx.lineTo(d.x + d.r * 0.45, d.y - d.r * 0.45);
      ctx.lineTo(d.x, d.y + d.r * 0.1);
      ctx.closePath(); ctx.fill();
    }
  });
  // 雙基地（世界座標正立）：泉水平台/回復圈 105/雷射淡圈 145/正立標籤於 FOUNTAIN_POS，
  // 主堡底座於 s=260 / len-260，與泉水分離
  ["blue", "red"].forEach(function (team) {
    var n = lanePoint(team === "blue" ? 260 : LANE.len - 260, 0), f = FOUNTAIN_POS[team];
    // 泉水回復圈底色（105）+ 雷射射程淡圈（145）
    ctx.fillStyle = team === "blue" ? "rgba(74,222,128,.15)" : "rgba(251,113,133,.17)";
    ctx.beginPath(); ctx.arc(f.x, f.y, FOUNTAIN_R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = team === "blue" ? "rgba(74,222,128,.35)" : "rgba(251,113,133,.45)";
    ctx.lineWidth = 2.5; ctx.setLineDash([8, 8]);
    ctx.beginPath(); ctx.arc(f.x, f.y, FOUNTAIN_ATK_R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // 泉水平台 + 水池
    ctx.fillStyle = "#7c8a99";
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 30, 74, 27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#9fb2c4";
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 23, 74, 27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = team === "blue" ? "rgba(74,222,128,.55)" : "rgba(251,113,133,.55)";
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 18, 54, 19, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(224,242,254,.85)";
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 14, 34, 12, 0, 0, Math.PI * 2); ctx.fill();
    // 主堡底座（與泉水平台分離）
    ctx.fillStyle = "#8d99a8";
    ctx.beginPath(); ctx.ellipse(n.x, n.y + 40, 96, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#a7b4c2";
    ctx.beginPath(); ctx.ellipse(n.x, n.y + 32, 96, 34, 0, 0, Math.PI * 2); ctx.fill();
    // 正立泉水標籤
    ctx.font = "900 14px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(4,12,22,.6)";
    roundRectOn(ctx, f.x - 62, f.y + 122, 124, 22, 10); ctx.fill();
    ctx.fillStyle = team === "blue" ? "#bbf7d0" : "#fecdd3";
    ctx.fillText(team === "blue" ? "💚 泉水回復" : "⚡ 泉水防禦", f.x, f.y + 137);
  });
}
/* 動態元素（依 now 變化，AABB 裁剪）：野區虛線圈、雙泉水回復圈虛線 */
function drawMapDynamic(ctx, now, vx0, vy0, vx1, vy1) {
  JUNGLE_CAMPS.forEach(function (c) {
    var isSmall = c.campType === "small";
    var rx = isSmall ? 96 : 136, ry = isSmall ? 68 : 94;
    if (c.x + rx + 16 < vx0 || c.x - rx - 16 > vx1 || c.y + ry + 16 < vy0 || c.y - ry - 16 > vy1) return;
    ctx.strokeStyle = c.campType === "red" ? "rgba(248,113,113,.70)"
      : (isSmall ? "rgba(134,239,172,.55)" : "rgba(96,165,250,.75)");
    ctx.lineWidth = isSmall ? 2.5 : 3.2;
    ctx.setLineDash([14, 10]); ctx.lineDashOffset = -now / 45;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  });
  ["blue", "red"].forEach(function (team) {
    var f = FOUNTAIN_POS[team];   // 任務十二：回復虛線圈改畫泉水（105），非主堡
    if (f.x + FOUNTAIN_ATK_R < vx0 || f.x - FOUNTAIN_ATK_R > vx1 ||
        f.y + FOUNTAIN_ATK_R < vy0 || f.y - FOUNTAIN_ATK_R > vy1) return;
    ctx.strokeStyle = team === "blue" ? "#4ade80" : TEAM[team].main;
    ctx.globalAlpha = 0.65; ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]); ctx.lineDashOffset = -now / 40;
    ctx.beginPath(); ctx.arc(f.x, f.y, FOUNTAIN_R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  });
}
function drawMap(now) {
  ensureMapCache();
  // G.cam.x/y 為畫面中心世界座標（render: translate(VW/2,VH/2) scale 後 translate(-cam)）
  var sc = viewScale();
  var halfW = (VW / sc) * 0.5, halfH = (VH / sc) * 0.5, pad = 48;
  var ux0 = G.cam.x - halfW - pad, uy0 = G.cam.y - halfH - pad;
  var ux1 = G.cam.x + halfW + pad, uy1 = G.cam.y + halfH + pad;
  // WORLD 外側（相機貼邊/震動露出）以與靜態草地相同的斜向漸層填滿
  // （藍左下 (0,1600) -> 紅右上 (3000,0)）；render 清底色同色系
  var g = ctx.createLinearGradient(0, WORLD.h, WORLD.w, 0);
  g.addColorStop(0, "#27684f"); g.addColorStop(0.5, "#357a52"); g.addColorStop(1, "#4d6b40");
  ctx.fillStyle = g;
  ctx.fillRect(ux0, uy0, ux1 - ux0, uy1 - uy0);
  var vx0 = Math.max(0, ux0), vy0 = Math.max(0, uy0);
  var vx1 = Math.min(WORLD.w, ux1), vy1 = Math.min(WORLD.h, uy1);
  if (vx1 > vx0 && vy1 > vy0 && MAP_CACHE.canvas) {
    var s = MAP_CACHE.scale, cw = MAP_CACHE.canvas.width, ch = MAP_CACHE.canvas.height;
    var sx = Math.floor(vx0 * s), sy = Math.floor(vy0 * s);
    var sx2 = Math.ceil(vx1 * s), sy2 = Math.ceil(vy1 * s);
    if (sx < 0) sx = 0; if (sy < 0) sy = 0;
    if (sx2 > cw) sx2 = cw; if (sy2 > ch) sy2 = ch;
    var sw = sx2 - sx, sh = sy2 - sy;
    if (sw > 0 && sh > 0) {
      ctx.drawImage(MAP_CACHE.canvas, sx, sy, sw, sh, sx / s, sy / s, sw / s, sh / s);
    }
  }
  drawMapDynamic(ctx, now, vx0, vy0, vx1, vy1);
}
function drawStructure(s, now) {
  var col = TEAM[s.team];
  var vr = s.kind === "nexus" ? 52 : 40;   // 任務三十：視覺底座維持原尺寸，僅 st.r 碰撞縮小（塔 30/主堡 38）
  if (!s.alive) {
    ctx.fillStyle = "rgba(60,66,74,.9)";
    ctx.beginPath(); ctx.ellipse(s.x, s.y + 16, vr * 1.05, vr * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#565f6b";
    [[-0.6, 0, 0.55], [0.1, -0.3, 0.7], [0.65, 0.1, 0.45]].forEach(function (p) {
      ctx.beginPath();
      ctx.moveTo(s.x + p[0] * vr - 16, s.y + 18);
      ctx.lineTo(s.x + p[0] * vr, s.y + p[1] * vr - 14);
      ctx.lineTo(s.x + p[0] * vr + 16, s.y + 18);
      ctx.closePath(); ctx.fill();
    });
    return;
  }
  var localTeam = (G && G.player && G.player.team) ? G.player.team : "blue";
  var structVis = s.team === localTeam || (typeof isPointVisibleToTeam !== "function") || isPointVisibleToTeam(localTeam, s.x, s.y);
  // 任務二十一/六十二：防禦塔與主堡攻擊範圍常態顯示（迷霧中隱藏動態範圍與鎖定提示，保留建築本體輪廓）
  var sRange = structureRange(s);
  var isEnemyStruct = !!(G.player && s.team !== G.player.team);
  var playerAlive = !!(G.player && G.player.alive);
  var playerNear = isEnemyStruct && playerAlive && dist(s, G.player) <= sRange + 16;
  var danger = structVis && isEnemyStruct && playerAlive && s.currentTarget === G.player;
  if (structVis) {
  if (danger) {
    ctx.fillStyle = "rgba(255,60,80,.18)";
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,60,80,.95)";
    ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,70,94,.85)"; ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]); ctx.lineDashOffset = -now / 25;
    ctx.beginPath(); ctx.moveTo(s.x, s.y - 52); ctx.lineTo(G.player.x, G.player.y - 14); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(255,80,96,.92)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(G.player.x, G.player.y - 4, G.player.r + 9 + Math.sin(now / 90) * 2.5, 0, Math.PI * 2); ctx.stroke();
  } else if (playerNear) {
    ctx.fillStyle = "rgba(251,146,60,.13)";
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(251,146,60,.88)";
    ctx.lineWidth = 3.0;
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.fillStyle = s.team === "blue" ? "rgba(56,189,248,.05)" : "rgba(251,113,133,.065)";
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = s.team === "blue" ? "rgba(56,189,248,.58)" : "rgba(251,113,133,.64)";
    ctx.lineWidth = 2.6;
    ctx.setLineDash([14, 9]);
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = s.team === "blue" ? "rgba(56,189,248,.22)" : "rgba(251,113,133,.24)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(s.x, s.y, sRange - 3, 0, Math.PI * 2); ctx.stroke();
  }
  if (s.stackCount >= 1 && s.stackTarget && s.stackTarget.alive &&
      s.stackTarget.kind === "hero") {
    ctx.font = "900 16px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    var stackLabel = "被塔鎖定";   // 任務十七：不顯示倍率/層數（連擊增傷機制不動）
    var stw = ctx.measureText(stackLabel).width;
    ctx.fillStyle = "rgba(80,10,20,.82)";
    roundRect(s.x - stw / 2 - 9, s.y - 152, stw + 18, 24, 11); ctx.fill();
    ctx.fillStyle = "#fecdd3";
    ctx.fillText(stackLabel, s.x, s.y - 135);
  }
  }
  ctx.fillStyle = "rgba(0,0,0,.28)";
  ctx.beginPath(); ctx.ellipse(s.x + 6, s.y + vr * 0.8, vr * 1.05, vr * 0.36, 0, 0, Math.PI * 2); ctx.fill();

  if (s.kind === "tower") {
    // 塔身
    ctx.fillStyle = "#6b7684";
    ctx.beginPath();
    ctx.moveTo(s.x - 34, s.y + 36); ctx.lineTo(s.x - 24, s.y - 44);
    ctx.lineTo(s.x + 24, s.y - 44); ctx.lineTo(s.x + 34, s.y + 36);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#8793a2";
    ctx.beginPath();
    ctx.moveTo(s.x - 24, s.y - 44); ctx.lineTo(s.x, s.y - 44);
    ctx.lineTo(s.x, s.y + 36); ctx.lineTo(s.x - 34, s.y + 36);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(40,48,58,.55)"; ctx.lineWidth = 2;
    [-18, 4, 24].forEach(function (dy) {
      ctx.beginPath(); ctx.moveTo(s.x - 30, s.y + dy); ctx.lineTo(s.x + 30, s.y + dy); ctx.stroke();
    });
    // 城垛
    ctx.fillStyle = "#78838f";
    roundRect(s.x - 36, s.y - 62, 72, 22, 6); ctx.fill();
    [-30, -10, 10].forEach(function (dx) { ctx.fillRect(s.x + dx, s.y - 74, 14, 14); });
    // 隊伍旗幟
    ctx.fillStyle = col.main;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - 96); ctx.lineTo(s.x + 30, s.y - 87); ctx.lineTo(s.x, s.y - 78);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#3c4652"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(s.x, s.y - 98); ctx.lineTo(s.x, s.y - 60); ctx.stroke();
    // 水晶
    var pulse = 1 + Math.sin(now / 320 + s.x) * 0.08;
    ctx.save(); ctx.translate(s.x, s.y - 52); ctx.scale(pulse, pulse);
    ctx.fillStyle = col.main;
    ctx.beginPath();
    ctx.moveTo(0, -17); ctx.lineTo(11, 0); ctx.lineTo(0, 17); ctx.lineTo(-11, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col.light;
    ctx.beginPath();
    ctx.moveTo(0, -17); ctx.lineTo(11, 0); ctx.lineTo(0, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  } else {
    // 主堡大水晶
    var bob = Math.sin(now / 620 + s.x) * 5;
    ctx.save(); ctx.translate(s.x, s.y - 26 + bob);
    ctx.shadowColor = col.main; ctx.shadowBlur = LOW_FX ? 0 : 34;
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.moveTo(0, -86); ctx.lineTo(40, -18); ctx.lineTo(26, 58);
    ctx.lineTo(-26, 58); ctx.lineTo(-40, -18);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = col.main;
    ctx.beginPath();
    ctx.moveTo(0, -86); ctx.lineTo(40, -18); ctx.lineTo(0, 20); ctx.lineTo(-40, -18);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col.light;
    ctx.beginPath();
    ctx.moveTo(0, -86); ctx.lineTo(17, -30); ctx.lineTo(0, 20); ctx.lineTo(-17, -30);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // 環繞小水晶
    for (var i = 0; i < 3; i++) {
      var a = now / 1400 + i * Math.PI * 2 / 3;
      var cx = s.x + Math.cos(a) * 72, cy = s.y - 30 + Math.sin(a) * 26;
      ctx.fillStyle = col.main;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13); ctx.lineTo(cx + 8, cy); ctx.lineTo(cx, cy + 13); ctx.lineTo(cx - 8, cy);
      ctx.closePath(); ctx.fill();
    }
  }
  if (s.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255," + (s.flash * 3.2) + ")";
    ctx.beginPath(); ctx.arc(s.x, s.y - 20, vr + 14, 0, Math.PI * 2); ctx.fill();
  }
  // 血條與名稱（迷霧中保留建築輪廓與名稱，不顯示即時動態血量數字）
  var bw = s.kind === "nexus" ? 128 : 92;
  var by = s.y - (s.kind === "nexus" ? 132 : 118);
  if (structVis) {
    drawBar(s.x, by, bw, 11, s.hp / s.maxHp, hpBarColor(s.team, "structure"), now);   // 任務十八：我方塔/主堡綠 #22c55e、敵方紅 #ef4444
    drawStructureHpNumber(s.x, by + 5.5, s.hp);   // 任務三十一：塔/主堡剩餘血量數字（無刻度）
  }
  ctx.font = "800 14px 'PingFang TC','Microsoft JhengHei',sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(4,12,22,.65)";
  var label = TEAM[s.team].name + s.name + (structureInvulnerable(s) ? " 🛡️" : "");
  var tw = ctx.measureText(label).width;
  roundRect(s.x - tw / 2 - 7, by - 24, tw + 14, 20, 9); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(label, s.x, by - 9);
}
/* 任務二十六單位狀態繪製：奇諾比奧盾淡綠光環、睡眠 Zzz、中毒淡紫氣泡
   （英雄/小兵/野怪共用；yOff 為頭頂偏移） */
function drawUnitStatus(u, now, yOff) {
  if (G.time < (u.toadShieldUntil || 0) && (u.shield || 0) > 0) {
    ctx.strokeStyle = "rgba(134,239,172,.9)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(u.x, u.y + u.r * 0.8, u.r + 13 + Math.sin(now / 220) * 2, (u.r + 13) * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(134,239,172,.13)";
    ctx.beginPath(); ctx.ellipse(u.x, u.y + u.r * 0.8, u.r + 13, (u.r + 13) * 0.38, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (G.time < (u.poisonUntil || 0)) {
    for (var pi = 0; pi < 3; pi++) {
      var pa = now / 420 + pi * Math.PI * 2 / 3;
      var px2 = u.x + Math.cos(pa) * (u.r + 6);
      var py2 = u.y - 10 + Math.sin(pa) * 12 - ((now / 18 + pi * 13) % 16);
      ctx.fillStyle = pi % 2 ? "rgba(163,230,53,.75)" : "rgba(192,132,252,.8)";
      ctx.beginPath(); ctx.arc(px2, py2, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (G.time < (u.sheikArmorShredUntil || 0)) {
    ctx.save();
    ctx.strokeStyle = "rgba(232,121,249,.88)"; ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 5]); ctx.lineDashOffset = -now / 45;
    ctx.beginPath(); ctx.ellipse(u.x, u.y + u.r * 0.82, u.r + 10, (u.r + 10) * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  if (isSleeping(u)) {
    ctx.font = "900 19px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#c7d2fe";
    ctx.strokeStyle = "rgba(30,27,75,.85)"; ctx.lineWidth = 3.5;
    var zTxt = "😴 Zzz";
    ctx.strokeText(zTxt, u.x, u.y - yOff);
    ctx.fillText(zTxt, u.x, u.y - yOff);
  }
}
function drawMinion(m, now) {
  var col = TEAM[m.team];
  var bob = m.moving ? Math.abs(Math.sin(m.walkPhase)) * 3 : 0;
  ctx.fillStyle = "rgba(0,0,0,.26)";
  ctx.beginPath(); ctx.ellipse(m.x + 3, m.y + m.r * 0.85, m.r * 0.95, m.r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(m.x, m.y - bob);
  if (m.type === "caster") {
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.moveTo(0, -20); ctx.lineTo(15, 15); ctx.lineTo(-15, 15);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#f2c9a0";
    ctx.beginPath(); ctx.arc(0, -13, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.main;
    ctx.beginPath();
    ctx.moveTo(-10, -16); ctx.lineTo(0, -30); ctx.lineTo(10, -16);
    ctx.closePath(); ctx.fill();
    var ox = Math.cos(m.facing) * 17, oy = -6 + Math.sin(m.facing) * 10;
    ctx.shadowColor = col.main; ctx.shadowBlur = LOW_FX ? 0 : 12;
    ctx.fillStyle = col.light;
    ctx.beginPath(); ctx.arc(ox, oy, 6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  } else {
    var R = m.type === "siege" ? 25 : 16;
    ctx.fillStyle = col.dark;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(0, -R * 0.32, R * 0.72, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#f2c9a0";
    ctx.beginPath(); ctx.arc(0, -R * 0.18, R * 0.42, 0, Math.PI * 2); ctx.fill();
    // 盾與劍
    var fx = Math.cos(m.facing), fy = Math.sin(m.facing);
    ctx.fillStyle = "#a7b4c2";
    ctx.beginPath(); ctx.arc(fx * R * 0.95 - fy * 6, fy * R * 0.7 + fx * 6, R * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#e8eef4"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-fy * 10, fx * 8);
    ctx.lineTo(-fy * 10 + fx * (R + 11), fx * 8 + fy * (R + 11) - 5);
    ctx.stroke();
    if (m.type === "siege") {
      ctx.strokeStyle = "#e8eef4"; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(-14, -16, 9, Math.PI * 0.7, Math.PI * 1.7); ctx.stroke();
      ctx.beginPath(); ctx.arc(14, -16, 9, Math.PI * 1.3, Math.PI * 2.3); ctx.stroke();
    }
  }
  if (m.flash > 0) {
    var mfa = clamp(m.flash / 0.085, 0, 1);
    var mfg = ctx.createRadialGradient(0, -4, 1, 0, -4, m.r + 5);
    mfg.addColorStop(0, "rgba(255,255,255," + (mfa * 0.78).toFixed(3) + ")");
    mfg.addColorStop(0.65, "rgba(255,255,255," + (mfa * 0.38).toFixed(3) + ")");
    mfg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = mfg;
    ctx.beginPath(); ctx.arc(0, -4, m.r + 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = m.flashCrit ? "rgba(253,224,71," + (mfa * 0.95).toFixed(3) + ")" : "rgba(255,255,255," + (mfa * 0.92).toFixed(3) + ")";
    ctx.lineWidth = m.flashCrit ? 3.2 : 2.2;
    ctx.beginPath(); ctx.arc(0, -4, m.r + 2, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  var mBarW = m.type === "siege" ? 56 : 38;
  drawBar(m.x, m.y - m.r - 17, mBarW, 6, m.hp / m.maxHp, hpBarColor(m.team, "minion"), now);   // 任務十八：我方小兵綠 #16a34a、敵方紅 #dc2626
  if (m.shield > 0 && G.time < (m.shieldUntil || 0)) {   // 任務二十六碧姬 E 護盾段（對齊長方條）
    ctx.fillStyle = "rgba(187,247,208,.95)";
    var mbx = m.x - mBarW / 2;
    var mHpW = mBarW * clamp(m.hp / m.maxHp, 0, 1);
    var msw = Math.min(mBarW, mBarW * clamp(m.shield / Math.max(1, m.maxHp), 0, 1));
    var msx = (mHpW + msw <= mBarW) ? (mbx + mHpW) : (mbx + mBarW - msw);
    ctx.fillRect(msx, m.y - m.r - 17, msw, 6);
  }
  drawUnitStatus(m, now, m.r + 30);
}
function drawMonster(mon, now) {
  if (!mon) return;
  if (mon.isEpic && typeof drawEpicMonster === "function") { drawEpicMonster(mon, now); return; }
  var ct = mon.campType || "blue";
  var isSmall = ct === "small", isRed = ct === "red";
  if (!mon.alive) {
    var remain = Math.max(0, Math.ceil(mon.respawnAt - G.time));
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = isRed ? "#fca5a5" : (isSmall ? "#86efac" : "#93c5fd");
    ctx.lineWidth = isSmall ? 2.4 : 3;
    ctx.setLineDash([9, 8]);
    ctx.beginPath(); ctx.arc(mon.homeX, mon.homeY, isSmall ? 30 : 42, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = "900 " + (isSmall ? "14px" : "16px") + " 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(4,12,22,.72)";
    var pw = isSmall ? 104 : 122;
    roundRect(mon.homeX - pw / 2, mon.homeY - 15, pw, 28, 12); ctx.fill();
    ctx.fillStyle = isRed ? "#fecaca" : (isSmall ? "#bbf7d0" : "#bfdbfe");
    ctx.fillText((isRed ? "🔴 " : (isSmall ? "🌿 " : "🔵 ")) + remain + "s", mon.homeX, mon.homeY + 4);
    return;
  }

  var bob = mon.moving ? Math.abs(Math.sin(mon.walkPhase)) * 4 : Math.sin(now / 520 + mon.homeX) * 2;
  var fx = Math.cos(mon.facing), fy = Math.sin(mon.facing);

  if (isSmall) {
    // 小野怪：森林小樹妖精靈
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath(); ctx.ellipse(mon.x + 3, mon.y + 20, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(134,239,172,.65)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(mon.x, mon.y + 19, 25, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.save(); ctx.translate(mon.x, mon.y - bob);
    var sg = ctx.createRadialGradient(-6, -10, 3, 0, 0, 24);
    sg.addColorStop(0, "#86efac"); sg.addColorStop(0.55, "#22c55e"); sg.addColorStop(1, "#14532d");
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(187,247,208,.85)"; ctx.lineWidth = 2.2; ctx.stroke();
    // 頭頂嫩葉
    ctx.fillStyle = "#4ade80";
    ctx.beginPath(); ctx.ellipse(-7, -21, 8, 4.5, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(7, -21, 8, 4.5, 0.5, 0, Math.PI * 2); ctx.fill();
    // 雙眼
    ctx.fillStyle = "#fef08a";
    ctx.beginPath(); ctx.arc(fx * 7 - fy * 6, -4 + fy * 4 + fx * 3, 3.0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx * 7 + fy * 6, -4 + fy * 4 - fx * 3, 3.0, 0, Math.PI * 2); ctx.fill();
    if (G.time < mon.slowUntil) {
      ctx.fillStyle = "rgba(165,243,252,.4)";
      ctx.beginPath(); ctx.arc(0, -2, 23, 0, Math.PI * 2); ctx.fill();
    }
    if (mon.flash > 0) {
      ctx.fillStyle = "rgba(255,255,255," + (mon.flash * 3.4) + ")";
      ctx.beginPath(); ctx.arc(0, -2, 23, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (isStunned(mon)) { ctx.font = "20px sans-serif"; ctx.textAlign = "center"; ctx.fillText("💫", mon.x, mon.y - 48); }
    ctx.font = "900 13px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(4,12,22,.68)";
    roundRect(mon.x - 36, mon.y - 68, 72, 18, 8); ctx.fill();
    ctx.fillStyle = "#bbf7d0";
    ctx.fillText("🌿 小野怪", mon.x, mon.y - 54);
    drawBar(mon.x, mon.y - 44, 62, 8, mon.hp / mon.maxHp, hpBarColor(mon.team || "neutral", "monster"), now);
    drawUnitStatus(mon, now, 84);
    return;
  }

  // 藍／紅 Buff 石像魔像
  ctx.fillStyle = "rgba(0,0,0,.32)";
  ctx.beginPath(); ctx.ellipse(mon.x + 5, mon.y + 30, 38, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = isRed ? "rgba(248,113,113,.85)" : "rgba(96,165,250,.85)"; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(mon.x, mon.y + 28, 44 + Math.sin(now / 260) * 3, 15, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.save(); ctx.translate(mon.x, mon.y - bob);
  // 雙臂
  ctx.fillStyle = isRed ? "#572822" : "#475569";
  ctx.beginPath(); ctx.arc(-34, 6 + Math.sin(mon.walkPhase) * 3, 16, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(34, 6 - Math.sin(mon.walkPhase) * 3, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = isRed ? "#7c2d12" : "#64748b";
  ctx.beginPath(); ctx.arc(-34, 2 + Math.sin(mon.walkPhase) * 3, 11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(34, 2 - Math.sin(mon.walkPhase) * 3, 11, 0, Math.PI * 2); ctx.fill();
  // 身體
  var bg = ctx.createRadialGradient(-10, -18, 6, 0, 0, 42);
  if (isRed) {
    bg.addColorStop(0, "#fca5a5"); bg.addColorStop(0.5, "#dc2626"); bg.addColorStop(1, "#7f1d1d");
  } else {
    bg.addColorStop(0, "#93c5fd"); bg.addColorStop(0.5, "#3b6ea5"); bg.addColorStop(1, "#1e3a5f");
  }
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = isRed ? "rgba(254,202,202,.82)" : "rgba(191,219,254,.8)"; ctx.lineWidth = 3; ctx.stroke();
  // 背部晶角／熔岩角
  ctx.fillStyle = isRed ? "#f97316" : "#60a5fa";
  [[-16, -30, 20], [2, -40, 26], [18, -28, 17]].forEach(function (c) {
    ctx.beginPath();
    ctx.moveTo(c[0], c[1] - c[2]); ctx.lineTo(c[0] + 8, c[1] + 8); ctx.lineTo(c[0] - 8, c[1] + 8);
    ctx.closePath(); ctx.fill();
  });
  // 菱形核心
  var pulse = 1 + Math.sin(now / 300) * 0.12;
  ctx.save(); ctx.translate(0, 2); ctx.scale(pulse, pulse);
  ctx.shadowColor = isRed ? "#f97316" : "#60a5fa"; ctx.shadowBlur = LOW_FX ? 0 : 22;
  ctx.fillStyle = isRed ? "#fef08a" : "#dbeafe";
  ctx.beginPath();
  ctx.moveTo(0, -15); ctx.lineTo(10, 0); ctx.lineTo(0, 15); ctx.lineTo(-10, 0);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // 眼睛（朝向）
  ctx.fillStyle = isRed ? "#fef9c3" : "#eff6ff";
  ctx.beginPath(); ctx.arc(fx * 12 - fy * 9, -16 + fy * 6 + fx * 4, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(fx * 12 + fy * 9, -16 + fy * 6 - fx * 4, 4.2, 0, Math.PI * 2); ctx.fill();
  if (G.time < mon.slowUntil) {
    ctx.fillStyle = "rgba(165,243,252,.4)";
    ctx.beginPath(); ctx.arc(0, -4, 38, 0, Math.PI * 2); ctx.fill();
  }
  if (mon.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255," + (mon.flash * 3.4) + ")";
    ctx.beginPath(); ctx.arc(0, -4, 38, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (isStunned(mon)) {
    ctx.font = "24px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("💫", mon.x, mon.y - 66);
  }
  ctx.font = "900 15px 'PingFang TC','Microsoft JhengHei',sans-serif";
  ctx.textAlign = "center";
  var label = isRed ? "🔴 紅 Buff" : "🔵 藍 Buff";
  var tw = ctx.measureText(label).width;
  ctx.fillStyle = "rgba(4,12,22,.7)";
  roundRect(mon.x - tw / 2 - 8, mon.y - 96, tw + 16, 22, 10); ctx.fill();
  ctx.fillStyle = isRed ? "#fecaca" : "#bfdbfe";
  ctx.fillText(label, mon.x, mon.y - 80);
  drawBar(mon.x, mon.y - 68, 92, 10, mon.hp / mon.maxHp, hpBarColor(mon.team || "neutral", "monster"), now);
  drawUnitStatus(mon, now, 112);
}
/* ===== 任務五十：移除朝向光弧箭頭、配件微調、砲口錨點與火狐紅光劍子彈 ===== */
var HERO_SPRITES = {};
var HERO_SPRITE_MAX_DIM = 256;
var HERO_PROPS = {};
var HERO_PROP_MAX_DIM = 192;

// 可擴充配件映射設定：未來新增角色只需補設定與 assets/img/props/<file>
var HERO_PROPS_CONFIG = {
  fox: {
    front: { file: "fox_gun.png", w: 36, h: 24, attachX: 16, offsetY: 6, ax: 0.22, ay: 0.45, rotOffset: 0, motion: "recoil", muzzleX: 0.95, muzzleY: 0.24 },
    back:  { file: "fox_tail.png", w: 44, h: 21, attachX: -12, offsetY: 5, ax: 0.88, ay: 0.45, rotOffset: 0, swayAmp: 0.18 }
  },
  samus: {
    front: { file: "samus_cannon.png", w: 48, h: 24, attachX: 13, offsetY: 12, ax: 0.16, ay: 0.50, rotOffset: 0, motion: "recoil", muzzleX: 0.96, muzzleY: 0.50 }
  },
  peach: {
    front: { file: "peach_parasol.png", w: 48, h: 48, attachX: 8, offsetY: 14, ax: 0.32, ay: 0.78, rotOffset: 0.42, motion: "lunge", behindHead: true }
  },
  sheik: {
    front: { file: "sheik_hand.png", w: 44, h: 16, attachX: 8, offsetY: 17, ax: 0.15, ay: 0.52, rotOffset: 0, motion: "lunge" },
    back:  { file: "sheik_scarf.png", w: 50, h: 14, attachX: -16, offsetY: 2, ax: 0.90, ay: 0.48, rotOffset: 0, swayAmp: 0.22 }
  },
  kong: {
    front: { file: "kong_arm.png", w: 40, h: 21, attachX: 8, offsetY: 17, ax: 0.14, ay: 0.52, rotOffset: 0, motion: "lunge", tipX: 0.86, tipY: 0.48 }
  }
};

function bakeOffscreenImage(entry, maxDim, withFlash) {
  var img = entry.img;
  var iw = img ? (img.naturalWidth || img.width || 0) : 0;
  var ih = img ? (img.naturalHeight || img.height || 0) : 0;
  if (iw <= 0 || ih <= 0 || typeof document === "undefined") {
    entry.state = "error";
    entry.img = null;
    return;
  }
  var scale = Math.min(1, maxDim / Math.max(iw, ih));
  var cw = Math.max(1, Math.round(iw * scale));
  var ch = Math.max(1, Math.round(ih * scale));
  var c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  var cctx = c.getContext("2d");
  cctx.imageSmoothingEnabled = true;
  cctx.drawImage(img, 0, 0, cw, ch);

  if (withFlash) {
    var fc = document.createElement("canvas");
    fc.width = cw; fc.height = ch;
    var fctx = fc.getContext("2d");
    fctx.drawImage(c, 0, 0);
    fctx.globalCompositeOperation = "source-atop";
    fctx.fillStyle = "#ffffff";
    fctx.fillRect(0, 0, cw, ch);
    fctx.globalCompositeOperation = "source-over";
    entry.flashCanvas = fc;
  }

  entry.canvas = c;
  entry.w = cw;
  entry.h = ch;
  entry.state = "ready";
}

function getHeroSprite(archId) {
  if (!archId || typeof Image === "undefined") return null;
  var entry = HERO_SPRITES[archId];
  if (!entry) {
    entry = { state: "loading", img: null, canvas: null, flashCanvas: null, w: 0, h: 0 };
    HERO_SPRITES[archId] = entry;
    var img = new Image();
    entry.img = img;
    img.onload = function () { bakeOffscreenImage(entry, HERO_SPRITE_MAX_DIM, true); };
    img.onerror = function () { entry.state = "error"; entry.img = null; };
    img.src = "assets/img/heroes/" + archId + ".png";
  }
  return (entry.state === "ready" && entry.canvas) ? entry : null;
}

function getPropSprite(file) {
  if (!file || typeof Image === "undefined") return null;
  var entry = HERO_PROPS[file];
  if (!entry) {
    entry = { state: "loading", img: null, canvas: null, flashCanvas: null, w: 0, h: 0 };
    HERO_PROPS[file] = entry;
    var img = new Image();
    entry.img = img;
    img.onload = function () { bakeOffscreenImage(entry, HERO_PROP_MAX_DIM, true); };
    img.onerror = function () { entry.state = "error"; entry.img = null; };
    img.src = "assets/img/props/" + file;
  }
  return (entry.state === "ready" && entry.canvas) ? entry : null;
}

function heroWeaponAngle(h) {
  if (h && (h.atkFaceTimer || 0) > 0 && typeof h.atkFaceAngle === "number" && isFinite(h.atkFaceAngle))
    return h.atkFaceAngle;
  return h.facing;
}

function heroPropAngle(h, isBack) {
  if (!isBack && h.archetype === "samus") {
    return h.samusBeam ? h.samusBeam.angle
      : (h.samusChargingQ && h.samusChargeAngle != null ? h.samusChargeAngle : heroWeaponAngle(h));
  }
  return isBack ? h.facing : heroWeaponAngle(h);
}

function heroPropFlipY(h, angle) {
  var cf = Math.cos(angle);
  if (cf < -0.08) h.propFlipY = -1;
  else if (cf > 0.08) h.propFlipY = 1;
  return h.propFlipY || (cf < 0 ? -1 : 1);
}

function heroFaceFlipX(h) {
  var arch = ARCHETYPES[h.archetype];
  var baseDir = (arch && arch.faceDir) ? arch.faceDir : 0;   // 1=原圖朝右、-1=原圖朝左、0=不翻轉
  if (!baseDir) return 1;
  var cf = Math.cos(heroWeaponAngle(h));
  if (cf < -0.08) h._faceDirCur = -1;
  else if (cf > 0.08) h._faceDirCur = 1;
  var wantDir = h._faceDirCur || (cf < 0 ? -1 : 1);
  return wantDir === baseDir ? 1 : -1;
}

function heroPropMotion(h, propCfg, isBack, now, skipMotion) {
  if (isBack) {
    var sway = h.moving
      ? Math.sin(h.walkPhase * 1.15) * (propCfg.swayAmp || 0.18)
      : Math.sin(now / 420 + (h.team === "red" ? 1.7 : 0)) * 0.05;
    return { kick: 0, rot: (propCfg.rotOffset || 0) + sway };
  }
  if (skipMotion || (h.archetype === "samus" && h.samusBeam)) {
    return { kick: 0, rot: propCfg.rotOffset || 0 };
  }
  var aT = Math.max(h.atkAnim || 0, h.castAnim || 0);
  var pulse = aT > 0 ? Math.sin(clamp(aT / 0.24, 0, 1) * Math.PI) : 0;
  var kick = propCfg.motion === "recoil" ? -pulse * 6.5 : pulse * 9.0;
  var pitch = propCfg.motion === "recoil" ? -pulse * 0.10 : pulse * 0.12;
  return { kick: kick, rot: (propCfg.rotOffset || 0) + pitch };
}

function getHeroPropAnchorLocal(h, side, normX, normY, angleOverride, skipMotion) {
  var pset = HERO_PROPS_CONFIG[h.archetype];
  var cfg = pset && pset[side];
  var isBack = side === "back";
  var angle = (typeof angleOverride === "number" && isFinite(angleOverride))
    ? angleOverride : heroPropAngle(h, isBack);
  if (!cfg) {
    return { x: Math.cos(angle) * 30, y: -4 + Math.sin(angle) * 30, angle: angle, flipY: 1 };
  }
  var flipY = heroPropFlipY(h, angle);
  var m = heroPropMotion(h, cfg, isBack, 0, !!skipMotion);
  var px0 = (normX - cfg.ax) * cfg.w;
  var py0 = (normY - cfg.ay) * cfg.h;
  var cr = Math.cos(m.rot), sr = Math.sin(m.rot);
  var px1 = px0 * cr - py0 * sr + (cfg.attachX || 0) + m.kick;
  var py1 = px0 * sr + py0 * cr + (cfg.offsetY || 0);
  var py2 = py1 * flipY;
  var ca = Math.cos(angle), sa = Math.sin(angle);
  return { x: px1 * ca - py2 * sa, y: -4 + px1 * sa + py2 * ca, angle: angle, flipY: flipY };
}

function getSamusMuzzleWorld(h, angleOverride) {
  var pset = HERO_PROPS_CONFIG.samus;
  var cfg = pset && pset.front;
  var nx = (cfg && cfg.muzzleX != null) ? cfg.muzzleX : 0.96;
  var ny = (cfg && cfg.muzzleY != null) ? cfg.muzzleY : 0.50;
  var loc = getHeroPropAnchorLocal(h, "front", nx, ny, angleOverride, true);
  return { x: h.x + loc.x, y: h.y + loc.y, angle: loc.angle };
}

function getFoxMuzzleWorld(h, angleOverride) {
  var pset = HERO_PROPS_CONFIG.fox;
  var cfg = pset && pset.front;
  var nx = (cfg && cfg.muzzleX != null) ? cfg.muzzleX : 0.95;
  var ny = (cfg && cfg.muzzleY != null) ? cfg.muzzleY : 0.24;
  var loc = getHeroPropAnchorLocal(h, "front", nx, ny, angleOverride, true);
  return { x: h.x + loc.x, y: h.y + loc.y, angle: loc.angle };
}

function drawHeroProp(h, propCfg, isBack, now) {
  var psp = propCfg && propCfg.file ? getPropSprite(propCfg.file) : null;
  if (!psp) return;

  var angle = heroPropAngle(h, isBack);
  var flipY = heroPropFlipY(h, angle);
  var m = heroPropMotion(h, propCfg, isBack, now, false);

  ctx.save();
  ctx.translate(0, -4);
  ctx.rotate(angle);
  ctx.scale(1, flipY);
  ctx.translate((isBack ? (propCfg.attachX || -16) : (propCfg.attachX || 14)) + m.kick, propCfg.offsetY || 0);
  if (m.rot) ctx.rotate(m.rot);

  ctx.drawImage(psp.canvas, -propCfg.w * propCfg.ax, -propCfg.h * propCfg.ay, propCfg.w, propCfg.h);
  // 任務五十一：森喜鋼 Q 蓄滿或強化普攻待機時，手部配件週期性疊加形狀貼合的半透明白色閃爍遮罩
  if (!isBack && h.archetype === "kong" && psp.flashCanvas &&
      (h.kongChargedAtkReady || (h.kongChargingQ && h.kongChargeTime >= (h.kongMaxCharge || 1.4)))) {
    var blinkPhase = Math.sin(now / 85);
    if (blinkPhase > 0) {
      var prevA = ctx.globalAlpha;
      ctx.globalAlpha = prevA * (0.48 + 0.24 * blinkPhase);
      ctx.drawImage(psp.flashCanvas, -propCfg.w * propCfg.ax, -propCfg.h * propCfg.ay, propCfg.w, propCfg.h);
      ctx.globalAlpha = prevA;
    }
  }
  ctx.restore();
}

function drawHeroToken(h, sp, now) {
  var cy = -4;
  var tokenR = (h.archetype === "tank" || h.archetype === "kong") ? 27 : 25;
  var propsCfg = HERO_PROPS_CONFIG[h.archetype];

  // 1. 後配件（尾巴／圍巾，與標記 behindHead 的前配件如碧姬陽傘，繪製在頭像下層）
  if (propsCfg && propsCfg.back) drawHeroProp(h, propsCfg.back, true, now);
  if (propsCfg && propsCfg.front && propsCfg.front.behindHead) drawHeroProp(h, propsCfg.front, false, now);

  // 2. 頭像下方柔和陰影（敵我辨識由腳底陣營光環承擔）
  var sg = ctx.createRadialGradient(0, cy + tokenR + 1, 2, 0, cy + tokenR + 1, tokenR + 4);
  sg.addColorStop(0, "rgba(0,0,0,.35)");
  sg.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.ellipse(0, cy + tokenR + 1, tokenR + 2, 8, 0, 0, Math.PI * 2); ctx.fill();

  // 3. 去背頭像本體直出（無外圈圓框與朝向箭頭；僅設定 faceDir 的英雄如森喜鋼依面向水平鏡像，不影響血條與配件）
  var boxD = tokenR * 2.18;
  var sc = Math.min(boxD / sp.w, boxD / sp.h);
  var dw = sp.w * sc, dh = sp.h * sc;
  var faceFlipX = heroFaceFlipX(h);
  ctx.save();
  if (faceFlipX < 0) ctx.scale(-1, 1);
  ctx.drawImage(sp.canvas, -dw / 2, cy - dh / 2, dw, dh);

  if (h.flash > 0) {
    var hfa = clamp(h.flash / 0.085, 0, 1);
    if (sp.flashCanvas) {
      var prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * hfa * (h.flashCrit ? 0.90 : 0.78);
      ctx.drawImage(sp.flashCanvas, -dw / 2, cy - dh / 2, dw, dh);
      ctx.globalAlpha = prevAlpha;
    }
  }
  ctx.restore();

  if (h.flash > 0 && h.flashCrit) {
    var hfaCrit = clamp(h.flash / 0.085, 0, 1);
    var cg = ctx.createRadialGradient(0, cy, tokenR * 0.5, 0, cy, tokenR + 12);
    cg.addColorStop(0, "rgba(253,224,71," + (hfaCrit * 0.42).toFixed(3) + ")");
    cg.addColorStop(1, "rgba(253,224,71,0)");
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(0, cy, tokenR + 12, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(253,224,71," + (hfaCrit * 0.96).toFixed(3) + ")";
    ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.arc(0, cy, tokenR + 2, 0, Math.PI * 2); ctx.stroke();
  }

  // 4. 前配件（槍／臂砲／手／拳頭，繪製在頭像上層；behindHead 已於上步驟繪製）
  if (propsCfg && propsCfg.front && !propsCfg.front.behindHead) drawHeroProp(h, propsCfg.front, false, now);

  // 5. 頭像與前配件最上層技能特效（森喜鋼 E 前搖鐵槌、薩姆斯 Q 蓄能球/砲口光；森喜鋼 Q 閃白已整合至手部配件）
  if (h.archetype === "kong") {
    if (h.kongWindup) {
      var wp2 = clamp(h.kongWindup.t / h.kongWindup.dur, 0, 1);
      ctx.font = Math.round(30 + wp2 * 14) + "px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("🔨", Math.cos(h.facing) * 10, -34 - wp2 * 12);
    }
  } else if (h.archetype === "samus") {
    var scfg = propsCfg && propsCfg.front;
    var cannonAng = heroPropAngle(h, false);
    var mz = getHeroPropAnchorLocal(h, "front", (scfg && scfg.muzzleX) || 0.96, (scfg && scfg.muzzleY) || 0.50, cannonAng, !!h.samusBeam);
    var chargeRatio = h.samusChargingQ ? clamp(h.samusChargeTime / (h.samusMaxCharge || 1.25), 0, 1) : 0;
    if (h.samusChargingQ || h.samusBeam || (h.samusEmpoweredAtk && G.time < (h.samusEmpoweredUntil || 0))) {
      var glowR = h.samusChargingQ
        ? (6 + 16 * chargeRatio)
        : (h.samusBeam ? 13 : (9.5 + Math.sin(now / 100) * 2));
      var mg = ctx.createRadialGradient(mz.x, mz.y, 1, mz.x, mz.y, glowR + 10);
      mg.addColorStop(0, "rgba(255,255,255,.95)");
      mg.addColorStop(0.45, "rgba(56,189,248,.88)");
      mg.addColorStop(1, "rgba(56,189,248,0)");
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(mz.x, mz.y, glowR + 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath(); ctx.arc(mz.x, mz.y, glowR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(mz.x, mz.y, glowR * 0.46, 0, Math.PI * 2); ctx.fill();
      if (h.samusChargingQ && chargeRatio >= 1) {
        ctx.strokeStyle = Math.sin(now / 70) > 0 ? "#ffffff" : "#7dd3fc";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(mz.x, mz.y, glowR + 6 + Math.sin(now / 70) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}

function drawFourPointStar(x, y, outerR, innerR, rot) {
  ctx.beginPath();
  for (var i = 0; i < 8; i++) {
    var a = rot + i * Math.PI / 4;
    var r = (i % 2 === 0) ? outerR : innerR;
    var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawMageBody(h, col, now) {
  var isRed = h.team === "red";
  var robeMain = isRed ? "#be123c" : "#2563eb";
  var robeDark = isRed ? "#4c0519" : "#1e3a8a";
  var robeLight = isRed ? "#fb7185" : "#60a5fa";
  var trim = isRed ? "#fecdd3" : "#e0f2fe";
  var gold = isRed ? "#fbbf24" : "#fde047";
  var hairMain = isRed ? "#3b0764" : "#1e1b4b";
  var hairHi = isRed ? "#a855f7" : "#60a5fa";
  var starGlow = isRed ? "#fb7185" : "#93c5fd";
  var fx = Math.cos(h.facing), fy = Math.sin(h.facing);
  var wAng = (h.atkAnim > 0 && typeof h.atkAnimAngle === "number") ? h.atkAnimAngle : h.facing;
  var wfx = Math.cos(wAng), wfy = Math.sin(wAng);
  var swing = h.atkAnim > 0 ? Math.sin(Math.min(1, h.atkAnim / 0.24) * Math.PI) : 0;
  var castActive = swing > 0.1 || (h.castLockTimer || 0) > 0;
  var tSec = (now || 0) * 0.001;
  var swayAmt = h.moving ? 4.8 : 1.6;
  var swayPhase = h.moving ? (h.walkPhase || tSec * 4.5) : (tSec * 2.3 + (isRed ? 1.8 : 0));
  var sway = Math.sin(swayPhase) * swayAmt;

  // 1. 腳下微光旋轉細環＋4 顆旋轉微星點
  ctx.save();
  ctx.translate(0, 14);
  ctx.strokeStyle = isRed ? "rgba(254,205,211,.42)" : "rgba(224,242,254,.42)";
  ctx.lineWidth = 1.6;
  ctx.setLineDash([10, 7]);
  ctx.lineDashOffset = -tSec * 24;
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 11, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = gold;
  for (var si = 0; si < 4; si++) {
    var sa = tSec * 1.4 + si * Math.PI / 2;
    ctx.beginPath(); ctx.arc(Math.cos(sa) * 26, Math.sin(sa) * 11, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // 2. 背後隨移動微擺的披風尾擺與飄逸長髮
  ctx.fillStyle = robeDark;
  ctx.strokeStyle = trim; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-fx * 5 - fy * 14, -fy * 5 + fx * 14 - 4);
  ctx.quadraticCurveTo(-fx * 22 - fy * (12 + sway * 0.6), -fy * 22 + fx * (12 + sway * 0.6) + 10,
    -fx * 35 - fy * sway, -fy * 35 + fx * sway + 17);
  ctx.quadraticCurveTo(-fx * 22 + fy * (12 - sway * 0.6), -fy * 22 - fx * (12 - sway * 0.6) + 10,
    -fx * 5 + fy * 14, -fy * 5 - fx * 14 - 4);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  ctx.fillStyle = hairMain;
  ctx.beginPath();
  ctx.moveTo(-fy * 10, fx * 10 - 10);
  ctx.quadraticCurveTo(-fx * 18 - fy * (11 + sway * 0.9), -fy * 18 + fx * (11 + sway * 0.9) + 6,
    -fx * 28 - fy * (sway * 1.15), -fy * 28 + fx * (sway * 1.15) + 11);
  ctx.quadraticCurveTo(-fx * 18 + fy * (11 - sway * 0.9), -fy * 18 - fx * (11 - sway * 0.9) + 6,
    fy * 10, -fx * 10 - 10);
  ctx.closePath(); ctx.fill();

  // 3. 纖細法袍身形與金色星徽領口
  var skirtG = ctx.createLinearGradient(0, -4, 0, 26);
  skirtG.addColorStop(0, robeMain); skirtG.addColorStop(1, robeDark);
  ctx.fillStyle = skirtG;
  ctx.strokeStyle = trim; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-11, -3); ctx.lineTo(11, -3);
  ctx.quadraticCurveTo(18, 12, 20, 24);
  ctx.quadraticCurveTo(0, 29, -20, 24);
  ctx.quadraticCurveTo(-18, 12, -11, -3);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  // 下襬細金紋
  ctx.strokeStyle = gold; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-16, 20); ctx.quadraticCurveTo(0, 25, 16, 20); ctx.stroke();

  var bodyG = ctx.createRadialGradient(-5, -10, 3, 0, 0, 20);
  bodyG.addColorStop(0, robeLight); bodyG.addColorStop(0.55, robeMain); bodyG.addColorStop(1, robeDark);
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.arc(0, 0, 17.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = trim; ctx.lineWidth = 2; ctx.stroke();

  // 肩部白銀披肩與胸前金色星徽領口
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(-14, -4); ctx.quadraticCurveTo(0, 7, 14, -4);
  ctx.quadraticCurveTo(0, 1, -14, -4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = gold;
  drawFourPointStar(0, 3, 5.5, 2.0, 0);
  ctx.fill();

  // 4. 頭部與細金星芒冠
  ctx.fillStyle = "#fce0c8";
  ctx.beginPath(); ctx.arc(fx * 3.5, -12 + fy * 2.5, 10.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hairMain;
  ctx.beginPath(); ctx.arc(fx * 2.5, -14.5 + fy * 1.5, 11.2, Math.PI * 0.85, Math.PI * 2.15); ctx.fill();
  // 側髮瀏海
  ctx.beginPath(); ctx.ellipse(fx * 2.5 - 9, -9 + fy * 2, 3.6, 8.5, 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(fx * 2.5 + 9, -9 + fy * 2, 3.6, 8.5, -0.18, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = hairHi; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(fx * 2.5, -14.5 + fy * 1.5, 8.5, Math.PI * 1.15, Math.PI * 1.78); ctx.stroke();

  // 細金星芒冠
  var crX = fx * 2.5, crY = -23 + fy * 1.5;
  ctx.strokeStyle = gold; ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(crX - 9, crY + 2); ctx.lineTo(crX - 5, crY - 3);
  ctx.lineTo(crX, crY + 1); ctx.lineTo(crX + 5, crY - 3); ctx.lineTo(crX + 9, crY + 2);
  ctx.stroke();
  ctx.shadowColor = gold; ctx.shadowBlur = LOW_FX ? 0 : 8;
  ctx.fillStyle = "#fff";
  drawFourPointStar(crX, crY - 3.5, 5.2, 1.8, 0);
  ctx.fill();
  ctx.shadowBlur = 0;

  // 5. 右側懸浮星芒法杖（頂端旋轉四芒星結晶，施法時增亮）
  var staffFloat = Math.sin(tSec * 3.8 + (isRed ? 1.5 : 0)) * 2.5;
  var staffAng = wAng + 0.30 - swing * 0.65;
  var shx = wfy * 16 + wfx * (swing * 9), shy = -wfx * 16 - 4 + wfy * (swing * 9) + staffFloat;
  var stX0 = shx - Math.cos(staffAng) * 14, stY0 = shy - Math.sin(staffAng) * 14;
  var stX1 = shx + Math.cos(staffAng) * 32, stY1 = shy + Math.sin(staffAng) * 32;
  ctx.strokeStyle = gold; ctx.lineWidth = 3.6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(stX0, stY0); ctx.lineTo(stX1, stY1); ctx.stroke();
  ctx.strokeStyle = trim; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(stX0, stY0); ctx.lineTo(stX1, stY1); ctx.stroke();

  var orbX = shx + Math.cos(staffAng) * 38, orbY = shy + Math.sin(staffAng) * 38;
  var starR = (castActive ? 11.5 : 8.5) + swing * 2.5;
  ctx.strokeStyle = gold; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(orbX, orbY, 7.5, staffAng + 0.9, staffAng + Math.PI * 2 - 0.9); ctx.stroke();
  ctx.shadowColor = castActive ? "#fff" : starGlow;
  ctx.shadowBlur = LOW_FX ? 0 : (castActive ? 24 : 13);
  ctx.fillStyle = castActive ? "#ffffff" : trim;
  drawFourPointStar(orbX, orbY, starR, starR * 0.36, tSec * (castActive ? 4.2 : 1.9));
  ctx.fill();
  ctx.fillStyle = gold;
  ctx.beginPath(); ctx.arc(orbX, orbY, 2.8 + (castActive ? 1.0 : 0), 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
}

function drawTankBody(h, col, now) {
  var isRed = h.team === "red";
  var armorMain = isRed ? "#3f3f46" : "#475569";
  var armorDark = isRed ? "#18181b" : "#1e293b";
  var armorLight = isRed ? "#71717a" : "#94a3b8";
  var brass = isRed ? "#b45309" : "#d97706";
  var brassHi = isRed ? "#f59e0b" : "#fbbf24";
  var coreCol = isRed ? "#fb7185" : "#38bdf8";
  var fx = Math.cos(h.facing), fy = Math.sin(h.facing);
  var wAng = (h.atkAnim > 0 && typeof h.atkAnimAngle === "number") ? h.atkAnimAngle : h.facing;
  var wfx = Math.cos(wAng), wfy = Math.sin(wAng);
  var swing = h.atkAnim > 0 ? Math.sin(Math.min(1, h.atkAnim / 0.24) * Math.PI) : 0;
  var gTime = (typeof G !== "undefined" && G) ? (G.time || 0) : 0;
  var isOverclock = (gTime < (h.speedBuffUntil || 0)) || ((h.shield || 0) > 0 && gTime < (h.shieldUntil || 0));
  var tSec = (now || 0) * 0.001;

  // 1. 雙層重裝肩甲（先畫底層，與軀幹銜接）
  var lShX = -fy * 22, lShY = fx * 22 - 4;
  var rShX = fy * 22, rShY = -fx * 22 - 4;
  [[lShX, lShY], [rShX, rShY]].forEach(function (sp) {
    ctx.fillStyle = armorMain;
    ctx.strokeStyle = armorDark; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(sp[0], sp[1], 12.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = brass;
    ctx.beginPath(); ctx.arc(sp[0], sp[1], 8.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = brassHi;
    ctx.beginPath(); ctx.arc(sp[0] - 2, sp[1] - 2, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(sp[0] + 2.6, sp[1] + 2.2, 1.8, 0, Math.PI * 2); ctx.fill();
  });

  // 2. 寬厚方正圓角機甲軀幹＋黃銅裝甲板
  var torsoG = ctx.createLinearGradient(-22, -16, 22, 22);
  torsoG.addColorStop(0, armorLight); torsoG.addColorStop(0.45, armorMain); torsoG.addColorStop(1, armorDark);
  ctx.fillStyle = torsoG;
  ctx.strokeStyle = brass; ctx.lineWidth = 2.8;
  roundRect(-24, -15, 48, 36, 12); ctx.fill(); ctx.stroke();

  // 黃銅腰帶與側裝甲肋條
  ctx.fillStyle = brass;
  roundRect(-21, 11, 42, 7, 3); ctx.fill();
  ctx.fillStyle = armorDark;
  roundRect(-16, -6, 32, 16, 6); ctx.fill();

  // 3. 胸口發光能量核心（開 W 或有護盾時脈動＋細電弧）
  var pulse = isOverclock ? (1 + Math.sin(tSec * 14) * 0.22) : 1;
  ctx.shadowColor = coreCol;
  ctx.shadowBlur = LOW_FX ? 0 : (isOverclock ? 20 : 10);
  ctx.fillStyle = coreCol;
  ctx.beginPath(); ctx.arc(0, 2, 7.6 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(0, 2, 3.2 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;

  if (isOverclock && !LOW_FX) {
    ctx.strokeStyle = isRed ? "#fecdd3" : "#bae6fd";
    ctx.lineWidth = 1.6;
    for (var ai = 0; ai < 3; ai++) {
      var a0 = tSec * 9 + ai * (Math.PI * 2 / 3);
      var ax1 = Math.cos(a0) * 11, ay1 = 2 + Math.sin(a0) * 9;
      var axm = Math.cos(a0 + 0.45) * 15, aym = 2 + Math.sin(a0 + 0.45) * 12;
      var ax2 = Math.cos(a0 + 0.9) * 10, ay2 = 2 + Math.sin(a0 + 0.9) * 8;
      ctx.beginPath(); ctx.moveTo(ax1, ay1); ctx.lineTo(axm, aym); ctx.lineTo(ax2, ay2); ctx.stroke();
    }
  }

  // 4. 方正裝甲頭盔與面罩發光單眼
  ctx.fillStyle = armorMain;
  ctx.strokeStyle = armorDark; ctx.lineWidth = 2.2;
  roundRect(fx * 2 - 14, -29 + fy * 2, 28, 19, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = brass;
  roundRect(fx * 2 - 5, -33 + fy * 2, 10, 5, 2); ctx.fill();
  ctx.fillStyle = "#0f172a";
  roundRect(fx * 3 - 10, -24 + fy * 2.5, 20, 9, 3); ctx.fill();
  // 發光單眼
  ctx.shadowColor = coreCol; ctx.shadowBlur = LOW_FX ? 0 : 12;
  ctx.fillStyle = coreCol;
  ctx.beginPath(); ctx.arc(fx * 5.5, -19.5 + fy * 3, 3.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(fx * 5.5 - 0.8, -20.2 + fy * 3, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;

  // 5. 左手重裝拳套（厚實圓角鋼灰＋黃銅指節護板）
  var lArmAng = wAng - 0.45;
  var lExt = swing * 12;
  var lx = -wfy * 22 + wfx * (8 + lExt), ly = wfx * 22 + wfy * (8 + lExt) - 2;
  ctx.save();
  ctx.translate(lx, ly); ctx.rotate(lArmAng);
  ctx.fillStyle = armorMain; ctx.strokeStyle = armorDark; ctx.lineWidth = 2.4;
  roundRect(-10, -10, 21, 20, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = brass;
  roundRect(4, -8, 6, 16, 2.5); ctx.fill();
  ctx.fillStyle = brassHi;
  [-5, 0, 5].forEach(function (ky) {
    ctx.beginPath(); ctx.arc(9, ky, 1.6, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();

  // 6. 右手液壓三爪飛爪（Q 出鉤飛行期間隱藏爪頭、留中空發射口銜接鎖鏈）
  var rx = wfy * 22 + wfx * 10, ry = -wfx * 22 + wfy * 10 - 2;
  ctx.save();
  ctx.translate(rx, ry); ctx.rotate(wAng);
  // 液壓發射臂
  ctx.fillStyle = armorDark; ctx.strokeStyle = brass; ctx.lineWidth = 2;
  roundRect(-8, -7.5, 22, 15, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = armorLight;
  roundRect(-2, -3.5, 11, 7, 2); ctx.fill();
  if (h.brickHookActive) {
    // 出鉤期間：中空發射口微光
    ctx.fillStyle = "#09090b";
    ctx.beginPath(); ctx.ellipse(14, 0, 3.6, 6.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = coreCol; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(14, 0, 3.6, 6.2, 0, 0, Math.PI * 2); ctx.stroke();
  } else {
    // 收爪狀態：三爪飛爪爪頭
    ctx.fillStyle = brassHi; ctx.strokeStyle = armorDark; ctx.lineWidth = 1.8;
    // 中爪
    ctx.beginPath();
    ctx.moveTo(13, -3.5); ctx.lineTo(27, 0); ctx.lineTo(13, 3.5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 上爪
    ctx.beginPath();
    ctx.moveTo(12, -5.5); ctx.lineTo(21, -13); ctx.lineTo(24, -8.5); ctx.lineTo(16, -4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 下爪
    ctx.beginPath();
    ctx.moveTo(12, 5.5); ctx.lineTo(21, 13); ctx.lineTo(24, 8.5); ctx.lineTo(16, 4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function drawHeroVectorBody(h, col, now) {
  if (h.archetype === "mage") { drawMageBody(h, col, now); return; }
  if (h.archetype === "tank") { drawTankBody(h, col, now); return; }
  var fx = Math.cos(h.facing), fy = Math.sin(h.facing);
  // 披風（刺客深紫暗影，隊伍辨識靠腳下圈與名條）
  ctx.fillStyle = h.archetype === "assassin" ? "#2e1065"
    : (h.archetype === "kong" ? "#3b2412" : (h.archetype === "peach" ? "#be185d" : (h.archetype === "samus" ? "#7c2d12" : (h.archetype === "fox" ? "#9a3412" : (h.archetype === "sheik" ? "#4c1d95" : col.dark)))));
  ctx.beginPath();
  ctx.moveTo(-fx * 6 - fy * 15, -fy * 6 + fx * 15 - 4);
  ctx.lineTo(-fx * 34, -fy * 34 + 16);
  ctx.lineTo(-fx * 6 + fy * 15, -fy * 6 - fx * 15 - 4);
  ctx.closePath(); ctx.fill();
  if (h.archetype === "fox") {
    // 蓬鬆狐尾（任務三十三修抖動）：舊版 sin(now/260 + h.x) 相位隨走路
    // 座標以約 250 rad/s 狂轉造成超快抖動；改戰局時間低頻正弦
    // 4.0 rad/s（約 0.64Hz）、擺幅 5px、相位僅依隊伍固定偏移，
    // 站立/走動/W 殘影/LOW_FX 皆平滑不綁幀率與速度
    var tailSway = Math.sin(G.time * 4.0 + (h.team === "red" ? 2.1 : 0)) * 5;
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.ellipse(-fx * 30 - fy * tailSway, -fy * 30 + fx * tailSway + 10,
      20, 11, h.facing + Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff7ed";
    ctx.beginPath();
    ctx.ellipse(-fx * 44 - fy * tailSway, -fy * 44 + fx * tailSway + 12,
      10, 7, h.facing + Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // 身體（坦克最大、法師較纖細）
  var bodyR = h.archetype === "tank" ? 27 : (h.archetype === "kong" ? 26 : (h.archetype === "mage" ? 21 : (h.archetype === "assassin" ? 22 : 23)));
  var bodyG = ctx.createRadialGradient(-7, -14, 4, 0, 0, bodyR + 4);
  if (h.archetype === "assassin") {
    bodyG.addColorStop(0, "#c4b5fd"); bodyG.addColorStop(0.45, "#7c3aed"); bodyG.addColorStop(1, "#2e1065");
  } else if (h.archetype === "kong") {
    // 任務十：棕/深棕厚實輪廓（隊伍辨識靠腳下圈/名條/描邊）
    bodyG.addColorStop(0, "#d6a05a"); bodyG.addColorStop(0.45, "#8a5a2b"); bodyG.addColorStop(1, "#4a2f16");
  } else if (h.archetype === "peach") {
    // 任務二十六碧姬公主：粉紅 #f472b6 禮服＋金邊描邊（隊伍辨識靠腳下圈/名條）
    bodyG.addColorStop(0, "#fbcfe8"); bodyG.addColorStop(0.45, "#f472b6"); bodyG.addColorStop(1, "#be185d");
  } else if (h.archetype === "samus") {
    // 任務二十八薩姆斯：橘金 #f97316 裝甲＋能量青 #38bdf8 描邊（隊伍辨識靠腳下圈/名條）
    bodyG.addColorStop(0, "#fed7aa"); bodyG.addColorStop(0.45, "#f97316"); bodyG.addColorStop(1, "#9a3412");
  } else if (h.archetype === "fox") {
    // 任務三十二火狐：烈焰橘 #fb923c 飛行夾克＋星際青 #38bdf8 描邊
    bodyG.addColorStop(0, "#ffedd5"); bodyG.addColorStop(0.45, "#fb923c"); bodyG.addColorStop(1, "#9a3412");
  } else if (h.archetype === "sheik") {
    // 任務三十三希克：暗影紫 #a855f7 忍裝＋翠青 #2dd4bf 描邊
    bodyG.addColorStop(0, "#e9d5ff"); bodyG.addColorStop(0.45, "#a855f7"); bodyG.addColorStop(1, "#581c87");
  } else {
    bodyG.addColorStop(0, col.light); bodyG.addColorStop(0.45, col.main); bodyG.addColorStop(1, col.dark);
  }
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.arc(0, 0, bodyR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = h.archetype === "peach" ? "#fde047"
    : ((h.archetype === "samus" || h.archetype === "fox") ? "#38bdf8"
    : (h.archetype === "sheik" ? "#2dd4bf"
    : ((h.archetype === "assassin" || h.archetype === "kong") ? col.main : "rgba(255,255,255,.75)")));
  ctx.lineWidth = 2.5; ctx.stroke();
  if (h.archetype === "mage") {
    // 法袍下襬 + 星紋
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.moveTo(-17, 8); ctx.lineTo(17, 8); ctx.lineTo(23, 27); ctx.lineTo(-23, 27);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fde68a";
    [[-9, 16], [7, 20], [0, 11]].forEach(function (p) {
      ctx.beginPath(); ctx.arc(p[0], p[1], 2.4, 0, Math.PI * 2); ctx.fill();
    });
  }
  if (h.archetype === "peach") {
    // 粉紅蓬裙下襬＋金色裙邊
    ctx.fillStyle = "#ec4899";
    ctx.beginPath();
    ctx.moveTo(-15, 6); ctx.lineTo(15, 6); ctx.lineTo(26, 28); ctx.lineTo(-26, 28);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#fde047"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-26, 28); ctx.lineTo(26, 28); ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.beginPath(); ctx.arc(0, 8, 4.5, 0, Math.PI * 2); ctx.fill();   // 胸前金寶石
  }
  if (h.archetype === "samus") {
    // 圓形肩甲＋胸前青色能量核心
    ctx.fillStyle = "#ea580c";
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 8, 11, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fy * 20, -fx * 20 - 8, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#7c2d12"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 8, 11, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(fy * 20, -fx * 20 - 8, 11, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 12;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(0, 2, 6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(-1.5, 0.5, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  if (h.archetype === "fox") {
    // 青色飛行夾克拉鍊＋胸前星際徽章
    ctx.strokeStyle = "#0ea5e9"; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, 18); ctx.stroke();
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 10;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(9, 2, 5, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(9, 2, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  if (h.archetype === "sheik") {
    // 翠青腰帶＋胸前菱形影針徽記
    ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-15, 12); ctx.lineTo(15, 12); ctx.stroke();
    ctx.shadowColor = "#2dd4bf"; ctx.shadowBlur = LOW_FX ? 0 : 10;
    ctx.fillStyle = "#2dd4bf";
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(6, 2); ctx.lineTo(0, 10); ctx.lineTo(-6, 2);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(0, 2, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  if (h.archetype === "melee" || h.archetype === "tank" || h.archetype === "kong") {
    ctx.fillStyle = h.archetype === "kong" ? "#5b3a1e" : "#c3cedb";
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 8, 10, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fy * 20, -fx * 20 - 8, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.dark;
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 8, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fy * 20, -fx * 20 - 8, 5.5, 0, Math.PI * 2); ctx.fill();
  }
  // 頭與帽子/頭盔（依角色）
  ctx.fillStyle = "#f6cf9f";
  ctx.beginPath(); ctx.arc(fx * 4, -11 + fy * 3, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col.dark;
  if (h.archetype === "mage") {
    // 尖頂法師帽 + 帽簷
    ctx.beginPath(); ctx.ellipse(fx * 2, -17, 17, 5.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 11, -17); ctx.lineTo(fx * 2 + 5, -44); ctx.lineTo(fx * 2 + 12, -17);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fde68a";
    ctx.beginPath(); ctx.arc(fx * 2 + 5, -44, 3.6, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "tank") {
    // 鋼盔 + 雙角
    ctx.fillStyle = "#a7b4c2";
    ctx.beginPath(); ctx.arc(fx * 3, -13 + fy * 2, 13, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    ctx.fillRect(fx * 3 - 13, -16, 26, 5);
    ctx.strokeStyle = "#e8eef4"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-12, -20); ctx.quadraticCurveTo(-22, -26, -20, -36); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(12, -20); ctx.quadraticCurveTo(22, -26, 20, -36); ctx.stroke();
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(fx * 3, -24, 4.5, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "kong") {
    // 任務十：猩猩頭——深棕毛髮 + tan 口鼻 + 眉脊
    ctx.fillStyle = "#4a2f16";
    ctx.beginPath(); ctx.arc(fx * 3, -13 + fy * 2, 13.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#d9b380";
    ctx.beginPath(); ctx.ellipse(fx * 6, -7 + fy * 3, 8.5, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3b2412";
    ctx.beginPath(); ctx.ellipse(fx * 5, -16 + fy * 2, 10, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(fx * 3, -25, 4.5, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "peach") {
    // 金髮＋金色皇冠（粉寶石）
    ctx.fillStyle = "#fde68a";
    ctx.beginPath(); ctx.arc(fx * 2, -14 + fy * 2, 13, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-13, -2, 6, 13, 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, -2, 6, 13, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#facc15";
    ctx.strokeStyle = "#b45309"; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 11, -24); ctx.lineTo(fx * 2 - 11, -34); ctx.lineTo(fx * 2 - 5, -27);
    ctx.lineTo(fx * 2, -38); ctx.lineTo(fx * 2 + 5, -27); ctx.lineTo(fx * 2 + 11, -34);
    ctx.lineTo(fx * 2 + 11, -24);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#f472b6";
    ctx.beginPath(); ctx.arc(fx * 2, -29, 3.6, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "samus") {
    // 橘色頭盔＋青色面甲（T 字光帶）
    ctx.fillStyle = "#ea580c";
    ctx.beginPath(); ctx.arc(fx * 3, -13 + fy * 2, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#7c2d12"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(fx * 3, -13 + fy * 2, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 10;
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(fx * 4 - 8, -15 + fy * 3, 16, 4.5);
    ctx.fillRect(fx * 4 - 2.2, -15 + fy * 3, 4.5, 11);
    ctx.shadowBlur = 0;
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(fx * 3, -26, 4, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "fox") {
    // 狐耳（橘外耳＋青內耳）＋白色口鼻＋青色飛行護目鏡帶
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 13, -18); ctx.lineTo(fx * 2 - 16, -38); ctx.lineTo(fx * 2 - 3, -25);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 + 13, -18); ctx.lineTo(fx * 2 + 16, -38); ctx.lineTo(fx * 2 + 3, -25);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 11, -21); ctx.lineTo(fx * 2 - 13, -33); ctx.lineTo(fx * 2 - 5, -24);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 + 11, -21); ctx.lineTo(fx * 2 + 13, -33); ctx.lineTo(fx * 2 + 5, -24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fb923c";
    ctx.beginPath(); ctx.arc(fx * 3, -13 + fy * 2, 12.5, Math.PI * 0.92, Math.PI * 2.08); ctx.fill();
    ctx.fillStyle = "#fff7ed";
    ctx.beginPath(); ctx.ellipse(fx * 6, -6 + fy * 3, 8, 5.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0ea5e9";
    ctx.fillRect(fx * 3 - 11, -17 + fy * 2, 22, 4);
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(fx * 3, -25, 4, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "sheik") {
    // 紫色頭巾＋翠青額帶＋白色面罩（僅露眼帶）
    ctx.fillStyle = "#7e22ce";
    ctx.beginPath(); ctx.arc(fx * 2, -13 + fy * 2, 13.5, Math.PI * 0.85, Math.PI * 2.15); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 13, -14); ctx.lineTo(fx * 2 - 2, -34); ctx.lineTo(fx * 2 + 13, -14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#2dd4bf";
    ctx.fillRect(fx * 3 - 11, -18 + fy * 2, 22, 4.5);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(fx * 4 - 9, -8 + fy * 3, 18, 7.5);
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(fx * 3, -26, 4, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "assassin") {
    // 深紫兜帽 + 面罩
    ctx.fillStyle = "#2e1065";
    ctx.beginPath(); ctx.arc(fx * 2, -13 + fy * 2, 13.5, Math.PI * 0.85, Math.PI * 2.15); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 13, -14); ctx.lineTo(fx * 2 - 2, -33); ctx.lineTo(fx * 2 + 13, -14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#4c1d95";
    ctx.fillRect(fx * 4 - 9, -9 + fy * 3, 18, 7);
  } else {
    ctx.beginPath(); ctx.arc(fx * 2, -14 + fy * 2, 12.5, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx * 2 - 12, -15); ctx.lineTo(fx * 2, -30); ctx.lineTo(fx * 2 + 12, -15);
    ctx.closePath(); ctx.fill();
  }
  // 武器（遠程：弓/法杖/傘/腕砲/雷射槍於普攻拉打時短暫朝向 atkFaceAngle；近戰：劍與盾），普攻時有揮擊/拉弓動畫
  var wAng = heroWeaponAngle(h), wfx = Math.cos(wAng), wfy = Math.sin(wAng);
  var wx = wfx * 24, wy = -4 + wfy * 18;
  var swing = h.atkAnim > 0 ? Math.sin((0.26 - h.atkAnim) / 0.26 * Math.PI) : 0;
  if (h.archetype === "ranged") {
    var pull = swing * 7;
    ctx.strokeStyle = "#8a5a2b"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(wx + wfx * pull * 0.4, wy + wfy * pull * 0.4, 18, wAng - 1.15, wAng + 1.15);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.6;
    var a1 = wAng - 1.15, a2 = wAng + 1.15;
    ctx.beginPath();
    ctx.moveTo(wx + Math.cos(a1) * 18, wy + Math.sin(a1) * 18);
    ctx.lineTo(wx - wfx * pull, wy - wfy * pull);
    ctx.lineTo(wx + Math.cos(a2) * 18, wy + Math.sin(a2) * 18);
    ctx.stroke();
    if (swing > 0.25) {
      ctx.strokeStyle = col.light; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wx - wfx * pull, wy - wfy * pull);
      ctx.lineTo(wx + wfx * 26, wy + wfy * 26);
      ctx.stroke();
    }
  } else if (h.archetype === "mage") {
    // 法杖：杖身 + 發光寶珠，普攻時寶珠閃爍
    var staffAng = wAng + 0.35 - swing * 0.7;
    var shx = wfy * 14, shy = -wfx * 14 - 2;
    ctx.strokeStyle = "#6d4c2f"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(shx - Math.cos(staffAng) * 14, shy - Math.sin(staffAng) * 14);
    ctx.lineTo(shx + Math.cos(staffAng) * 34, shy + Math.sin(staffAng) * 34); ctx.stroke();
    var orbX = shx + Math.cos(staffAng) * 40, orbY = shy + Math.sin(staffAng) * 40;
    ctx.shadowColor = "#a78bfa"; ctx.shadowBlur = LOW_FX ? 0 : (swing > 0.2 ? 26 : 15);
    ctx.fillStyle = "#c4b5fd";
    ctx.beginPath(); ctx.arc(orbX, orbY, 8.5 + swing * 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(orbX - 2, orbY - 2, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  } else if (h.archetype === "assassin") {
    // 雙匕首：深紫握柄 + 暗影刃身，普攻時主手掃過前方
    var dagAng = h.facing - 0.9 + swing * 1.8;
    if (h.atkAnim <= 0) dagAng = h.facing + 0.55;
    [[fy * 15, -fx * 15 - 2, dagAng], [-fy * 15, fx * 15 - 2, h.facing - 0.55]].forEach(function (dgr) {
      ctx.strokeStyle = "#2e1065"; ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(dgr[0], dgr[1]);
      ctx.lineTo(dgr[0] + Math.cos(dgr[2]) * 8, dgr[1] + Math.sin(dgr[2]) * 8); ctx.stroke();
      ctx.strokeStyle = "#ddd6fe"; ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(dgr[0] + Math.cos(dgr[2]) * 7, dgr[1] + Math.sin(dgr[2]) * 7);
      ctx.lineTo(dgr[0] + Math.cos(dgr[2]) * 32, dgr[1] + Math.sin(dgr[2]) * 32);
      ctx.stroke();
      ctx.strokeStyle = "#7c3aed"; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(dgr[0] + Math.cos(dgr[2]) * 7, dgr[1] + Math.sin(dgr[2]) * 7);
      ctx.lineTo(dgr[0] + Math.cos(dgr[2]) * 32, dgr[1] + Math.sin(dgr[2]) * 32);
      ctx.stroke();
    });
  } else if (h.archetype === "peach") {
    // 飄浮傘：傘柄＋粉金傘面，普攻時傘面朝前揮動（任務二十七移除強化普攻發光）
    var umbAng = wAng + 0.3 - swing * 0.8;
    var uhX = wfy * 13, uhY = -wfx * 13 - 2;
    ctx.strokeStyle = "#b45309"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(uhX - Math.cos(umbAng) * 12, uhY - Math.sin(umbAng) * 12);
    ctx.lineTo(uhX + Math.cos(umbAng) * 30, uhY + Math.sin(umbAng) * 30); ctx.stroke();
    var ucX = uhX + Math.cos(umbAng) * 34, ucY = uhY + Math.sin(umbAng) * 34;
    ctx.fillStyle = "#f9a8d4";
    ctx.beginPath(); ctx.arc(ucX, ucY, 21 + swing * 3, umbAng - 1.25, umbAng + 1.25);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#fde047"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ucX, ucY, 21 + swing * 3, umbAng - 1.25, umbAng + 1.25); ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(ucX, ucY, 5, 0, Math.PI * 2); ctx.fill();
  } else if (h.archetype === "samus") {
    // 腕砲：深色砲管＋橘色環＋青色砲口；蓄能時砲口青球放大、滿蓄白脈動圈，
    // 強化普攻時砲口青光、雷射發射時砲口白熱
    var cannonAng = h.samusBeam ? h.samusBeam.angle
      : (h.samusChargingQ && h.samusChargeAngle != null ? h.samusChargeAngle : wAng);
    var cfx = Math.cos(cannonAng), cfy = Math.sin(cannonAng);
    var cbX = cfy * 15, cbY = -cfx * 15 - 2;
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 13; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cbX, cbY);
    ctx.lineTo(cbX + cfx * 30, cbY + cfy * 30); ctx.stroke();
    ctx.strokeStyle = "#f97316"; ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(cbX + cfx * 18, cbY + cfy * 18);
    ctx.lineTo(cbX + cfx * 24, cbY + cfy * 24); ctx.stroke();
    var tipX = cbX + cfx * 34, tipY = cbY + cfy * 34;
    var chargeRatio = h.samusChargingQ
      ? clamp(h.samusChargeTime / (h.samusMaxCharge || 1.25), 0, 1) : 0;
    var glowR = h.samusChargingQ ? 6 + 16 * chargeRatio
      : (h.samusBeam ? 13 : (h.samusEmpoweredAtk ? 10 + Math.sin(now / 100) * 2 : 6.5));
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 20;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(tipX, tipY, glowR, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(tipX, tipY, glowR * 0.45, 0, Math.PI * 2); ctx.fill();
    if (h.samusChargingQ && chargeRatio >= 1) {
      ctx.strokeStyle = Math.sin(now / 70) > 0 ? "#ffffff" : "#7dd3fc";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(tipX, tipY, glowR + 6 + Math.sin(now / 70) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (h.archetype === "fox") {
    // 雷射槍：深色槍身＋橘色環＋青色槍口，三連武裝/連射時槍口放大發光
    var gunX = wfy * 15, gunY = -wfx * 15 - 2;
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 10; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(gunX, gunY);
    ctx.lineTo(gunX + wfx * 28, gunY + wfy * 28); ctx.stroke();
    ctx.strokeStyle = "#fb923c"; ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(gunX + wfx * 16, gunY + wfy * 16);
    ctx.lineTo(gunX + wfx * 21, gunY + wfy * 21); ctx.stroke();
    var gunTipX = gunX + wfx * 32, gunTipY = gunY + wfy * 32;
    var foxGlowR = (h.foxTripleShots || 0) > 0 ? 9 + Math.sin(now / 80) * 2 : 5.5;
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 16;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(gunTipX, gunTipY, foxGlowR, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(gunTipX, gunTipY, foxGlowR * 0.45, 0, Math.PI * 2); ctx.fill();
    if (swing > 0.25) {
      ctx.strokeStyle = "#fb923c"; ctx.lineWidth = 4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(gunTipX, gunTipY);
      ctx.lineTo(gunTipX + wfx * 24, gunTipY + wfy * 24); ctx.stroke();
      ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(gunTipX, gunTipY);
      ctx.lineTo(gunTipX + wfx * 24, gunTipY + wfy * 24); ctx.stroke();
    }
  } else if (h.archetype === "sheik") {
    // 影刃短刀＋指間飛針：普攻/影舞時主手掃過前方，針尖紫青發光
    var bladeAng = h.facing - 0.9 + swing * 1.8;
    if (h.atkAnim <= 0) bladeAng = h.facing + 0.55;
    var bhx = fy * 15, bhy = -fx * 15 - 2;
    ctx.strokeStyle = "#4c1d95"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(bhx, bhy);
    ctx.lineTo(bhx + Math.cos(bladeAng) * 9, bhy + Math.sin(bladeAng) * 9); ctx.stroke();
    ctx.shadowColor = "#a855f7"; ctx.shadowBlur = LOW_FX ? 0 : 12;
    ctx.strokeStyle = "#e9d5ff"; ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(bhx + Math.cos(bladeAng) * 8, bhy + Math.sin(bladeAng) * 8);
    ctx.lineTo(bhx + Math.cos(bladeAng) * 36, bhy + Math.sin(bladeAng) * 36);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bhx + Math.cos(bladeAng) * 8, bhy + Math.sin(bladeAng) * 8);
    ctx.lineTo(bhx + Math.cos(bladeAng) * 36, bhy + Math.sin(bladeAng) * 36);
    ctx.stroke();
    // 副手三枚飛針扇
    for (var ni = -1; ni <= 1; ni++) {
      var nAng = h.facing - 0.55 + ni * 0.22;
      ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-fy * 15, fx * 15 - 2);
      ctx.lineTo(-fy * 15 + Math.cos(nAng) * 20, fx * 15 - 2 + Math.sin(nAng) * 20);
      ctx.stroke();
      ctx.fillStyle = "#a855f7";
      ctx.beginPath();
      ctx.arc(-fy * 15 + Math.cos(nAng) * 20, fx * 15 - 2 + Math.sin(nAng) * 20,
        2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (h.archetype === "kong") {
    // 任務十：雙拳——蓄力時主拳後拉、普攻時前衝；持強化普攻時主拳金色高亮
    var chargePull = h.kongChargingQ ? clamp(h.kongChargeTime / (h.kongMaxCharge || 1.4), 0, 1) * 13 : 0;
    var punchExt = swing * 24;
    var fistX = fx * (23 + punchExt - chargePull), fistY = -2 + fy * (17 + punchExt * 0.6);
    var fist2X = -fy * 21 - fx * 4, fist2Y = fx * 21 - 2;
    ctx.fillStyle = "#5b3a1e";
    ctx.beginPath(); ctx.arc(fist2X, fist2Y, 10.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#3b2412"; ctx.lineWidth = 2.5; ctx.stroke();
    // 任務十二：蓄滿當下拳頭亮金橘高亮（與持強化普攻同提示）
    var kongFull = h.kongChargingQ && h.kongChargeTime >= (h.kongMaxCharge || 1.4);
    if (h.kongChargedAtkReady || kongFull) {
      ctx.shadowColor = kongFull ? "#fb923c" : "#fbbf24"; ctx.shadowBlur = LOW_FX ? 0 : 22;
      ctx.fillStyle = kongFull ? "#fb923c" : "#f59e0b";
    } else ctx.fillStyle = "#6d4520";
    ctx.beginPath(); ctx.arc(fistX, fistY, 12 + ((h.kongChargedAtkReady || kongFull) ? Math.sin(now / 110) * 1.8 : 0), 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = (h.kongChargedAtkReady || kongFull) ? "#fde68a" : "#3b2412"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#d9b380";
    ctx.beginPath(); ctx.arc(fistX + fx * 4, fistY + fy * 4, 6, 0, Math.PI * 2); ctx.fill();
    if (h.kongWindup) {
      // 槌擊前搖：巨槌舉過頭（隨前搖進度放大）
      var wp2 = clamp(h.kongWindup.t / h.kongWindup.dur, 0, 1);
      ctx.font = Math.round(30 + wp2 * 14) + "px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("🔨", fx * 10, -34 - wp2 * 12);
    }
  } else {
    // 盾（守護者的盾更大）
    var shieldR = h.archetype === "tank" ? 18 : 13;
    ctx.fillStyle = "#a7b4c2";
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 2, shieldR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#e8eef4"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = col.main;
    ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 2, shieldR * 0.62, 0, Math.PI * 2); ctx.fill();
    if (h.archetype === "tank") {
      ctx.fillStyle = "#fde68a";
      ctx.beginPath(); ctx.arc(-fy * 20, fx * 20 - 2, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    // 劍：揮砍時掃過前方
    var swordAng = h.facing - 0.9 + swing * 1.8;
    if (h.atkAnim <= 0) swordAng = h.facing + 0.55;
    var hx = fy * 15, hy = -fx * 15 - 2;
    ctx.strokeStyle = "#5b3a1e"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(swordAng) * 10, hy + Math.sin(swordAng) * 10); ctx.stroke();
    ctx.strokeStyle = "#eef4fa"; ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(swordAng) * 9, hy + Math.sin(swordAng) * 9);
    ctx.lineTo(hx + Math.cos(swordAng) * 44, hy + Math.sin(swordAng) * 44);
    ctx.stroke();
    ctx.strokeStyle = col.light; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(swordAng) * 9, hy + Math.sin(swordAng) * 9);
    ctx.lineTo(hx + Math.cos(swordAng) * 44, hy + Math.sin(swordAng) * 44);
    ctx.stroke();
  }
}

function drawHeroPreviewCanvas(canvas, archId, team, now) {
  if (!canvas || !archId || !ARCHETYPES[archId]) return;
  var pctx = canvas.getContext("2d");
  if (!pctx) return;
  var cw = Math.max(120, Math.round(canvas.clientWidth || 220));
  var ch = Math.max(120, Math.round(canvas.clientHeight || 200));
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  var tm = team === "red" ? "red" : "blue";
  var col = TEAM[tm];
  var t = now || performance.now();
  var faceAng = tm === "red"
    ? (Math.PI + Math.sin(t / 1300) * 0.45)
    : Math.sin(t / 1300) * 0.45;
  var mh = {
    kind: "hero", team: tm, archetype: archId, alive: true,
    x: 0, y: 0, r: 24, facing: faceAng,
    propFlipY: Math.cos(faceAng) < 0 ? -1 : 1,
    _faceDirCur: Math.cos(faceAng) < 0 ? -1 : 1,
    walkPhase: t / 360, moving: false,
    atkAnim: 0, castAnim: 0, flash: 0, flashCrit: false,
    shield: 0, kongChargingQ: false, kongChargedAtkReady: false,
    samusChargingQ: false, samusBeam: null, samusEmpoweredAtk: false
  };
  var sp = getHeroSprite(archId);
  var scale = Math.min(cw / 135, ch / 128);
  var prevCtx = ctx;
  ctx = pctx;
  try {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var cx = cw * 0.5, cy = ch * 0.56;
    var bg = ctx.createRadialGradient(cx, cy - 8, 6, cx, cy, Math.min(cw, ch) * 0.48);
    bg.addColorStop(0, tm === "red" ? "rgba(251,113,133,.28)" : "rgba(56,189,248,.28)");
    bg.addColorStop(0.65, "rgba(30,64,110,.16)");
    bg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(cx, cy - 6, Math.min(cw, ch) * 0.48, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    ctx.strokeStyle = col.main; ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.ellipse(0, 22, 29, 10.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(0,0,0,.34)";
    ctx.beginPath(); ctx.ellipse(2, 23, 25, 9, 0, 0, Math.PI * 2); ctx.fill();

    if (sp) {
      drawHeroToken(mh, sp, t);
    } else {
      ctx.translate(0, Math.sin(t / 480) * 1.4);
      drawHeroVectorBody(mh, col, t);
    }
    ctx.restore();
  } finally {
    ctx = prevCtx;
  }
}

function drawHeroPortraitCanvas(canvas, archId, team, fallbackEmoji, badgeKind) {
  if (!canvas) return;
  var pctx = canvas.getContext("2d");
  if (!pctx) return;
  var cw = canvas.width || 112, ch = canvas.height || 112;
  var cx = cw * 0.5, cy = ch * 0.5;
  var tm = team === "red" ? "red" : (team === "blue" ? "blue" : (team === "epic" ? "epic" : "neutral"));
  var col = TEAM[tm] || (tm === "epic"
    ? { main: "#f59e0b", light: "#fef08a", dark: "#4c1d95" }
    : { main: "#fb923c", light: "#fed7aa", dark: "#431407" });
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.clearRect(0, 0, cw, ch);

  var bg = pctx.createRadialGradient(cx, cy * 0.72, 6, cx, cy, cw * 0.52);
  if (tm === "red") {
    bg.addColorStop(0, "#5c1724");
    bg.addColorStop(0.7, "#2a0b12");
    bg.addColorStop(1, "#120408");
  } else if (tm === "blue") {
    bg.addColorStop(0, "#15406b");
    bg.addColorStop(0.7, "#0b1e36");
    bg.addColorStop(1, "#040d1a");
  } else if (tm === "epic") {
    bg.addColorStop(0, "#6b21a8");
    bg.addColorStop(0.55, "#3b1742");
    bg.addColorStop(1, "#16081e");
  } else {
    bg.addColorStop(0, "#4a2c12");
    bg.addColorStop(0.7, "#211408");
    bg.addColorStop(1, "#0e0804");
  }
  pctx.fillStyle = bg;
  pctx.beginPath(); pctx.arc(cx, cy, cw * 0.5, 0, Math.PI * 2); pctx.fill();

  pctx.save();
  pctx.beginPath(); pctx.arc(cx, cy, cw * 0.5 - 1, 0, Math.PI * 2); pctx.clip();

  if (badgeKind) {
    pctx.save();
    pctx.translate(cx, cy);
    var scB = cw / 112;
    pctx.scale(scB, scB);
    if (badgeKind === "tower") {
      // 防禦塔向量徽章
      pctx.fillStyle = col.dark;
      pctx.strokeStyle = col.light;
      pctx.lineWidth = 3.2;
      pctx.beginPath();
      pctx.moveTo(-22, 34); pctx.lineTo(-16, -8); pctx.lineTo(16, -8); pctx.lineTo(22, 34);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.fillStyle = col.main;
      pctx.fillRect(-20, -22, 40, 16);
      pctx.strokeRect(-20, -22, 40, 16);
      // 城垛
      [-18, -5, 8].forEach(function (bx) {
        pctx.fillRect(bx, -32, 10, 10);
        pctx.strokeRect(bx, -32, 10, 10);
      });
      // 發光核心縫
      pctx.fillStyle = "#fef9c3";
      pctx.beginPath(); pctx.arc(0, 8, 6.5, 0, Math.PI * 2); pctx.fill();
    } else if (badgeKind === "nexus") {
      // 主堡水晶尖塔向量徽章
      pctx.fillStyle = col.dark;
      pctx.strokeStyle = col.light;
      pctx.lineWidth = 3;
      pctx.beginPath();
      pctx.moveTo(-30, 32); pctx.lineTo(30, 32); pctx.lineTo(22, 18); pctx.lineTo(-22, 18);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.fillStyle = col.main;
      pctx.beginPath();
      pctx.moveTo(0, -38); pctx.lineTo(20, 0); pctx.lineTo(0, 26); pctx.lineTo(-20, 0);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.fillStyle = "rgba(255,255,255,0.45)";
      pctx.beginPath();
      pctx.moveTo(0, -36); pctx.lineTo(10, 0); pctx.lineTo(0, 18); pctx.lineTo(-4, 0);
      pctx.closePath(); pctx.fill();
    } else if (badgeKind === "epic") {
      // 遠古巨龍金紫徽章
      pctx.fillStyle = "#fbbf24";
      pctx.strokeStyle = "#fef9c3";
      pctx.lineWidth = 2.6;
      // 雙翼輪廓
      pctx.beginPath();
      pctx.moveTo(-6, 4); pctx.lineTo(-42, -18); pctx.lineTo(-32, 10); pctx.lineTo(-10, 14);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.beginPath();
      pctx.moveTo(6, 4); pctx.lineTo(42, -18); pctx.lineTo(32, 10); pctx.lineTo(10, 14);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      // 龍首菱晶
      pctx.fillStyle = "#fef08a";
      pctx.beginPath();
      pctx.moveTo(0, -32); pctx.lineTo(17, -4); pctx.lineTo(0, 28); pctx.lineTo(-17, -4);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.fillStyle = "#7e22ce";
      pctx.beginPath();
      pctx.moveTo(0, -16); pctx.lineTo(7, -2); pctx.lineTo(0, 12); pctx.lineTo(-7, -2);
      pctx.closePath(); pctx.fill();
    } else if (badgeKind === "team_crest") {
      // 陣營盾牌徽章
      pctx.fillStyle = col.dark;
      pctx.strokeStyle = col.light;
      pctx.lineWidth = 3.2;
      pctx.beginPath();
      pctx.moveTo(0, -32); pctx.lineTo(26, -20); pctx.lineTo(22, 10); pctx.lineTo(0, 34);
      pctx.lineTo(-22, 10); pctx.lineTo(-26, -20);
      pctx.closePath(); pctx.fill(); pctx.stroke();
      pctx.strokeStyle = "#fef08a";
      pctx.lineWidth = 4;
      pctx.lineCap = "round";
      pctx.beginPath();
      pctx.moveTo(-12, -12); pctx.lineTo(12, 12);
      pctx.moveTo(12, -12); pctx.lineTo(-12, 12);
      pctx.stroke();
    } else if (badgeKind === "pit_nw" || badgeKind === "pit_se") {
      // 野坑方位符文徽章
      pctx.strokeStyle = "#fbbf24";
      pctx.lineWidth = 4;
      pctx.beginPath(); pctx.arc(0, 0, 28, 0.4, Math.PI * 2 - 0.4); pctx.stroke();
      pctx.strokeStyle = "rgba(192,132,252,0.85)";
      pctx.lineWidth = 2.5;
      pctx.beginPath();
      pctx.moveTo(0, -16); pctx.lineTo(16, 0); pctx.lineTo(0, 16); pctx.lineTo(-16, 0);
      pctx.closePath(); pctx.stroke();
      pctx.fillStyle = "#fef08a";
      pctx.font = "900 18px 'PingFang TC','Microsoft JhengHei',sans-serif";
      pctx.textAlign = "center";
      pctx.textBaseline = "middle";
      pctx.fillText(badgeKind === "pit_nw" ? "左上" : "右下", 0, 1);
    } else {
      pctx.font = "52px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
      pctx.textAlign = "center";
      pctx.textBaseline = "middle";
      pctx.fillStyle = "#f8fafc";
      pctx.fillText(fallbackEmoji || "💀", 0, 2);
    }
    pctx.restore();
  } else if (archId && ARCHETYPES[archId]) {
    var sp = getHeroSprite(archId);
    if (sp && sp.canvas) {
      var boxD = cw * 0.96;
      var sc = Math.min(boxD / sp.w, boxD / sp.h);
      var dw = sp.w * sc, dh = sp.h * sc;
      pctx.drawImage(sp.canvas, cx - dw / 2, cy - dh / 2 + 2, dw, dh);
    } else {
      var prevCtx = ctx;
      ctx = pctx;
      try {
        var mh = {
          kind: "hero", team: tm === "neutral" ? "blue" : tm, archetype: archId, alive: true,
          x: 0, y: 0, r: 24, facing: tm === "red" ? Math.PI : 0,
          propFlipY: tm === "red" ? -1 : 1, _faceDirCur: tm === "red" ? -1 : 1,
          walkPhase: 0, moving: false, atkAnim: 0, castAnim: 0, flash: 0, flashCrit: false,
          shield: 0, kongChargingQ: false, kongChargedAtkReady: false,
          samusChargingQ: false, samusBeam: null, samusEmpoweredAtk: false
        };
        ctx.save();
        ctx.translate(cx, cy + cw * 0.08);
        ctx.scale(cw / 64, ch / 64);
        drawHeroVectorBody(mh, col, 0);
        ctx.restore();
      } finally {
        ctx = prevCtx;
      }
      if (typeof Image !== "undefined" && HERO_SPRITES[archId] && HERO_SPRITES[archId].state === "loading") {
        var loadImg = HERO_SPRITES[archId].img;
        if (loadImg) {
          var prevOnload = loadImg.onload;
          loadImg.onload = function () {
            if (prevOnload) prevOnload.apply(this, arguments);
            drawHeroPortraitCanvas(canvas, archId, team, fallbackEmoji, badgeKind);
          };
        }
      }
    }
  } else {
    pctx.font = Math.round(cw * 0.46) + "px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
    pctx.textAlign = "center";
    pctx.textBaseline = "middle";
    pctx.fillStyle = "#f8fafc";
    pctx.fillText(fallbackEmoji || "💀", cx, cy + 2);
  }
  pctx.restore();
}

function drawHero(h, now) {
  if (!h.alive) return;
  var col = TEAM[h.team];
  var targetGait = (h.moving && (h.dashTime || 0) <= 0 && !isKongFlying(h)) ? 1 : 0;
  h._gaitAmp = (h._gaitAmp || 0) + (targetGait - (h._gaitAmp || 0)) * 0.28;
  var gait = h._gaitAmp;
  var bob = Math.abs(Math.sin(h.walkPhase)) * 4.2 * gait + Math.sin(now / 520 + h.x) * 0.9 * (1 - gait);
  var walkTilt = Math.sin(h.walkPhase) * 0.065 * gait;
  if (gait > 0.35 && G.mode === "playing" && now - (h._lastDustAt || 0) >= (LOW_FX ? 240 : 165)) {
    h._lastDustAt = now;
    addParticles(h.x - Math.cos(h.facing) * 10, h.y + 18, LOW_FX ? 1 : 2, "#cbd5e1", 38, 0.26, 2.6);
  }
  // 任務十：發射器飛行高度（拋物線抬升，影子同步縮小變淡）
  var flyLift = 0;
  if (isKongFlying(h)) {
    var fp = clamp(h.kongLaunch.t / h.kongLaunch.flyDur, 0, 1);
    flyLift = Math.sin(fp * Math.PI) * 95;
    bob += flyLift;
  }
  // 腳下隊伍圈
  ctx.strokeStyle = col.main; ctx.lineWidth = 3;
  ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 27, 10, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(0,0,0," + (0.3 - flyLift / 95 * 0.16) + ")";
  ctx.beginPath(); ctx.ellipse(h.x + 4, h.y + 22, 24 - flyLift / 95 * 9, 9 - flyLift / 95 * 3.5, 0, 0, Math.PI * 2); ctx.fill();
  // 任務十：霸體金色光環（Q 蓄力/E 前搖/R 吟唱飛行）
  if (hasSuperArmor(h)) {
    ctx.strokeStyle = "rgba(251,191,36,.95)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21 - flyLift, 40 + Math.sin(now / 110) * 3, 15, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(253,224,71,.55)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21 - flyLift, 47 + Math.sin(now / 110 + 1) * 3, 18, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // 任務十一：Q 蓄力減傷內環（金色霸體外環內加藍/銀色環，放開即消失）
  if (h.kongChargingQ) {
    ctx.strokeStyle = "rgba(147,197,253,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21 - flyLift, 33 + Math.sin(now / 110) * 2, 12.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(226,232,240,.7)"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21 - flyLift, 28, 10.5, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (h.archetype === "kong" && h.kongChargedAtkReady) {
    ctx.strokeStyle = "rgba(251,146,60,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 36 + Math.sin(now / 95) * 3, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(253,224,71,.75)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 42 + Math.sin(now / 95 + 1) * 3, 16, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (h.empowered) {
    ctx.strokeStyle = "rgba(196,181,253,.9)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 33 + Math.sin(now / 90) * 3, 13, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // 任務二十八薩姆斯強化普攻：青色脈動圈（能量過載窗口 4s）
  if (h.archetype === "samus" && h.samusEmpoweredAtk && G.time < (h.samusEmpoweredUntil || 0)) {
    ctx.strokeStyle = "rgba(56,189,248,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 35 + Math.sin(now / 100) * 3, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(249,115,22,.7)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 41 + Math.sin(now / 100 + 1) * 3, 16, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // 任務三十二火狐連攜窗/三連武裝：橘青雙環提示（窗內普攻觸發被動）
  if (h.archetype === "fox" &&
      (G.time < (h.foxComboUntil || 0) || (h.foxTripleShots || 0) > 0)) {
    ctx.strokeStyle = "rgba(251,146,60,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 36 + Math.sin(now / 95) * 3, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(56,189,248,.75)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 42 + Math.sin(now / 95 + 1) * 3, 16, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // 任務二十四恢復光環：淡綠橢圓環（5 秒持續回血期間）
  if (G.time < (h.recoveryUntil || 0)) {
    ctx.strokeStyle = "rgba(74,222,128,.85)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 36 + Math.sin(now / 200) * 3, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(74,222,128,.13)";
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 36, 13.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  // 任務二十四回城法陣：腳下旋轉青藍雙環＋讀條（回城中）
  if (h.recallActive) {
    var rp = clamp((h.recallTimer || 0) / (h.recallDur || RECALL_DUR), 0, 1);
    ctx.save(); ctx.translate(h.x, h.y + 21); ctx.scale(1, 0.38);
    ctx.strokeStyle = "rgba(103,232,249,.95)"; ctx.lineWidth = 4;
    ctx.setLineDash([14, 9]); ctx.lineDashOffset = -now / 26;
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(165,243,252,.65)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(34,211,238,.16)";
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.font = "900 14px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(4,12,22,.66)";
    roundRect(h.x - 34, h.y + 34, 68, 19, 9); ctx.fill();
    ctx.fillStyle = "#a5f3fc";
    ctx.fillText("回城中", h.x, h.y + 48);
    ctx.fillStyle = "rgba(8,20,34,.85)";
    roundRect(h.x - 34, h.y + 55, 68, 7, 3.5); ctx.fill();
    ctx.fillStyle = "#22d3ee";
    if (rp > 0) { roundRect(h.x - 34, h.y + 55, 68 * rp, 7, 3.5); ctx.fill(); }
  }
  // 藍／紅 Buff 光環：單 Buff 單色環＋3 顆繞行光球；雙 Buff 並存交錯顯示
  var hasBlueB = G.time < (h.blueBuffUntil || 0);
  var hasRedB = G.time < (h.redBuffUntil || 0);
  var hasEpicB = G.time < (h.epicBuffUntil || 0);
  if (hasEpicB) {
    ctx.strokeStyle = "rgba(251, 191, 36, 0.92)"; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 50 + Math.sin(now / 210) * 3, 18.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(192, 132, 252, 0.65)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 55 - Math.cos(now / 210) * 2.5, 20.5, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (hasBlueB || hasRedB) {
    if (hasBlueB) {
      ctx.strokeStyle = "rgba(96,165,250,.95)"; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 37 + Math.sin(now / 240) * 2.5, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (hasRedB) {
      ctx.strokeStyle = "rgba(248,113,113,.95)"; ctx.lineWidth = 3.2;
      var rr = hasBlueB ? 43 : 37;
      ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, rr + Math.cos(now / 240) * 2.5, hasBlueB ? 16 : 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
    var orbCount = (hasBlueB && hasRedB) ? 4 : 3;
    for (var bi = 0; bi < orbCount; bi++) {
      var ba = now / 600 + bi * Math.PI * 2 / orbCount;
      var useRed = hasRedB && (!hasBlueB || (bi % 2 === 1));
      ctx.fillStyle = useRed ? "#fca5a5" : "#93c5fd";
      ctx.shadowColor = useRed ? "#ef4444" : "#60a5fa"; ctx.shadowBlur = LOW_FX ? 0 : 12;
      ctx.beginPath();
      ctx.arc(h.x + Math.cos(ba) * 36, h.y - 8 + Math.sin(ba) * 15, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
  // 被敵塔鎖定且疊層：腳下紅圈警告
  var lockTower = G.structures.filter(function (st) {
    return st.alive && st.team !== h.team &&
      st.currentTarget === h && st.stackTarget === h && st.stackCount >= 1;
  })[0];
  if (lockTower) {
    ctx.strokeStyle = "rgba(255,70,94,.95)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 42 + Math.sin(now / 130) * 4, 16, 0, 0, Math.PI * 2); ctx.stroke();
  }
  var heroSp = getHeroSprite(h.archetype);
  ctx.save(); ctx.translate(h.x, h.y - (heroSp ? (flyLift + bob) : bob));
  if ((h.castLockTimer || 0) > 0) {
    var cf = clamp(h.castLockTimer / Math.max(0.05, h.castLockTotal || 0.15), 0, 1);
    ctx.translate(Math.cos(h.facing) * 2.5 * cf, Math.sin(h.facing) * 2.5 * cf);
    ctx.scale(1 + 0.05 * cf, 1 - 0.05 * cf);
  }
  if (Math.abs(walkTilt) > 0.002) ctx.rotate(walkTilt);
  var inBushHidden = (typeof isUnitHiddenInBush === "function") && isUnitHiddenInBush(h);
  if (typeof sheikIsStealthed === "function" && sheikIsStealthed(h))
    ctx.globalAlpha = 0.35;   // 任務三十四：隱匿本體 35% 半透明暗影輪廓
  else if (inBushHidden)
    ctx.globalAlpha = 0.58;   // v1.1-c：草叢內未被揭露之本體半透明回饋
  if (heroSp) {
    drawHeroToken(h, heroSp, now);
  } else {
    drawHeroVectorBody(h, col, now);
  }
  if (h.archetype === "assassin" && (h.yoneQStacks || 0) > 0 && G.time < (h.yoneQStackUntil || 0)) {
    var ys = h.yoneQStacks;
    if (ys >= 2) {
      ctx.strokeStyle = Math.sin(now / 80) > 0 ? "rgba(224,242,254,.92)" : "rgba(56,189,248,.90)";
      ctx.lineWidth = 3.2; ctx.setLineDash([12, 7]); ctx.lineDashOffset = -now / 20;
      ctx.beginPath(); ctx.arc(0, -4, 34, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    for (var yi = 0; yi < ys; yi++) {
      var ya = now / 280 + yi * Math.PI;
      ctx.fillStyle = ys >= 2 ? "#e0f2fe" : "#7dd3fc";
      ctx.beginPath(); ctx.arc(Math.cos(ya) * 32, -4 + Math.sin(ya) * 14, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 任務十二：蓄力進度弧（金色，滿圈 = 2.55 倍，任務四十三；蓄滿亮金橘脈動）
  if (h.kongChargingQ) {
    var cr = clamp(h.kongChargeTime / (h.kongMaxCharge || 1.4), 0, 1);
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, -4, 37, 0, Math.PI * 2); ctx.stroke();
    if (cr >= 1) {
      ctx.strokeStyle = Math.sin(now / 70) > 0 ? "#fb923c" : "#fde047";
      ctx.lineWidth = 6.5 + Math.sin(now / 70) * 1.5;
      ctx.shadowColor = "#fb923c"; ctx.shadowBlur = LOW_FX ? 0 : 16;
    } else { ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 5; }
    ctx.beginPath(); ctx.arc(0, -4, 37, -Math.PI / 2, -Math.PI / 2 + cr * Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // 任務二十八：薩姆斯蓄能進度弧（青色，滿圈白脈動）
  if (h.samusChargingQ) {
    var scr = clamp(h.samusChargeTime / (h.samusMaxCharge || 1.25), 0, 1);
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, -4, 37, 0, Math.PI * 2); ctx.stroke();
    if (scr >= 1) {
      ctx.strokeStyle = Math.sin(now / 70) > 0 ? "#ffffff" : "#38bdf8";
      ctx.lineWidth = 6.5 + Math.sin(now / 70) * 1.5;
      ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 16;
    } else { ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 5; }
    ctx.beginPath(); ctx.arc(0, -4, 37, -Math.PI / 2, -Math.PI / 2 + scr * Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  if (G.time < h.slowUntil) {
    ctx.fillStyle = "rgba(125,211,252,.4)";
    ctx.beginPath(); ctx.arc(0, -4, 27, 0, Math.PI * 2); ctx.fill();
  }
  if (h.archetype === "mage" && G.time < (h.mageEShieldUntil || 0) && (h.shield || 0) > 0) {
    // v1.1-o 莉安格 E 護盾六角星光環
    var isRedM = h.team === "red";
    var hexCol = isRedM ? "#fecdd3" : "#e0f2fe";
    var hexGold = isRedM ? "#fbbf24" : "#fde047";
    ctx.save();
    ctx.translate(0, -4);
    ctx.rotate(now / 700);
    ctx.strokeStyle = hexCol; ctx.lineWidth = 2.2;
    ctx.shadowColor = isRedM ? "#fb7185" : "#60a5fa";
    ctx.shadowBlur = LOW_FX ? 0 : 10;
    for (var ti = 0; ti < 2; ti++) {
      ctx.beginPath();
      for (var tv = 0; tv < 3; tv++) {
        var ta = ti * Math.PI + tv * (Math.PI * 2 / 3) - Math.PI / 2;
        var tx = Math.cos(ta) * 35, ty = Math.sin(ta) * 35;
        if (tv === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.strokeStyle = hexGold; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();
  }
  if (!heroSp && h.flash > 0) {
    var hfa = clamp(h.flash / 0.085, 0, 1);
    var hfg = ctx.createRadialGradient(0, -4, 2, 0, -4, 31);
    hfg.addColorStop(0, "rgba(255,255,255," + (hfa * 0.80).toFixed(3) + ")");
    hfg.addColorStop(0.65, "rgba(255,255,255," + (hfa * 0.42).toFixed(3) + ")");
    hfg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hfg;
    ctx.beginPath(); ctx.arc(0, -4, 31, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = h.flashCrit ? "rgba(253,224,71," + (hfa * 0.96).toFixed(3) + ")" : "rgba(255,255,255," + (hfa * 0.92).toFixed(3) + ")";
    ctx.lineWidth = h.flashCrit ? 3.8 : 2.8;
    ctx.beginPath(); ctx.arc(0, -4, 27, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  // 護盾泡泡
  if (h.shield > 0 && G.time < h.shieldUntil) {
    ctx.strokeStyle = "rgba(226,240,255,.85)"; ctx.lineWidth = 3;
    ctx.fillStyle = "rgba(190,225,255,.16)";
    ctx.beginPath(); ctx.arc(h.x, h.y - 8, 38, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // 任務三十二火狐 E 反射罩：旋轉六角能量罩（護盾破了加成期間仍顯示）
  if (h.archetype === "fox" && G.time < (h.foxShieldUntil || 0)) {
    var hexRot = now / 420;
    ctx.save();
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 16;
    ctx.fillStyle = "rgba(56,189,248,.13)";
    ctx.strokeStyle = "rgba(56,189,248,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (var hi = 0; hi < 6; hi++) {
      var ha = hexRot + hi * Math.PI / 3;
      var hx2 = h.x + Math.cos(ha) * 46, hy2 = h.y - 8 + Math.sin(ha) * 46;
      if (hi === 0) ctx.moveTo(hx2, hy2); else ctx.lineTo(hx2, hy2);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(251,146,60,.75)"; ctx.lineWidth = 2;
    ctx.beginPath();
    for (var hj = 0; hj < 6; hj++) {
      var hb = -hexRot * 0.7 + hj * Math.PI / 3 + Math.PI / 6;
      var hx3 = h.x + Math.cos(hb) * 39, hy3 = h.y - 8 + Math.sin(hb) * 39;
      if (hj === 0) ctx.moveTo(hx3, hy3); else ctx.lineTo(hx3, hy3);
    }
    ctx.closePath(); ctx.stroke();
    ctx.restore();
  }
  // 任務六十四：仿《傳說對決》頭頂 HUD（左側六角等級徽章 + 長方條血條/細魔量條 + 名稱置中）
  var barW = 78, hpH = 8, mpH = 3.5, gapH = 1, totH = hpH + gapH + mpH;
  var barX = h.x - 32, barCx = barX + barW / 2;
  var hpY = h.y - 54, mpY = hpY + hpH + gapH;

  // 角色名稱水平置中於血條正上方（硬控／霸體期間暫時取代為狀態字樣＋極細倒數條）
  var ovStatus = getHeroOverheadStatus(h);
  if (ovStatus) {
    var isArmor = ovStatus.kind === "armor";
    ctx.font = "900 13.5px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "rgba(4,10,18,.94)";
    ctx.strokeText(ovStatus.label, barCx, hpY - 9.5);
    ctx.fillStyle = isArmor ? "#fde047" : "#f8fafc";
    ctx.fillText(ovStatus.label, barCx, hpY - 9.5);

    var ccBarH = 2.5, ccBarY = hpY - 5.2;
    ctx.fillStyle = "rgba(4,10,18,.92)";
    ctx.fillRect(barX - 0.5, ccBarY - 0.5, barW + 1, ccBarH + 1);
    var ccFillW = Math.max(0, barW * clamp(ovStatus.ratio, 0, 1));
    if (ccFillW > 0) {
      var ccg = ctx.createLinearGradient(barX, ccBarY, barX + barW, ccBarY);
      if (isArmor) {
        ccg.addColorStop(0, "#f59e0b");
        ccg.addColorStop(1, "#fef08a");
      } else {
        ccg.addColorStop(0, "#fde68a");
        ccg.addColorStop(0.5, "#f8fafc");
        ccg.addColorStop(1, "#ffffff");
      }
      ctx.fillStyle = ccg;
      ctx.fillRect(barX, ccBarY, ccFillW, ccBarH);
    }
  } else {
    var displayName = (typeof getHeroDisplayName === "function") ? getHeroDisplayName(h, false) : h.name;
    ctx.font = "900 13.5px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(4,10,18,.90)";
    ctx.strokeText(displayName, barCx, hpY - 6);
    ctx.fillStyle = h.isPlayer ? "#e0f2fe" : "#ffe4e6";
    ctx.fillText(displayName, barCx, hpY - 6);
  }

  // 統一深色長方外框與底軌
  ctx.fillStyle = "rgba(4,10,18,.92)";
  ctx.fillRect(barX - 1.5, hpY - 1.5, barW + 3, totH + 3);
  ctx.strokeStyle = "rgba(255,255,255,.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(barX - 1.5, hpY - 1.5, barW + 3, totH + 3);
  ctx.fillStyle = "rgba(15,23,42,.92)";
  ctx.fillRect(barX, hpY, barW, hpH);
  ctx.fillRect(barX, mpY, barW, mpH);

  // 血量填充（嚴格按 hp / maxHp 等比例；僅 hp > 0 時保留 1px 極細殘血線）
  var hpRatio = h.maxHp > 0 ? clamp(h.hp / h.maxHp, 0, 1) : 0;
  var hpW = h.hp > 0 ? Math.max(1, barW * hpRatio) : 0;
  var hpCols = hpBarColor(h.team, "hero");
  if (hpW > 0) {
    if (hpCols && typeof hpCols !== "string") {
      var hpg = ctx.createLinearGradient(barX, hpY, barX + barW, hpY);
      for (var hci = 0; hci < hpCols.length; hci++)
        hpg.addColorStop(hpCols.length > 1 ? hci / (hpCols.length - 1) : 0, hpCols[hci]);
      ctx.fillStyle = hpg;
    } else ctx.fillStyle = hpCols;
    ctx.fillRect(barX, hpY, hpW, hpH);
    ctx.fillStyle = "rgba(255,255,255,.20)";
    ctx.fillRect(barX, hpY, hpW, 1.5);
  }

  // 通用護盾與魔法護盾（疊加於血條右端）
  var genShield = (h.shield > 0 && G.time < h.shieldUntil) ? h.shield : 0;
  var sw = genShield > 0 ? Math.min(barW, barW * (genShield / Math.max(1, h.maxHp))) : 0;
  if (sw > 0) {
    var sx = (hpW + sw <= barW) ? (barX + hpW) : (barX + barW - sw);
    ctx.fillStyle = "rgba(224,242,254,.95)";
    ctx.fillRect(sx, hpY, sw, hpH);
  }
  var magShield = (h.magicShield > 0 && G.time < (h.magicShieldUntil || 0)) ? h.magicShield : 0;
  var msw = magShield > 0 ? Math.min(barW, barW * (magShield / Math.max(1, h.maxHp))) : 0;
  if (msw > 0) {
    var msx = (hpW + sw + msw <= barW) ? (barX + hpW + sw) : (barX + barW - msw);
    ctx.fillStyle = "rgba(192,132,252,.95)";
    ctx.fillRect(msx, hpY, msw, hpH);
  }

  if (G.time < (h.itemInvincibleUntil || 0) || G.time < (h.nirvanaUntil || 0)) {
    ctx.strokeStyle = G.time < (h.nirvanaUntil || 0)
      ? "rgba(249,168,212,.95)" : "rgba(192,132,252,.95)";
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(h.x, h.y - 8, 42, 0, Math.PI * 2); ctx.stroke();
    ctx.font = "20px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(G.time < (h.nirvanaUntil || 0) ? "🪷" : "💀", barCx, hpY - 24);
  }
  drawHeroHpTicks(barCx, hpY, barW, hpH, h.maxHp);
  drawHeroLowHpFlash(barCx, hpY, barW, hpH, hpRatio, now);

  // 細魔量條
  var mpRatio = h.maxMp > 0 ? clamp(h.mp / h.maxMp, 0, 1) : 0;
  var mpW = h.mp > 0 ? Math.max(1, barW * mpRatio) : 0;
  if (mpW > 0) {
    var mpg = ctx.createLinearGradient(barX, mpY, barX + barW, mpY);
    mpg.addColorStop(0, "#2563eb");
    mpg.addColorStop(1, "#38bdf8");
    ctx.fillStyle = mpg;
    ctx.fillRect(barX, mpY, mpW, mpH);
  }

  // 左側深底金邊六角形等級徽章（升級瞬間與有未分配技能點時發亮／脈衝提醒）
  var lvBurst = !!(G.time < (h.levelUpFlashUntil || 0));
  var lvUnspent = !!(h.isPlayer && (h.skillPoints || 0) > 0 && typeof canLevelSkill === "function" &&
    (canLevelSkill(h, "q") || canLevelSkill(h, "w") || canLevelSkill(h, "e") || canLevelSkill(h, "r")));
  var lvGlow = (lvBurst || lvUnspent) ? {
    burst: lvBurst,
    pulse: lvUnspent,
    flashLeft: lvBurst ? clamp((h.levelUpFlashUntil - G.time) / 2.6, 0, 1) : 0
  } : null;
  drawLevelHexBadge(barX - 5, hpY + totH / 2, 9.5, h.level, lvGlow, now);

  if (inBushHidden) {
    ctx.save();
    ctx.fillStyle = "rgba(6, 56, 34, 0.88)";
    ctx.strokeStyle = "rgba(110, 231, 183, 0.85)";
    ctx.lineWidth = 1.2;
    var bxBadge = barX + barW + 4, byBadge = hpY - 0.5;
    roundRect(bxBadge, byBadge, 18, totH + 1, 5);
    ctx.fill(); ctx.stroke();
    ctx.font = "900 10px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#a7f3d0";
    ctx.fillText("🌿", bxBadge + 9, byBadge + (totH + 1) / 2 + 0.5);
    ctx.textBaseline = "alphabetic";
    ctx.restore();
  }

  if (isStunned(h)) {
    ctx.font = "16px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("💫", barCx, hpY - 26);
  }
  drawUnitStatus(h, now, 86);   // 任務二十六：奇諾比奧盾光環/睡眠 Zzz/中毒氣泡
  if (lockTower && h.isPlayer) {
    ctx.font = "900 17px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    var warn = "被塔鎖定";   // 任務十七：純文案，無倍率數字
    var ww = ctx.measureText(warn).width;
    ctx.fillStyle = "rgba(120,12,28,.88)";
    roundRect(barCx - ww / 2 - 10, hpY - 56, ww + 20, 27, 12); ctx.fill();
    ctx.fillStyle = "#ffe4e6";
    ctx.fillText(warn, barCx, hpY - 37);
  }
  if ((G.time < (h.blueBuffUntil || 0) || G.time < (h.redBuffUntil || 0) || G.time < (h.epicBuffUntil || 0)) && !h.isPlayer) {
    var bStr = "";
    if (G.time < (h.epicBuffUntil || 0)) bStr += "🐉" + Math.ceil(h.epicBuffUntil - G.time) + "s ";
    if (G.time < (h.blueBuffUntil || 0)) bStr += "🔵" + Math.ceil(h.blueBuffUntil - G.time) + "s ";
    if (G.time < (h.redBuffUntil || 0)) bStr += "🔴" + Math.ceil(h.redBuffUntil - G.time) + "s";
    ctx.font = "900 12.5px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(bStr.trim(), barCx, hpY - 24);
  }
}
/* 任務十森喜鋼預警：E 矩形槌擊警戒框（任務十三鎖定 ox/oy/angle，任務二十四 136x112 依前搖進度填滿）、
   R 發射器圓環/吟唱進度 + 落點警戒圈（半徑 170，cast/fly 皆顯示） */
function drawKongTelegraphs(now) {
  var localTeam = (G && G.player && G.player.team) ? G.player.team : "blue";
  G.heroes.forEach(function (h) {
    if (!h.alive) return;
    var isAlly = (h.team === localTeam);
    var casterVis = isAlly || (typeof canTeamSee !== "function") || canTeamSee(localTeam, h);
    var areaVis = function (ax, ay, ar) {
      return isAlly || (typeof isAreaVisibleToTeam !== "function") || isAreaVisibleToTeam(localTeam, ax, ay, ar);
    };
    if (h.archetype === "melee" && h.meleeRWindup) {
      var mw = h.meleeRWindup, mp = clamp(mw.t / Math.max(0.01, mw.dur), 0, 1), mr = mw.radius || 190;
      if (areaVis(h.x, h.y, mr)) {
      ctx.save();
      ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.16)" : "rgba(56,189,248,.16)";
      ctx.beginPath(); ctx.arc(h.x, h.y, mr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.24)" : "rgba(56,189,248,.24)";
      ctx.beginPath(); ctx.arc(h.x, h.y, mr * mp, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = h.team === "red" ? "#ff465e" : "#38bdf8"; ctx.lineWidth = 3.5;
      ctx.setLineDash([12, 8]); ctx.lineDashOffset = -now / 36;
      ctx.beginPath(); ctx.arc(h.x, h.y, mr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      }
    }
    if (h.archetype === "assassin" && h.yoneRWindup) {
      var yw = h.yoneRWindup, yp = clamp(yw.t / Math.max(0.01, yw.dur), 0, 1);
      var ywMx = yw.ox + Math.cos(yw.angle) * yw.len * 0.5;
      var ywMy = yw.oy + Math.sin(yw.angle) * yw.len * 0.5;
      if (areaVis(ywMx, ywMy, yw.len * 0.5 + yw.halfW)) {
      ctx.save();
      ctx.translate(yw.ox, yw.oy); ctx.rotate(yw.angle);
      ctx.fillStyle = h.team === "red" ? "rgba(225,29,72,.20)" : "rgba(56,189,248,.18)";
      ctx.fillRect(0, -yw.halfW, yw.len, yw.halfW * 2);
      ctx.fillStyle = h.team === "red" ? "rgba(225,29,72,.38)" : "rgba(56,189,248,.34)";
      ctx.fillRect(0, -yw.halfW, yw.len * yp, yw.halfW * 2);
      ctx.strokeStyle = h.team === "red" ? "#fb7185" : "#7dd3fc"; ctx.lineWidth = 3.5;
      ctx.strokeRect(0, -yw.halfW, yw.len, yw.halfW * 2);
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(yw.len - 18, 0);
      ctx.moveTo(yw.len - 34, -14); ctx.lineTo(yw.len - 8, 0); ctx.lineTo(yw.len - 34, 14);
      ctx.stroke();
      ctx.restore();
      }
    }
    if (h.archetype === "assassin" && h.yoneE) {
      var ye = h.yoneE, ep = clamp(ye.t / Math.max(0.01, ye.dur), 0, 1);
      var yoneEVis = casterVis || (typeof isPointOrBrushVisibleToTeam === "function" && isPointOrBrushVisibleToTeam(localTeam, ye.ox, ye.oy));
      if (yoneEVis) {
      ctx.save();
      ctx.strokeStyle = "rgba(168,85,247,.75)"; ctx.lineWidth = 3.2;
      ctx.setLineDash([10, 7]); ctx.lineDashOffset = -now / 28;
      ctx.beginPath(); ctx.moveTo(ye.ox, ye.oy); ctx.lineTo(h.x, h.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(88,28,135,.55)";
      ctx.beginPath(); ctx.arc(ye.ox, ye.oy - 4, 20, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#e879f9"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(ye.ox, ye.oy - 4, 24, -Math.PI / 2, -Math.PI / 2 + (1 - ep) * Math.PI * 2); ctx.stroke();
      for (var mk in ye.marks) {
        var ym = ye.marks[mk];
        if (ym && ym.target && ym.target.alive && ym.stored > 0) {
          ctx.strokeStyle = "#e11d48"; ctx.lineWidth = 2.8;
          ctx.beginPath(); ctx.arc(ym.target.x, ym.target.y - 84, 11, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "#fda4af";
          ctx.beginPath(); ctx.arc(ym.target.x, ym.target.y - 84, 5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
      }
    }
    if (h.archetype === "tank" && h.brickEWindup) {
      var ew = h.brickEWindup, epB = clamp(ew.t / Math.max(0.01, ew.dur), 0, 1);
      if (areaVis(ew.x, ew.y, ew.r)) {
      ctx.save();
      ctx.fillStyle = "rgba(250,204,21,.20)";
      ctx.beginPath(); ctx.arc(ew.x, ew.y, ew.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(250,204,21,.34)";
      ctx.beginPath(); ctx.arc(ew.x, ew.y, ew.r * epB, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.beginPath(); ctx.arc(ew.x, ew.y, ew.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      }
    }
    if (h.archetype === "tank" && h.brickRChannel) {
      var ch = h.brickRChannel, ha = ch.halfArc || (Math.PI / 6);
      if (areaVis(h.x, h.y, ch.r)) {
      ctx.save();
      if (ch.t < (ch.windupDur || 0)) {
        var wp = clamp(ch.t / Math.max(0.01, ch.windupDur), 0, 1);
        ctx.fillStyle = "rgba(251,146,60,.18)";
        ctx.beginPath(); ctx.moveTo(h.x, h.y);
        ctx.arc(h.x, h.y, ch.r, ch.angle - ha, ch.angle + ha); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(250,204,21,.34)";
        ctx.beginPath(); ctx.moveTo(h.x, h.y);
        ctx.arc(h.x, h.y, ch.r * wp, ch.angle - ha, ch.angle + ha); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = h.team === "red" ? "#ff465e" : "#fde047"; ctx.lineWidth = 3.2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath(); ctx.moveTo(h.x, h.y);
        ctx.arc(h.x, h.y, ch.r, ch.angle - ha, ch.angle + ha); ctx.closePath(); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = h.team === "red" ? "rgba(251,113,133,.20)" : "rgba(56,189,248,.22)";
        ctx.beginPath(); ctx.moveTo(h.x, h.y);
        ctx.arc(h.x, h.y, ch.r, ch.angle - ha, ch.angle + ha); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 3.5; ctx.stroke();
        var pullWave = 1 - ((now / 420) % 1);
        ctx.strokeStyle = "rgba(253,224,71,.75)"; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(h.x, h.y, Math.max(24, ch.r * pullWave), ch.angle - ha, ch.angle + ha); ctx.stroke();
        var pullWave2 = 1 - (((now / 420) + 0.5) % 1);
        ctx.strokeStyle = "rgba(125,211,252,.65)"; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(h.x, h.y, Math.max(24, ch.r * pullWave2), ch.angle - ha, ch.angle + ha); ctx.stroke();
      }
      ctx.restore();
      }
    }
    if (h.peachChannelR && areaVis(h.x, h.y, 260)) {
      var chP = clamp(h.peachChannelR.t / h.peachChannelR.dur, 0, 1);
      var chR = 44 + chP * 216;
      ctx.save();
      ctx.fillStyle = "rgba(244,114,182,.13)";
      ctx.beginPath(); ctx.arc(h.x, h.y, chR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(244,114,182,.9)"; ctx.lineWidth = 4;
      ctx.setLineDash([16, 11]); ctx.lineDashOffset = -now / 34;
      ctx.beginPath(); ctx.arc(h.x, h.y, chR, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(253,224,71,.75)"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(h.x, h.y, Math.max(30, chR - 26), 0, Math.PI * 2); ctx.stroke();
      for (var pet = 0; pet < 10; pet++) {
        var petA = now / 520 + pet * Math.PI * 2 / 10;
        ctx.fillStyle = pet % 2 ? "#f9a8d4" : "#fde047";
        ctx.beginPath();
        ctx.ellipse(h.x + Math.cos(petA) * chR, h.y + Math.sin(petA) * chR,
          9, 5, petA, 0, Math.PI * 2);
        ctx.fill();
      }
      if (casterVis) {
        ctx.font = "900 15px 'PingFang TC','Microsoft JhengHei',sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(80,10,40,.75)";
        roundRect(h.x - 44, h.y + 36, 88, 21, 10); ctx.fill();
        ctx.fillStyle = "#fbcfe8";
        ctx.fillText("🍑 綻放吟唱中", h.x, h.y + 51);
      }
      ctx.restore();
    }
    if (h.archetype !== "kong") return;
    var edge = h.team === "red" ? "#ff465e" : "#38bdf8";
    if (h.kongWindup) {
      var kw = h.kongWindup, pr = clamp(kw.t / kw.dur, 0, 1);
      var kwMx = kw.ox + Math.cos(kw.angle) * kw.len * 0.5;
      var kwMy = kw.oy + Math.sin(kw.angle) * kw.len * 0.5;
      if (areaVis(kwMx, kwMy, kw.len * 0.5 + kw.halfW)) {
      // 任務十三：鎖定矩形警戒框（x 0..len、y -halfW..halfW），高亮依進度由後往前填滿
      ctx.save();
      ctx.translate(kw.ox, kw.oy); ctx.rotate(kw.angle);
      ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.20)" : "rgba(56,189,248,.20)";
      ctx.fillRect(0, -kw.halfW, kw.len, kw.halfW * 2);
      ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.38)" : "rgba(56,189,248,.38)";
      ctx.fillRect(0, -kw.halfW, kw.len * pr, kw.halfW * 2);
      ctx.strokeStyle = edge; ctx.lineWidth = 4;
      ctx.strokeRect(0, -kw.halfW, kw.len, kw.halfW * 2);
      ctx.restore();
      ctx.font = "30px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("🔨", kw.ox + Math.cos(kw.angle) * kw.len * pr,
                   kw.oy + Math.sin(kw.angle) * kw.len * pr - kw.halfW - 18);
      }
    }
    if (h.kongLaunch) {
      var kl = h.kongLaunch;
      if (areaVis(kl.targetX, kl.targetY, 170)) {
      ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.20)" : "rgba(56,189,248,.20)";
      ctx.beginPath(); ctx.arc(kl.targetX, kl.targetY, 170, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = edge; ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]); ctx.lineDashOffset = -now / 40;
      ctx.beginPath(); ctx.arc(kl.targetX, kl.targetY, 170, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(kl.targetX - 28, kl.targetY); ctx.lineTo(kl.targetX + 28, kl.targetY);
      ctx.moveTo(kl.targetX, kl.targetY - 28); ctx.lineTo(kl.targetX, kl.targetY + 28);
      ctx.stroke();
      ctx.font = "32px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("🚀", kl.targetX, kl.targetY - 184);
      }
      if (casterVis && kl.phase === "cast") {
        var cp = clamp(kl.t / kl.castDur, 0, 1);
        ctx.strokeStyle = "rgba(251,146,60,.9)"; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(h.x, h.y + 21, 44, 16, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "#fde047"; ctx.lineWidth = 6; ctx.lineCap = "round";
        ctx.beginPath(); ctx.arc(h.x, h.y - 8, 42, -Math.PI / 2, -Math.PI / 2 + cp * Math.PI * 2); ctx.stroke();
        ctx.font = "30px sans-serif"; ctx.textAlign = "center";
        ctx.fillText("🚀", h.x, h.y - 58);
      }
    }
  });
}
/* 任務三十普攻距離圈（全英雄）：按住普攻（attackPressed/input.atkHeld）
   持續顯示、放開消失，有無目標皆顯示；技能/瞬移瞄準中（aiming）隱藏
   不疊加。半徑即時 heroStats(p).range（遊俠開 R +35 同步），淡白虛線
   輕量繪製（無陰影/漸層，LOW_FX 友好）。 */
function drawAttackRange(now) {
  if (!G || G.mode !== "playing" || !G.player || !G.player.alive) return;
  var pressed = (typeof attackPressed !== "undefined" && attackPressed) ||
    (typeof input !== "undefined" && input && input.atkHeld);
  if (!pressed) return;
  if (typeof aiming !== "undefined" && aiming) return;   // 瞄準指示器優先
  var p = G.player;
  var r = heroStats(p).range;
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.42)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}
function drawAimIndicator(now) {
  if (!aiming || G.mode !== "playing" || !G.player.alive) return;
  var p = G.player;
  /* 任務二十五瞬移瞄準：玩家半徑 96 淡青虛線射程圈＋箭頭至落點＋落點圈
     （半徑 h.r）；computeFlickerTarget 與 castFlicker 同函式，預覽=實際。
     clamped（撞 WORLD 邊界/塔/主堡推開）落點琥珀橘＋raw->修正淡紅虛線，
     未夾制青金/金白；拖回取消區紅色 ✕（同技能取消）。 */
  if (aiming.key === "flicker") {
    var faim = aiming.aim, fcancel = aiming.cancel;
    var res = computeFlickerTarget(p, faim.angle, FLICKER_DIST);
    ctx.save();
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = fcancel ? "rgba(255,70,94,.75)" : "rgba(165,243,252,.65)";
    ctx.lineWidth = 2.5; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -now / 40;
    ctx.beginPath(); ctx.arc(p.x, p.y, FLICKER_DIST, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (res.clamped && !fcancel) {
      ctx.strokeStyle = "rgba(255,120,130,.8)"; ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(res.rawX, res.rawY); ctx.lineTo(res.x, res.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255,120,130,.55)";
      ctx.beginPath(); ctx.arc(res.rawX, res.rawY, p.r, 0, Math.PI * 2); ctx.stroke();
    }
    var fcol = fcancel ? "#ff465e" : (res.clamped ? "#f59e0b" : "#fde68a");
    var ffill = fcancel ? "rgba(255,70,90,.20)" : (res.clamped ? "rgba(245,158,11,.24)" : "rgba(103,232,249,.22)");
    var adx = res.x - p.x, ady = res.y - p.y;
    var adist = Math.sqrt(adx * adx + ady * ady);
    if (adist > 8) {
      var aux = adx / adist, auy = ady / adist, apx = -auy, apy = aux;
      var tipX = res.x - aux * (p.r * 0.4), tipY = res.y - auy * (p.r * 0.4);
      ctx.fillStyle = ffill; ctx.strokeStyle = fcol; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x + apx * 9, p.y + apy * 9);
      ctx.lineTo(tipX + apx * 9, tipY + apy * 9);
      ctx.lineTo(tipX + apx * 20, tipY + apy * 20);
      ctx.lineTo(res.x, res.y);
      ctx.lineTo(tipX - apx * 20, tipY - apy * 20);
      ctx.lineTo(tipX - apx * 9, tipY - apy * 9);
      ctx.lineTo(p.x - apx * 9, p.y - apy * 9);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = ffill; ctx.strokeStyle = fcol; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(res.x, res.y, p.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = fcancel ? "#ff465e" : "#ffffff"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(res.x, res.y, Math.max(6, p.r - 8), 0, Math.PI * 2); ctx.stroke();
    ctx.font = "900 15px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center"; ctx.fillStyle = fcol;
    ctx.fillText(fcancel ? "✕ 取消" : (res.clamped ? "✨ 落點修正" : "✨ 瞬移"), res.x, res.y - p.r - 10);
    if (fcancel) {
      ctx.strokeStyle = "#ff465e"; ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(p.x - 26, p.y - 62); ctx.lineTo(p.x + 26, p.y - 10);
      ctx.moveTo(p.x + 26, p.y - 62); ctx.lineTo(p.x - 26, p.y - 10);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  var def = skillDef(p, aiming.key), aim = aiming.aim;
  var cancel = aiming.cancel;
  var fill = cancel ? "rgba(255,70,90,.22)" : "rgba(86,200,255,.26)";
  var edge = cancel ? "#ff465e" : "#7dd3fc";
  ctx.save();
  ctx.lineJoin = "round";
  function circle(x, y, r, dashed) {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 3.5;
    if (dashed) ctx.setLineDash([12, 9]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  function arrow(angle, len, width) {
    var ex = p.x + Math.cos(angle) * len, ey = p.y + Math.sin(angle) * len;
    var px = -Math.sin(angle), py = Math.cos(angle);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p.x + px * width, p.y + py * width);
    ctx.lineTo(ex + px * width, ey + py * width);
    ctx.lineTo(ex + px * (width + 20), ey + py * (width + 20));
    ctx.lineTo(p.x + Math.cos(angle) * (len + 44), p.y + Math.sin(angle) * (len + 44));
    ctx.lineTo(ex - px * (width + 20), ey - py * (width + 20));
    ctx.lineTo(ex - px * width, ey - py * width);
    ctx.lineTo(p.x - px * width, p.y - py * width);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 3; ctx.stroke();
  }
  if (p.archetype === "fox" && aiming.key === "r") {
    // 任務三十五火狐 R 五段三輪：460x120 切 5 段（重疊 8）由近到遠
    // 推進、重複 3 輪；指示器畫出五段分界與段號，箭頭指向遠端
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(aim.angle);
    var foxSegs = [[0, 100], [92, 192], [184, 284], [276, 376], [368, 460]];
    foxSegs.forEach(function (seg, si) {
      ctx.fillStyle = cancel ? "rgba(255,70,90,.22)"
        : (si % 2 ? "rgba(251,146,60,.30)" : "rgba(86,200,255,.26)");
      ctx.fillRect(seg[0], -60, seg[1] - seg[0], 120);
      ctx.strokeStyle = cancel ? "rgba(255,70,94,.75)" : "rgba(251,146,60,.85)";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(seg[0], -60, seg[1] - seg[0], 120);
      ctx.fillStyle = edge;
      ctx.font = "900 19px 'PingFang TC','Microsoft JhengHei',sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(si + 1), (seg[0] + seg[1]) / 2, 7);
    });
    ctx.strokeStyle = edge; ctx.lineWidth = 3.5;
    ctx.strokeRect(0, -60, 460, 120);
    ctx.strokeStyle = cancel ? "rgba(255,70,94,.55)" : "rgba(251,146,60,.8)";
    ctx.lineWidth = 2.5; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -now / 30;
    ctx.strokeRect(8, -52, 444, 104);
    ctx.setLineDash([]);
    ctx.fillStyle = edge;
    ctx.font = "900 18px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("💥 五段 × 3 輪", 230, -72);
    ctx.beginPath();
    ctx.moveTo(414, -22); ctx.lineTo(452, 0); ctx.lineTo(414, 22);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (def.aim === "rect") {
    // 任務十三森喜鋼 E：前方矩形讀 def（任務二十四 136x112，拖曳同 line 只旋轉方向，拖回中心取消）
    var rLen = def.aimLength || 136, rHalf = (def.aimWidth || 112) / 2;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(aim.angle);
    ctx.fillStyle = fill;
    ctx.fillRect(0, -rHalf, rLen, rHalf * 2);
    ctx.strokeStyle = edge; ctx.lineWidth = 3.5;
    ctx.strokeRect(0, -rHalf, rLen, rHalf * 2);
    // 前方指向箭頭
    ctx.fillStyle = edge;
    ctx.beginPath();
    ctx.moveTo(rLen - 34, -20); ctx.lineTo(rLen + 16, 0); ctx.lineTo(rLen - 34, 20);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (def.aim === "line") {
    // 任務二十九：薩姆斯 R 雷射指示器半寬 40（440x80）；v1.1-d：影刃 Q 箭尖精確對齊命中距離（194 / 305）
    if (p.archetype === "assassin" && aiming.key === "q") {
      var isYoneQ2 = (p.yoneQStacks || 0) >= 2 && G.time < (p.yoneQStackUntil || 0);
      var qTipLen = isYoneQ2 ? 305 : (def.aimLength || 194);
      var qLineW = isYoneQ2 ? 32 : 16;
      arrow(aim.angle, Math.max(24, qTipLen - 44), qLineW);
    } else {
      var lineLen = def.aimLength || 390;
      var lineW = (p.archetype === "samus" && aiming.key === "r") ? 40 : 15;
      arrow(aim.angle, lineLen, lineW);
    }
    if (def.aimRadius)   // 任務二十六碧姬 W：終點爆炸半徑 90 圈
      circle(p.x + Math.cos(aim.angle) * (def.aimLength || 165),
             p.y + Math.sin(aim.angle) * (def.aimLength || 165), def.aimRadius, true);
  } else if (def.aim === "fan") {
    var fanR = def.aimRadius || 155;
    var fanHalf = (p.archetype === "tank" && aiming.key === "r") ? (Math.PI / 6) : 1.0;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, fanR, aim.angle - fanHalf, aim.angle + fanHalf);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 3.5; ctx.stroke();
    arrow(aim.angle, Math.min(120, fanR - 40), 7);
  } else if (def.aim === "dash") {
    var dashLen = ARCHETYPES[p.archetype].dashDist;
    arrow(aim.angle, Math.max(40, dashLen - 34), 17);
    circle(p.x + Math.cos(aim.angle) * dashLen, p.y + Math.sin(aim.angle) * dashLen, 30, false);
  } else if (def.aim === "area") {
    var castRange = def.castRange || 420;
    var areaR = def.aimRadius || 175;
    var tx = clamp(aim.x, 46, WORLD.w - 46), ty = clamp(aim.y, 60, WORLD.h - 60);
    var d = distXY(p.x, p.y, tx, ty);
    if (d > castRange) { tx = p.x + (tx - p.x) / d * castRange; ty = p.y + (ty - p.y) / d * castRange; }
    if (castRange > 700) {
      // 任務十一全場支援（猩猩 R 2600）：不畫巨型射程圈（會整屏染色），
      // 改虛線連玩家至落點 + 落點警戒圈，相機已平移至落點預覽
      ctx.strokeStyle = edge; ctx.lineWidth = 3;
      ctx.setLineDash([16, 12]); ctx.lineDashOffset = -now / 30;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "30px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("🚀", tx, ty - areaR - 14);
    } else circle(p.x, p.y, castRange, true);
    circle(tx, ty, areaR, false);
    ctx.strokeStyle = edge; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tx - 26, ty); ctx.lineTo(tx + 26, ty);
    ctx.moveTo(tx, ty - 26); ctx.lineTo(tx, ty + 26);
    ctx.stroke();
  } else { // self
    var r = def.aimRadius || 160;
    circle(p.x, p.y, r, false);
    ctx.strokeStyle = edge; ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 8]); ctx.lineDashOffset = -now / 30;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.66, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (cancel) {
    ctx.strokeStyle = "#ff465e"; ctx.lineWidth = 7; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p.x - 26, p.y - 62); ctx.lineTo(p.x + 26, p.y - 10);
    ctx.moveTo(p.x + 26, p.y - 62); ctx.lineTo(p.x - 26, p.y - 10);
    ctx.stroke();
  }
  ctx.restore();
}
function applyRenderInterp(alpha) {
  if (!G || !G.online || typeof alpha !== "number" || alpha >= 0.999) return null;
  var a = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
  var snap = (typeof RENDER_TELEPORT_SNAP === "number" ? RENDER_TELEPORT_SNAP : 150);
  var snapSq = snap * snap;
  var saved = [];
  function interpList(list) {
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      var u = list[i];
      if (!u || typeof u._prevX !== "number" || typeof u._prevY !== "number") continue;
      var dx = u.x - u._prevX, dy = u.y - u._prevY;
      if (!u.moving && (u.dashTime || 0) <= 0 && dx * dx + dy * dy < 64) continue;
      if (dx * dx + dy * dy <= snapSq) {
        saved.push([u, u.x, u.y]);
        u.x = u._prevX + dx * a;
        u.y = u._prevY + dy * a;
      }
    }
  }
  interpList(G.heroes);
  interpList(G.minions);
  interpList(G.monsters);
  interpList(G.projectiles);
  return saved;
}
function restoreRenderInterp(saved) {
  if (!saved) return;
  for (var i = 0; i < saved.length; i++) {
    saved[i][0].x = saved[i][1];
    saved[i][0].y = saved[i][2];
  }
}
function render(now) {
  var _interpSaved = applyRenderInterp(G ? G.renderAlpha : 1);
  try {
  var dprX = VW > 0 ? cv.width / VW : DPR, dprY = VH > 0 ? cv.height / VH : DPR;
  ctx.setTransform(dprX, 0, 0, dprY, 0, 0);
  ctx.fillStyle = "#26573d";   // 與斜向草地同色系
  ctx.fillRect(0, 0, VW + 1, VH + 1);
  var s = viewScale();
  var shakeMag = G.mode === "playing" ? Math.min(7, G.cam.shake || 0) : (G.cam.shake || 0);
  var shakeX = shakeMag > 0 ? (Math.random() * 2 - 1) * shakeMag : 0;
  var shakeY = shakeMag > 0 ? (Math.random() * 2 - 1) * shakeMag : 0;
  ctx.translate(VW / 2 + shakeX, VH / 2 + shakeY);
  ctx.scale(s, s);
  ctx.translate(-G.cam.x, -G.cam.y);

  var localTeam = (G && G.player && G.player.team) ? G.player.team : "blue";
  drawMap(now);
  if (typeof drawBushes === "function") drawBushes(ctx, now, localTeam);
  drawAttackRange(now);   // 任務三十：普攻距離圈（瞄準中自動隱藏）
  drawAimIndicator(now);
  drawKongTelegraphs(now);
  // 大招預警圈與技能特效（依視野／草叢規則隱藏不可見的敵方自身強化與位移殘影）
  G.aoes.forEach(function (a) {
    if (typeof isAoeVisibleToTeam === "function" && !isAoeVisibleToTeam(localTeam, a)) return;
    if (a.kind === "meteor" && !a.fired) {
      var ratio = clamp(a.t / a.dur, 0, 1);
      var mg = ctx.createRadialGradient(a.x, a.y, 4, a.x, a.y, a.r);
      mg.addColorStop(0, a.team === "red" ? "rgba(255,70,94,.36)" : "rgba(232,121,249,.34)");
      mg.addColorStop(1, a.team === "red" ? "rgba(255,50,70,.12)" : "rgba(168,85,247,.12)");
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = a.team === "red" ? "rgba(255,50,70,.34)" : "rgba(232,121,249,.32)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * ratio, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = a.team === "red" ? "#ff465e" : "#e879f9";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(4, a.r * ratio), 0, Math.PI * 2); ctx.stroke();
      ctx.font = "30px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(a.icon || "💥", a.x, a.y - a.r * (1 - ratio) - 26);
    } else if (a.kind === "lianggeQ" && !a.fired) {
      var lq = clamp(a.t / Math.max(0.01, a.dur), 0, 1);
      ctx.save();
      ctx.fillStyle = "rgba(192,132,252,.18)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(232,121,249,.32)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * lq, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#e879f9"; ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]); ctx.lineDashOffset = -now / 28;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * lq, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } else if (a.kind === "slash") {
      var prog = clamp(a.t / a.dur, 0, 1);
      var arc = a.arc || 2.1;
      var sa0 = a.angle - arc / 2, sa1 = sa0 + arc * Math.min(1, prog * 1.6);
      var sg = ctx.createRadialGradient(a.x, a.y, a.r * 0.2, a.x, a.y, a.r);
      sg.addColorStop(0, "rgba(255,255,255,0)");
      sg.addColorStop(0.6, TEAM[a.team].main);
      sg.addColorStop(1, TEAM[a.team].light);
      ctx.fillStyle = sg;
      ctx.globalAlpha = 0.48 * (1 - prog);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.arc(a.x, a.y, a.r, sa0, sa1);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.72 * (1 - prog);
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * 0.96, sa0, sa1); ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (a.kind === "whirl") {
      var cx2 = a.follow ? a.follow.x : a.x, cy2 = a.follow ? a.follow.y : a.y;
      var wp = clamp(a.t / a.dur, 0, 1);
      ctx.strokeStyle = TEAM[a.team].light;
      for (var wi = 0; wi < 3; wi++) {
        ctx.globalAlpha = 0.75 * (1 - wp);
        ctx.lineWidth = 10 - wi * 2.5;
        ctx.beginPath();
        ctx.arc(cx2, cy2, a.r * (0.45 + wi * 0.26), now / 60 + wi * 2.1, now / 60 + wi * 2.1 + 3.6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (a.kind === "kongSlam") {
      // 任務十三 E 槌擊裂紋：矩形塵土底色＋放射裂線，隨時間淡出
      var sp = clamp(a.t / a.dur, 0, 1);
      ctx.save();
      ctx.translate(a.x, a.y); ctx.rotate(a.angle);
      ctx.globalAlpha = 0.5 * (1 - sp);
      ctx.fillStyle = "#d6a05a";
      ctx.fillRect(0, -a.halfW, a.len, a.halfW * 2);
      ctx.globalAlpha = 0.85 * (1 - sp);
      ctx.strokeStyle = "#7c4a21"; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.beginPath();
      for (var ci = 0; ci < 6; ci++) {
        var cx3 = 30 + ci * 32, cy3 = (ci % 3 - 1) * 30;
        ctx.moveTo(cx3, cy3);
        ctx.lineTo(cx3 + 26, cy3 + (ci % 2 ? -18 : 18));
        ctx.lineTo(cx3 + 44, cy3 + (ci % 2 ? -6 : 6));
      }
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    } else if (a.kind === "yoneThrust") {
      var tp = clamp(a.t / a.dur, 0, 1);
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.angle);
      ctx.globalAlpha = 1 - tp;
      ctx.fillStyle = "rgba(226,232,240,.55)";
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(a.len, 0); ctx.lineTo(0, 10); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(a.len, 0); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "yoneWSlash") {
      var wp = clamp(a.t / a.dur, 0, 1);
      ctx.save(); ctx.globalAlpha = 1 - wp;
      ctx.fillStyle = "rgba(225,29,72,.26)";
      ctx.beginPath(); ctx.moveTo(a.x, a.y);
      ctx.arc(a.x, a.y, a.r, a.angle - a.arc / 2, a.angle + a.arc / 2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#fda4af"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * (0.85 + 0.15 * wp), a.angle - a.arc / 2, a.angle + a.arc / 2); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "yoneRSlash") {
      var rp2 = clamp(a.t / a.dur, 0, 1);
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.angle);
      ctx.globalAlpha = 1 - rp2;
      ctx.fillStyle = "rgba(225,29,72,.35)";
      ctx.fillRect(0, -a.halfW, a.len, a.halfW * 2);
      ctx.strokeStyle = "#fda4af"; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(a.len, -12); ctx.moveTo(0, 12); ctx.lineTo(a.len, 12); ctx.stroke();
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(a.len, 0); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "sheikBlast") {
      var sp = clamp(a.t / a.dur, 0, 1);
      ctx.globalAlpha = 1 - sp;
      ctx.fillStyle = "rgba(168,85,247,.24)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * (0.35 + 0.65 * sp), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#a855f7"; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(5, a.r * sp), 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(4, a.r * sp * 0.72), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (a.kind === "peachBump" || a.kind === "peachBloom") {
      // 任務二十六碧姬 W 衝擊 / R 綻放：粉金擴散環＋花瓣點
      var pp = clamp(a.t / a.dur, 0, 1);
      ctx.globalAlpha = 1 - pp;
      ctx.fillStyle = "rgba(244,114,182,.20)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * (0.35 + 0.65 * pp), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#f472b6"; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(5, a.r * pp), 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(4, a.r * pp * 0.78), 0, Math.PI * 2); ctx.stroke();
      for (var pet2 = 0; pet2 < 8; pet2++) {
        var petA2 = pet2 * Math.PI * 2 / 8 + pp * 1.4;
        ctx.fillStyle = pet2 % 2 ? "#f9a8d4" : "#fde047";
        ctx.beginPath();
        ctx.ellipse(a.x + Math.cos(petA2) * a.r * pp, a.y + Math.sin(petA2) * a.r * pp,
          10, 5.5, petA2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (a.kind === "samusBomb") {
      // 任務二十八變形球炸彈（二十九圖示置中）：橘紅警戒圈半徑 95，
      // 核心球與 💣 圖示精確繪於警戒圈正中心 (a.x, a.y) 無偏移；
      // 閃爍隨 0.50s 引信（a.dur，任務三十）逼近加速、內圈收縮顯示倒數進度
      var bombP = clamp(a.t / a.dur, 0, 1);
      var blink = Math.sin(now / (90 - bombP * 62)) > 0;
      ctx.fillStyle = blink ? "rgba(249,115,22,.30)" : "rgba(249,115,22,.16)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = blink ? "#f97316" : "#fdba74"; ctx.lineWidth = 4;
      ctx.setLineDash([13, 9]); ctx.lineDashOffset = -now / 30;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(56,189,248,.8)"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * (1 - bombP), 0, Math.PI * 2); ctx.stroke();
      ctx.shadowColor = "#f97316"; ctx.shadowBlur = LOW_FX ? 0 : 16;
      ctx.fillStyle = blink ? "#fb923c" : "#f97316";
      ctx.beginPath(); ctx.arc(a.x, a.y, 16 + bombP * 4, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#fff7ed"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, 16 + bombP * 4, 0, Math.PI * 2); ctx.stroke();
      ctx.font = "22px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("💣", a.x, a.y);
      ctx.textBaseline = "alphabetic";
    } else if (a.kind === "foxAfterimage") {
      // 任務三十二火狐 W 殘影：淡藍半透明狐形剪影（耳/身/尾）快速淡出
      var aiP = clamp(a.t / a.dur, 0, 1);
      ctx.save();
      ctx.translate(a.x, a.y - 6); ctx.rotate(a.angle || 0);
      ctx.globalAlpha = 0.55 * (1 - aiP);
      ctx.fillStyle = "#7dd3fc";
      ctx.beginPath(); ctx.ellipse(-34, 8, 20, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(10, -14, 12, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -22); ctx.lineTo(-4, -40); ctx.lineTo(9, -27);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(16, -22); ctx.lineTo(20, -40); ctx.lineTo(24, -25);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    } else if (a.kind === "foxBombBlast") {
      // 任務三十五轟炸爆炸火光：該段橘黃閃光＋白芯邊，0.34s 淡出
      var blastP = clamp(a.t / a.dur, 0, 1);
      ctx.save();
      ctx.translate(a.x, a.y); ctx.rotate(a.angle || 0);
      ctx.globalAlpha = 0.75 * (1 - blastP);
      ctx.fillStyle = "#fb923c";
      ctx.fillRect(a.seg0, -a.halfW, a.seg1 - a.seg0, a.halfW * 2);
      ctx.globalAlpha = 0.55 * (1 - blastP);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(a.seg0 + 14, -a.halfW + 14,
        (a.seg1 - a.seg0) - 28, a.halfW * 2 - 28);
      ctx.globalAlpha = 1 - blastP;
      ctx.strokeStyle = "#fff7ed"; ctx.lineWidth = 4;
      ctx.strokeRect(a.seg0, -a.halfW, a.seg1 - a.seg0, a.halfW * 2);
      ctx.restore();
      ctx.globalAlpha = 1;
    } else if (a.kind === "sheikSmoke") {
      // 任務三十四希克煙霧：半徑 160 暗紫霧團＋旋轉煙弧，
      // 最後 0.64s 淡出；LOW_FX 減少煙弧數
      var smokeP = clamp(a.t / a.dur, 0, 1);
      var smokeA = smokeP > 0.8 ? (1 - smokeP) / 0.2 : 1;
      ctx.save(); ctx.globalAlpha = smokeA;
      ctx.fillStyle = "rgba(76,29,149,.35)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(168,85,247,.20)";
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r * 0.72, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(45,212,191,.85)"; ctx.lineWidth = 3.5;
      ctx.setLineDash([16, 11]); ctx.lineDashOffset = -now / 36;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      var smokeArcs = LOW_FX ? 4 : 8;
      for (var sai = 0; sai < smokeArcs; sai++) {
        var sa0 = now / 640 + sai * Math.PI * 2 / smokeArcs;
        ctx.strokeStyle = sai % 2 ? "rgba(216,180,254,.55)" : "rgba(45,212,191,.5)";
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r * (0.42 + (sai % 3) * 0.2), sa0, sa0 + 1.15);
        ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "sheikAfterimage") {
      // 任務三十三希克殘影：淡紫半透明剪影（頭巾/身）快速淡出
      var saiP = clamp(a.t / a.dur, 0, 1);
      ctx.save();
      ctx.translate(a.x, a.y - 6); ctx.rotate(a.angle || 0);
      ctx.globalAlpha = 0.55 * (1 - saiP);
      ctx.fillStyle = "#c084fc";
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(10, -14, 12, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-2, -24); ctx.lineTo(6, -42); ctx.lineTo(18, -24);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "sheikSlash") {
      // 任務三十三影舞刀光：紫青雙弧掃過前方，最後一斬金色加強
      var slashP = clamp(a.t / a.dur, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.9 * (1 - slashP);
      ctx.lineCap = "round";
      ctx.strokeStyle = a.final ? "#f59e0b" : "#a855f7";
      ctx.lineWidth = a.final ? 9 : 7;
      ctx.beginPath();
      ctx.arc(a.x, a.y - 8, 58, a.angle - 1.15 + slashP * 0.7,
              a.angle + 0.35 + slashP * 0.7);
      ctx.stroke();
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(a.x, a.y - 8, 46, a.angle - 1.0 + slashP * 0.7,
              a.angle + 0.5 + slashP * 0.7);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y - 8, 64, a.angle - 0.8 + slashP * 0.7,
              a.angle + 0.2 + slashP * 0.7);
      ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (a.kind === "heroAfterimage") {
      var haiP = clamp(a.t / a.dur, 0, 1);
      var asp = a.archetype ? getHeroSprite(a.archetype) : null;
      if (asp) {
        var ar = (a.archetype === "tank" || a.archetype === "kong") ? 27 : 25;
        var abox = ar * 2.18;
        var asc = Math.min(abox / asp.w, abox / asp.h);
        var adw = asp.w * asc, adh = asp.h * asc;
        ctx.save();
        ctx.translate(a.x, a.y - 4);
        ctx.globalAlpha = 0.42 * (1 - haiP);
        ctx.drawImage(asp.flashCanvas || asp.canvas, -adw / 2, -adh / 2, adw, adh);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else {
        var haiCol = a.color || TEAM[a.team].main;
        ctx.save();
        ctx.translate(a.x, a.y - 6); ctx.rotate(a.angle || 0);
        ctx.globalAlpha = 0.48 * (1 - haiP);
        ctx.fillStyle = haiCol;
        ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(9, -12, 10.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    } else if (a.kind === "ring") {
      var rp = clamp(a.t / a.dur, 0, 1);
      var rr = Math.max(4, a.r * rp);
      var rg = ctx.createRadialGradient(a.x, a.y, rr * 0.25, a.x, a.y, rr);
      rg.addColorStop(0, "rgba(255,255,255,0)");
      rg.addColorStop(0.75, TEAM[a.team].main);
      rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = 0.28 * (1 - rp);
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(a.x, a.y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = TEAM[a.team].main;
      ctx.globalAlpha = 1 - rp;
      ctx.lineWidth = 7.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.globalAlpha = 0.65 * (1 - rp);
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(a.x, a.y, rr * 0.94, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });
  // 任務二十六大桃子：柔光脈動＋🍑＋剩餘壽命淡出（最後 2 秒）
  (G.pickups || []).forEach(function (pk) {
    if (!pk.alive) return;
    var remain = pk.expires - G.time;
    var alpha = remain < 2 ? clamp(remain / 2, 0.15, 1) : 1;
    var pulse2 = 1 + Math.sin(now / 240 + pk.x) * 0.12;
    var bob2 = Math.sin(now / 380 + pk.y) * 3;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.beginPath(); ctx.ellipse(pk.x + 3, pk.y + 16, 24, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = "#f472b6"; ctx.shadowBlur = LOW_FX ? 0 : 24;
    ctx.fillStyle = "rgba(244,114,182,.30)";
    ctx.beginPath(); ctx.arc(pk.x, pk.y - 6 + bob2, 30 * pulse2, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(253,224,71,.9)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(pk.x, pk.y + 15, 27 * pulse2, 9.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.font = Math.round(38 * pulse2) + "px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("🍑", pk.x, pk.y + 8 + bob2);
    ctx.restore();
  });
  G.structures.forEach(function (st) { drawStructure(st, now); });
  (G.monsters || []).forEach(function (mon) {
    if (!mon || mon.alive) return;
    if (mon.isEpic || mon.side === localTeam || typeof isPointVisibleToTeam !== "function" || isPointVisibleToTeam(localTeam, mon.homeX, mon.homeY)) {
      drawMonster(mon, now);
    }
  });
  var units = G.minions.filter(function (m) {
      return m.alive && (m.team === localTeam || typeof canTeamSee !== "function" || canTeamSee(localTeam, m));
    })
    .concat(G.heroes.filter(function (h) {
      return h.alive && (h.team === localTeam || typeof canTeamSee !== "function" || canTeamSee(localTeam, h));
    }));
  (G.monsters || []).forEach(function (mon) {
    if (mon && mon.alive && (typeof isPointVisibleToTeam !== "function" || isPointVisibleToTeam(localTeam, mon.x, mon.y))) {
      units.push(mon);
    }
  });
  units.sort(function (a, b) { return a.y - b.y; });
  units.forEach(function (u) {
    if (u.kind === "hero") drawHero(u, now);
    else if (u.kind === "monster") drawMonster(u, now);
    else drawMinion(u, now);
  });
  // 任務三十三影針印記：目標頭頂紫青菱形＋層數，4 層紅金斬殺環（僅顯示可見目標）
  G.heroes.forEach(function (h) {
    if (!h.alive || h.archetype !== "sheik" || !h.sheikMarks) return;
    for (var mk in h.sheikMarks) {
      var mm = h.sheikMarks[mk], tu = mm.target;
      if (!tu || !tu.alive || G.time >= mm.until) continue;
      if (tu.team !== localTeam && typeof canTeamSee === "function" && !canTeamSee(localTeam, tu)) continue;
      var full = mm.stacks >= 6;
      if (full) {
        ctx.save();
        ctx.strokeStyle = Math.sin(now / 90) > 0 ? "#ef4444" : "#f59e0b";
        ctx.lineWidth = 4;
        ctx.setLineDash([12, 8]); ctx.lineDashOffset = -now / 30;
        ctx.beginPath();
        ctx.ellipse(tu.x, tu.y + 20, 42, 15, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      var mx = tu.x, my = tu.y - (tu.kind === "hero" ? 96 : 58);
      ctx.save();
      ctx.shadowColor = full ? "#f59e0b" : "#a855f7";
      ctx.shadowBlur = LOW_FX ? 0 : 12;
      ctx.fillStyle = full ? "#f59e0b" : "#a855f7";
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mx, my - 13); ctx.lineTo(mx + 10, my);
      ctx.lineTo(mx, my + 13); ctx.lineTo(mx - 10, my);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 13px 'PingFang TC','Microsoft JhengHei',sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(mm.stacks), mx, my + 0.5);
      ctx.textBaseline = "alphabetic";
      ctx.restore();
    }
  });
  // 任務十二泉水雷射光束（粗亮線 + 白色芯）
  (G.fountainBeams || []).forEach(function (b) {
    var ba = clamp(1 - b.t / b.dur, 0, 1);
    ctx.globalAlpha = ba;
    ctx.strokeStyle = TEAM[b.team].main; ctx.lineWidth = 7; ctx.lineCap = "round";
    ctx.shadowColor = TEAM[b.team].main; ctx.shadowBlur = LOW_FX ? 0 : 14;
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
    ctx.globalAlpha = 1;
  });
  // 任務二十八薩姆斯零式雷射（二十九 440x80）：多層青白光束＋終端火花（單位之上、投射物之下）
  G.heroes.forEach(function (h) {
    if (!h.alive || !h.samusBeam) return;
    var beam = h.samusBeam;
    var mz = getSamusMuzzleWorld(h, beam.angle);
    var bx = mz.x, by = mz.y;
    var beamVisLen = Math.max(60, beam.len - 50);
    if (h.team !== localTeam && typeof isAreaVisibleToTeam === "function" &&
        !isAreaVisibleToTeam(localTeam, bx + Math.cos(beam.angle) * beamVisLen * 0.5, by + Math.sin(beam.angle) * beamVisLen * 0.5, beamVisLen * 0.5 + beam.halfW)) return;
    var ex = bx + Math.cos(beam.angle) * beamVisLen, ey = by + Math.sin(beam.angle) * beamVisLen;
    ctx.save(); ctx.lineCap = "round";
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 26;
    ctx.strokeStyle = "rgba(56,189,248,.28)"; ctx.lineWidth = beam.halfW * 2;   // 任務二十九總寬 80
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = "rgba(56,189,248,.55)"; ctx.lineWidth = 50;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = Math.sin(now / 45) > 0 ? "#ffffff" : "#e0f2fe";
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    // 終端火花：放射短線＋白芯
    ctx.strokeStyle = "#bae6fd"; ctx.lineWidth = 3.5;
    for (var si = 0; si < 7; si++) {
      var sa = now / 130 + si * Math.PI * 2 / 7;
      var sl = 18 + (si % 3) * 9 + Math.sin(now / 60 + si) * 5;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex + Math.cos(sa) * sl, ey + Math.sin(sa) * sl);
      ctx.stroke();
    }
    ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 22;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(ex, ey, 13 + Math.sin(now / 55) * 3, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(bx, by, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  });
  // 任務三十五火狐 R 五段三輪轟炸（無戰機）：460x120 五段分界＋
  // 已炸段焦痕、下一段預警高亮（脈動虛線）＋落彈軌跡逼近該段
  G.heroes.forEach(function (h) {
    if (!h.alive || !h.foxSquadron) return;
    var squad = h.foxSquadron;
    if (h.team !== localTeam && typeof isAreaVisibleToTeam === "function" &&
        !isAreaVisibleToTeam(localTeam, squad.ox + Math.cos(squad.angle) * squad.len * 0.5, squad.oy + Math.sin(squad.angle) * squad.len * 0.5, squad.len * 0.5 + squad.halfW)) return;
    ctx.save();
    ctx.translate(squad.ox, squad.oy); ctx.rotate(squad.angle);
    ctx.fillStyle = h.team === "red" ? "rgba(255,50,70,.10)" : "rgba(251,146,60,.12)";
    ctx.fillRect(0, -squad.halfW, squad.len, squad.halfW * 2);
    ctx.strokeStyle = h.team === "red" ? "rgba(255,70,94,.65)" : "rgba(251,146,60,.7)";
    ctx.lineWidth = 3;
    ctx.strokeRect(0, -squad.halfW, squad.len, squad.halfW * 2);
    // 五段分界線（段區間重疊 8，取每段起點畫分隔）
    ctx.strokeStyle = "rgba(251,146,60,.45)"; ctx.lineWidth = 2;
    [92, 184, 276, 368].forEach(function (sx) {
      ctx.beginPath(); ctx.moveTo(sx, -squad.halfW);
      ctx.lineTo(sx, squad.halfW); ctx.stroke();
    });
    // 已轟炸焦痕：本輪已炸段深色半透明，輪數越多整區越深
    var doneInRound = squad.waves % 5;
    var roundsDone = Math.floor(squad.waves / 5);
    if (roundsDone > 0) {
      ctx.fillStyle = "rgba(41,37,36," + Math.min(0.36, roundsDone * 0.14).toFixed(3) + ")";
      ctx.fillRect(0, -squad.halfW, squad.len, squad.halfW * 2);
    }
    for (var dsi = 0; dsi < doneInRound; dsi++) {
      var dseg = squad.segments[dsi];
      ctx.fillStyle = "rgba(41,37,36,.30)";
      ctx.fillRect(dseg[0], -squad.halfW, dseg[1] - dseg[0], squad.halfW * 2);
    }
    // 下一段預警：該段脈動高亮框＋落彈軌跡（段間隔 .16s、輪間隔 .36s）
    if (squad.waves < 15) {
      var nseg = squad.segments[squad.waves];
      var waveAt = squad.waveTimes[squad.waves];
      var warnSpan = squad.waves === 0 ? 0.16
        : Math.max(0.16, waveAt - squad.waveTimes[squad.waves - 1]);
      var warnP = clamp(1 - (waveAt - squad.t) / warnSpan, 0, 1);
      var pulse = 0.55 + 0.45 * Math.sin(now / 70);
      ctx.fillStyle = "rgba(239,68,68," + (0.10 + 0.16 * warnP * pulse).toFixed(3) + ")";
      ctx.fillRect(nseg[0], -squad.halfW, nseg[1] - nseg[0], squad.halfW * 2);
      ctx.strokeStyle = "rgba(239,68,68," + (0.65 + 0.35 * pulse).toFixed(3) + ")";
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]); ctx.lineDashOffset = -now / 26;
      ctx.strokeRect(nseg[0], -squad.halfW, nseg[1] - nseg[0], squad.halfW * 2);
      ctx.setLineDash([]);
      // 落彈軌跡：炸彈斜落逼近該段（進度 warnP 由高空落至段內）
      var bombCount = LOW_FX ? 2 : 3;
      for (var bj = 0; bj < bombCount; bj++) {
        var bx = nseg[0] + (nseg[1] - nseg[0]) * (0.12 + bj * (0.76 / Math.max(1, bombCount - 1)));
        var by = (bj % 3 - 1) * 34;
        var drop = (1 - warnP) * 150;
        var bombX = bx - drop * 0.55, bombY = by - drop;
        ctx.strokeStyle = "rgba(253,224,71,.85)"; ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bombX - 34, bombY - 62);
        ctx.lineTo(bombX, bombY);
        ctx.stroke();
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = "#fb923c"; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(bombX, bombY, 13, 7, 1.05, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#fde047";
        ctx.beginPath(); ctx.arc(bombX + 6, bombY + 8, 3.5, 0, Math.PI * 2); ctx.fill();
        // 落點標記
        ctx.strokeStyle = "rgba(239,68,68,.8)"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(bx, by, 12 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = "#fecaca";
      ctx.font = "900 20px 'PingFang TC','Microsoft JhengHei',sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("💥 第" + (Math.floor(squad.waves / 5) + 1) + "輪 " +
        (squad.waves % 5 + 1) + "/5段", (nseg[0] + nseg[1]) / 2, -squad.halfW - 10);
    }
    ctx.restore();
  });
  // 投射物
  function drawProjTrail(p, col, baseW) {
    if (!p.trail || p.trail.length < 2) return;
    ctx.save(); ctx.lineCap = "round";
    ctx.strokeStyle = col;
    for (var ti = 1; ti < p.trail.length; ti++) {
      var tf = ti / (p.trail.length - 1);
      ctx.globalAlpha = 0.36 * tf;
      ctx.lineWidth = Math.max(1.2, baseW * tf);
      ctx.beginPath();
      ctx.moveTo(p.trail[ti - 1].x, p.trail[ti - 1].y);
      ctx.lineTo(p.trail[ti].x, p.trail[ti].y);
      ctx.stroke();
    }
    ctx.restore();
  }
  G.projectiles.forEach(function (p) {
    if (p.team !== localTeam && p.team !== "neutral" &&
        typeof isPointVisibleToTeam === "function" && !isPointVisibleToTeam(localTeam, p.x, p.y)) return;
    if (p.kind === "sheikNeedle") {
      drawProjTrail(p, "#a855f7", 4);
      // 任務三十三飛針：銀紫細長針身＋翠青針尾，依飛行方向旋轉
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0);
      ctx.shadowColor = "#a855f7"; ctx.shadowBlur = LOW_FX ? 0 : 12;
      ctx.strokeStyle = "#e9d5ff"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(16, 0); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#a855f7"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(10, 0); ctx.stroke();
      ctx.fillStyle = "#2dd4bf";
      ctx.beginPath();
      ctx.moveTo(-16, 0); ctx.lineTo(-24, -6); ctx.lineTo(-21, 0); ctx.lineTo(-24, 6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(16, 0, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.kind === "lianggeOrb") {
      ctx.save();
      ctx.shadowColor = "#e879f9"; ctx.shadowBlur = LOW_FX ? 0 : 18;
      ctx.fillStyle = "rgba(232,121,249,.45)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 1.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f5d0fe";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 0.85, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.kind === "brickHook") {
      if (p.source) {
        var hAng = p.source.facing || 0;
        var hfx = Math.cos(hAng), hfy = Math.sin(hAng);
        var ox = p.source.x + hfy * 22 + hfx * 22;
        var oy = p.source.y - 2 - hfx * 22 + hfy * 22;
        ctx.save();
        ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 4.5; ctx.setLineDash([7, 5]);
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0);
      ctx.shadowColor = "#facc15"; ctx.shadowBlur = LOW_FX ? 0 : 14;
      ctx.fillStyle = "#fde047"; ctx.strokeStyle = "#78350f"; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(18, 0); ctx.lineTo(-4, -14); ctx.lineTo(2, -5);
      ctx.lineTo(-10, -5); ctx.lineTo(-10, 5); ctx.lineTo(2, 5); ctx.lineTo(-4, 14);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      return;
    }
    if (p.kind === "yoneTornado") {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(now / 55);
      ctx.fillStyle = "rgba(224,242,254,.35)";
      ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 4;
      for (var ti = 0; ti < 3; ti++) {
        ctx.beginPath(); ctx.arc(0, 0, p.radius * (0.45 + ti * 0.24), ti * 2.1, ti * 2.1 + Math.PI * 1.25); ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (p.kind === "peachTurnip") {
      // 任務二十六白蘿蔔：白色蘿蔔身＋綠葉，依飛行方向旋轉；任務六十六放大 1.35 倍
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0); ctx.scale(1.35, 1.35);
      ctx.shadowColor = "#ffffff"; ctx.shadowBlur = LOW_FX ? 0 : 13;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fbcfe8";
      ctx.beginPath(); ctx.ellipse(5, -3, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#d6d3d1"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.quadraticCurveTo(24, 2, 29, 7); ctx.stroke();
      ctx.fillStyle = "#22c55e";
      [[-14, -8], [-17, 0], [-14, 8]].forEach(function (leaf) {
        ctx.beginPath(); ctx.ellipse(leaf[0], leaf[1], 9, 4.5, leaf[1] * 0.06, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
      return;
    }
    if (p.kind === "samusCharge") {
      drawProjTrail(p, "#38bdf8", p.radius * 1.15);
      // 蓄能能量球：青色外暈＋白芯，滿蓄外圍白脈動圈
      ctx.save();
      ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = LOW_FX ? 0 : 24;
      ctx.fillStyle = "rgba(56,189,248,.55)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 1.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius * 0.45, 0, Math.PI * 2); ctx.fill();
      if (p.fullCharge) {
        ctx.strokeStyle = Math.sin(now / 70) > 0 ? "#ffffff" : "#7dd3fc";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius + 7 + Math.sin(now / 70) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (p.kind === "samusMissile") {
      // 任務二十九追蹤導彈：最近 10 點漸細彎尾煙＋細長彈體/尾焰；
      // 鎖定目標旋轉紅準星＋導彈至目標淡紅虛線鎖定線
      if (p.trail && p.trail.length > 1) {
        ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
        for (var ti = 1; ti < p.trail.length; ti++) {
          var tFrac = ti / (p.trail.length - 1);   // 越近彈體越粗越亮
          ctx.strokeStyle = "rgba(251,146,60," + (0.10 + 0.55 * tFrac).toFixed(3) + ")";
          ctx.lineWidth = 1.5 + 7.5 * tFrac;
          ctx.beginPath();
          ctx.moveTo(p.trail[ti - 1].x, p.trail[ti - 1].y);
          ctx.lineTo(p.trail[ti].x, p.trail[ti].y);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (p.lockTarget && p.lockTarget.alive) {
        var lt = p.lockTarget;
        ctx.save();
        // 淡紅虛線鎖定線：導彈 -> 目標
        ctx.strokeStyle = "rgba(248,113,113,.45)"; ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]); ctx.lineDashOffset = -now / 28;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(lt.x, lt.y - 8); ctx.stroke();
        // 旋轉紅色鎖定準星：虛線圈＋四向刻度隨時間旋轉
        ctx.strokeStyle = "rgba(239,68,68,.92)"; ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 6]); ctx.lineDashOffset = -now / 36;
        ctx.beginPath(); ctx.arc(lt.x, lt.y - 8, lt.r + 13, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        var rotA = now / 320;
        ctx.beginPath();
        for (var qi = 0; qi < 4; qi++) {
          var qa = rotA + qi * Math.PI / 2;
          ctx.moveTo(lt.x + Math.cos(qa) * (lt.r + 6), lt.y - 8 + Math.sin(qa) * (lt.r + 6));
          ctx.lineTo(lt.x + Math.cos(qa) * (lt.r + 20), lt.y - 8 + Math.sin(qa) * (lt.r + 20));
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0);
      var flame = 16 + Math.sin(now / 40) * 5;
      ctx.fillStyle = "rgba(251,146,60,.9)";
      ctx.beginPath();
      ctx.moveTo(-13, -5); ctx.lineTo(-13 - flame, 0); ctx.lineTo(-13, 5);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(253,224,71,.95)";
      ctx.beginPath();
      ctx.moveTo(-13, -2.5); ctx.lineTo(-13 - flame * 0.55, 0); ctx.lineTo(-13, 2.5);
      ctx.closePath(); ctx.fill();
      ctx.shadowColor = "#fb923c"; ctx.shadowBlur = LOW_FX ? 0 : 12;
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 7.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f97316";
      ctx.beginPath(); ctx.ellipse(11, 0, 7, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(-6, -7.5, 5, 15);
      ctx.fillStyle = "#ea580c";
      ctx.beginPath();
      ctx.moveTo(-12, -6); ctx.lineTo(-19, -13); ctx.lineTo(-7, -6); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-12, 6); ctx.lineTo(-19, 13); ctx.lineTo(-7, 6); ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.kind === "sheikBomb") {
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,.30)";
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 14, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = "#a855f7"; ctx.shadowBlur = LOW_FX ? 0 : 12;
      ctx.fillStyle = "#581c87";
      ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = "#e879f9";
      ctx.beginPath(); ctx.arc(p.x - 2.5, p.y - 2.5, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.foxLaser) {
      drawProjTrail(p, p.crit ? "#ff4d6d" : "#ef4444", p.crit ? 5.2 : 4.0);
      // 任務五十：火狐普攻/Q 三連改為紅色光劍感細長光束（亮紅外暈＋偏白高亮核心）
      var laserAng = (typeof p.angle === "number" && isFinite(p.angle))
        ? p.angle : Math.atan2(p.vy || 0, p.vx || 1);
      var laserHalf = 13;   // 總長 26px
      var lx = Math.cos(laserAng), ly = Math.sin(laserAng);
      ctx.save(); ctx.lineCap = "round";
      ctx.shadowColor = "#ef4444"; ctx.shadowBlur = LOW_FX ? 0 : 16;
      ctx.strokeStyle = "rgba(239,68,68,.38)"; ctx.lineWidth = p.crit ? 11.5 : 9.5;
      ctx.beginPath();
      ctx.moveTo(p.x - lx * laserHalf, p.y - ly * laserHalf);
      ctx.lineTo(p.x + lx * laserHalf, p.y + ly * laserHalf);
      ctx.stroke();
      ctx.strokeStyle = "#ff2a43"; ctx.lineWidth = p.crit ? 6.5 : 5.2;
      ctx.beginPath();
      ctx.moveTo(p.x - lx * laserHalf, p.y - ly * laserHalf);
      ctx.lineTo(p.x + lx * laserHalf, p.y + ly * laserHalf);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#fecdd3"; ctx.lineWidth = p.crit ? 3.4 : 2.6;
      ctx.beginPath();
      ctx.moveTo(p.x - lx * (laserHalf - 1), p.y - ly * (laserHalf - 1));
      ctx.lineTo(p.x + lx * (laserHalf - 1), p.y + ly * (laserHalf - 1));
      ctx.stroke();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = p.crit ? 1.8 : 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x - lx * (laserHalf - 2.5), p.y - ly * (laserHalf - 2.5));
      ctx.lineTo(p.x + lx * (laserHalf - 2.5), p.y + ly * (laserHalf - 2.5));
      ctx.stroke();
      ctx.restore();
      return;
    }
    drawProjTrail(p, p.color || "#38bdf8", p.radius * 1.15);
    var pr = p.radius || 7;
    var pg = ctx.createRadialGradient(p.x, p.y, pr * 0.15, p.x, p.y, pr * 2.4);
    pg.addColorStop(0, "#ffffff");
    pg.addColorStop(0.38, p.color || "#38bdf8");
    pg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(p.x, p.y, pr * 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(p.x, p.y, pr * 0.45, 0, Math.PI * 2); ctx.fill();
  });
  // 粒子（隱藏敵方在草叢／迷霧內的強化、蓄力、位移粒子）
  G.particles.forEach(function (pt) {
    if (typeof isParticleVisibleToTeam === "function" && !isParticleVisibleToTeam(localTeam, pt)) return;
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    if (pt.shape === "square") {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot || 0);
      ctx.fillRect(-pt.size, -pt.size, pt.size * 2, pt.size * 2);
      ctx.restore();
    } else if (pt.shape === "spark") {
      ctx.save();
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = Math.max(1.5, pt.size * 0.55);
      ctx.lineCap = "round";
      var spA = Math.atan2(pt.vy || 0, pt.vx || 1);
      var spL = pt.size * 2.3;
      ctx.beginPath();
      ctx.moveTo(pt.x - Math.cos(spA) * spL, pt.y - Math.sin(spA) * spL);
      ctx.lineTo(pt.x + Math.cos(spA) * spL, pt.y + Math.sin(spA) * spL);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
  // v1.1-c：1/4 解析度離屏戰爭迷霧（低負擔合成，保留盲丟命中傷害浮字可讀性）
  if (G && G.mode === "playing" && typeof drawFogOfWar === "function") {
    drawFogOfWar(ctx, VW, VH, dprX, dprY, G.cam.x, G.cam.y, s, localTeam);
  }
  // 浮字
  ctx.textAlign = "center";
  G.texts.forEach(function (t) {
    ctx.globalAlpha = clamp(t.life / 0.95, 0, 1);
    ctx.font = "900 " + (t.big ? 27 : 18) + "px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(4,12,22,.85)";
    ctx.strokeText(t.str, t.x, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.str, t.x, t.y);
  });
  ctx.globalAlpha = 1;

  // 螢幕特效
  ctx.setTransform(dprX, 0, 0, dprY, 0, 0);
  var p = G.player;
  if (G.mode === "playing" && p.alive && p.hp / p.maxHp < 0.3) {
    var vg = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.34, VW / 2, VH / 2, Math.max(VW, VH) * 0.72);
    vg.addColorStop(0, "rgba(200,20,40,0)");
    vg.addColorStop(1, "rgba(200,20,40," + (0.34 + Math.sin(now / 210) * 0.1) + ")");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, VW + 1, VH + 1);
  }
  if (G.mode === "playing" && !p.alive) {
    ctx.fillStyle = "rgba(10,12,24,.45)";
    ctx.fillRect(0, 0, VW + 1, VH + 1);
  }
  } finally {
    restoreRenderInterp(_interpSaved);
  }
}
function drawMinimap() {
  var W = mm.width, H = mm.height;
  var sx = W / WORLD.w, sy = H / WORLD.h;
  mmx.clearRect(0, 0, W, H);
  mmx.fillStyle = "#245c3e"; mmx.fillRect(0, 0, W, H);
  // 任務十五斜向小地圖：垂直河道穿中點、斜向道路藍泉水連紅泉水、橋面
  var riverA = lanePoint(LANE.midS, -1300), riverB = lanePoint(LANE.midS, 1300);
  mmx.strokeStyle = "rgba(56,150,220,.65)"; mmx.lineWidth = 136 * sx; mmx.lineCap = "round";
  mmx.beginPath(); mmx.moveTo(riverA.x * sx, riverA.y * sy);
  mmx.lineTo(riverB.x * sx, riverB.y * sy); mmx.stroke();
  mmx.strokeStyle = "#b39c72"; mmx.lineWidth = 210 * sx;
  mmx.beginPath(); mmx.moveTo(FOUNTAIN_POS.blue.x * sx, FOUNTAIN_POS.blue.y * sy);
  mmx.lineTo(FOUNTAIN_POS.red.x * sx, FOUNTAIN_POS.red.y * sy); mmx.stroke();
  var localTeam = (G && G.player && G.player.team) ? G.player.team : "blue";
  var bridgeA = lanePoint(LANE.midS - 90, 0), bridgeB = lanePoint(LANE.midS + 90, 0);
  mmx.strokeStyle = "#8a6844"; mmx.lineWidth = 226 * sx;
  mmx.beginPath(); mmx.moveTo(bridgeA.x * sx, bridgeA.y * sy);
  mmx.lineTo(bridgeB.x * sx, bridgeB.y * sy); mmx.stroke();
  mmx.lineCap = "butt";
  if (typeof drawMinimapTerrain === "function") drawMinimapTerrain(mmx, sx, sy);
  if (typeof drawMinimapFog === "function") drawMinimapFog(mmx, W, H, sx, sy, localTeam);
  // 任務十二：泉水點（與主堡方塊分離顯示）
  ["blue", "red"].forEach(function (team) {
    var f = FOUNTAIN_POS[team];
    mmx.fillStyle = team === "blue" ? "#4ade80" : "#fb7185";
    mmx.beginPath(); mmx.arc(f.x * sx, f.y * sy, 7, 0, Math.PI * 2); mmx.fill();
    mmx.strokeStyle = "#fff"; mmx.lineWidth = 2; mmx.stroke();
  });
  G.structures.forEach(function (st) {
    mmx.fillStyle = st.alive ? TEAM[st.team].main : "rgba(120,130,140,.6)";
    var sz = st.kind === "nexus" ? 15 : 11;
    mmx.fillRect(st.x * sx - sz / 2, st.y * sy - sz / 2, sz, sz);
    mmx.strokeStyle = "rgba(255,255,255,.8)"; mmx.lineWidth = 1.6;
    mmx.strokeRect(st.x * sx - sz / 2, st.y * sy - sz / 2, sz, sz);
  });
  G.minions.forEach(function (m) {
    if (!m.alive) return;
    if (m.team !== localTeam && typeof canTeamSee === "function" && !canTeamSee(localTeam, m)) return;
    mmx.fillStyle = TEAM[m.team].main;
    mmx.beginPath(); mmx.arc(m.x * sx, m.y * sy, 3.4, 0, Math.PI * 2); mmx.fill();
  });
  // 6 組野怪：藍點／紅點／小黃點，死亡轉灰＋Buff 顯示倒數（敵側未進視野不洩漏即時狀態）
  (G.monsters || []).forEach(function (mon) {
    if (!mon || mon.isEpic) return;
    var monKnown = mon.side === localTeam || typeof isPointVisibleToTeam !== "function" || isPointVisibleToTeam(localTeam, mon.homeX, mon.homeY);
    if (!monKnown) return;
    var mx = mon.homeX * sx, my = mon.homeY * sy;
    var isSmall = mon.campType === "small", isRed = mon.campType === "red";
    var mr = isSmall ? 5.5 : 8.5;
    if (mon.alive) {
      mmx.fillStyle = isRed ? "#ef4444" : (isSmall ? "#facc15" : "#3b82f6");
      mmx.beginPath(); mmx.arc(mx, my, mr, 0, Math.PI * 2); mmx.fill();
      mmx.strokeStyle = isRed ? "#fecaca" : (isSmall ? "#fef9c3" : "#dbeafe");
      mmx.lineWidth = isSmall ? 2 : 2.6; mmx.stroke();
      if (!isSmall) {
        mmx.fillStyle = "#fff";
        mmx.font = "900 11px sans-serif"; mmx.textAlign = "center";
        mmx.fillText(isRed ? "紅" : "藍", mx, my + 3.8);
      }
    } else {
      mmx.fillStyle = "rgba(100,116,139,.65)";
      mmx.beginPath(); mmx.arc(mx, my, mr - 1, 0, Math.PI * 2); mmx.fill();
      if (!isSmall) {
        mmx.fillStyle = "#e2e8f0";
        mmx.font = "900 10px sans-serif"; mmx.textAlign = "center";
        mmx.fillText(String(Math.max(0, Math.ceil(mon.respawnAt - G.time))), mx, my + 3.5);
      }
    }
  });
  if (typeof drawEpicMinimap === "function") drawEpicMinimap(mmx, sx, sy, performance.now());
  G.heroes.forEach(function (h) {
    if (!h.alive) return;
    var mmStealthed = typeof sheikIsStealthed === "function" && sheikIsStealthed(h);
    if (mmStealthed && !h.isPlayer) return;   // 任務三十四：敵方隱匿不顯示小地圖點
    if (h.team !== localTeam && typeof canTeamSee === "function" && !canTeamSee(localTeam, h)) return;
    var mmBushHidden = h.team === localTeam && typeof isUnitHiddenInBush === "function" && isUnitHiddenInBush(h);
    mmx.globalAlpha = mmStealthed ? 0.35 : (mmBushHidden ? 0.62 : 1);
    mmx.fillStyle = TEAM[h.team].main;
    mmx.beginPath(); mmx.arc(h.x * sx, h.y * sy, 8, 0, Math.PI * 2); mmx.fill();
    var hasBB = G.time < (h.blueBuffUntil || 0), hasRB = G.time < (h.redBuffUntil || 0), hasEB = G.time < (h.epicBuffUntil || 0);
    mmx.strokeStyle = (hasEB || (hasBB && hasRB)) ? "#facc15" : (hasBB ? "#60a5fa" : (hasRB ? "#f87171" : "#fff"));
    mmx.lineWidth = (hasEB || hasBB || hasRB) ? 4.2 : 3; mmx.stroke();
    mmx.globalAlpha = 1;
  });
  var s = viewScale();
  mmx.strokeStyle = "rgba(255,255,255,.65)"; mmx.lineWidth = 2;
  mmx.strokeRect((G.cam.x - VW / 2 / s) * sx, (G.cam.y - VH / 2 / s) * sy,
    VW / s * sx, VH / s * sy);
}
