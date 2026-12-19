"use strict";
/* assets/js/vision.js — v1.1-c：雙側對稱史詩野坑地形 ＋ 8 塊戰術草叢 ＋ 確定性視野與戰爭迷霧
   職責：EPIC_PITS / TERRAIN_WALLS / BUSHES 幾何資料、牆體碰撞修正（確定性無亂數）、
         getBrushAt / canTeamSee / markActionReveal（純確定性，不依賴本機視口）、
         1/4 解析度離屏戰爭迷霧與小地圖迷霧渲染。 */

var VISION_RADIUS = {
  hero: 620,
  tower: 520,
  nexus: 600,
  minion: 320,
  fountain: 420
};
var BUSH_REVEAL_DUR = 1.5;

function isVisionDisabled() {
  return !!(typeof G !== "undefined" && G && G.training && !G.online);
}

/* ---------- 180° 點對稱雙側 C 字形史詩野坑與岩壁碰撞 ---------- */
var EPIC_PITS = (function () {
  var defs = [
    { id: "pit_nw", side: "nw", s: LANE.midS, d: -645, pitR: 198, wallArcR: 207, wallThickR: 30, mouthSign: 1 },
    { id: "pit_se", side: "se", s: LANE.midS, d: 645,  pitR: 198, wallArcR: 207, wallThickR: 30, mouthSign: -1 }
  ];
  return defs.map(function (p) {
    var pos = lanePoint(p.s, p.d);
    // mouthAngle 指向中路河道：d<0 坑口朝 +d（+LANE.nx, +LANE.ny），d>0 朝 -d（180° 鏡像）
    var mouthAngle = Math.atan2(LANE.ny * p.mouthSign, LANE.nx * p.mouthSign);
    var backAngle = mouthAngle + Math.PI;
    var span = 230 * Math.PI / 180; // 岩壁涵蓋 230°（±115°），留出 130° 寬敞坑口
    return {
      id: p.id, side: p.side, s: p.s, d: p.d,
      x: pos.x, y: pos.y,
      pitR: p.pitR, wallArcR: p.wallArcR, wallThickR: p.wallThickR,
      mouthAngle: mouthAngle, backAngle: backAngle, wallSpan: span,
      wallStart: backAngle - span / 2, wallEnd: backAngle + span / 2
    };
  });
})();

var TERRAIN_WALLS = (function () {
  var list = [];
  var count = 19;
  EPIC_PITS.forEach(function (pit) {
    for (var i = 0; i < count; i++) {
      var frac = count > 1 ? i / (count - 1) : 0.5;
      var ang = pit.wallStart + pit.wallSpan * frac;
      list.push({
        pitId: pit.id,
        x: pit.x + Math.cos(ang) * pit.wallArcR,
        y: pit.y + Math.sin(ang) * pit.wallArcR,
        r: pit.wallThickR
      });
    }
  });
  return list;
})();

function isNearEpicPit(x, y, pad) {
  var extra = pad || 0;
  for (var i = 0; i < EPIC_PITS.length; i++) {
    var pit = EPIC_PITS[i];
    if (distXY(x, y, pit.x, pit.y) < pit.wallArcR + pit.wallThickR + extra) return true;
  }
  return false;
}

/* 確定性圓形岩壁推開：瞬移/閃現若 raw 點越過岩壁中心線，會自然彈到岩壁另一側 */
function resolveWallPoint(x, y, unitR) {
  var ur = (typeof unitR === "number" && isFinite(unitR)) ? unitR : 20;
  var nx = x, ny = y, hit = false;
  for (var iter = 0; iter < 3; iter++) {
    for (var i = 0; i < TERRAIN_WALLS.length; i++) {
      var w = TERRAIN_WALLS[i];
      var dx = nx - w.x, dy = ny - w.y;
      var minD = w.r + ur;
      var d2 = dx * dx + dy * dy;
      if (d2 < minD * minD) {
        hit = true;
        var d = Math.sqrt(d2);
        if (d > 0.001) {
          nx = w.x + (dx / d) * minD;
          ny = w.y + (dy / d) * minD;
        } else {
          // 完全重合時沿指數方向推離，確保無 NaN 且雙端一致
          var ang = (i * 2.399963) % (Math.PI * 2);
          nx = w.x + Math.cos(ang) * minD;
          ny = w.y + Math.sin(ang) * minD;
        }
      }
    }
  }
  nx = clamp(nx, 46, WORLD.w - 46);
  ny = clamp(ny, 60, WORLD.h - 60);
  return { x: nx, y: ny, hit: hit };
}

function resolveTerrainWalls(u) {
  if (!u || !u.alive) return false;
  if (typeof isKongFlying === "function" && isKongFlying(u)) return false;
  var res = resolveWallPoint(u.x, u.y, u.r || 20);
  if (res.hit) {
    u.x = res.x;
    u.y = res.y;
  }
  return res.hit;
}

/* ---------- 8 塊 180° 點對稱戰術草叢 ---------- */
var BUSHES = (function () {
  var baseDefs = [
    // 1. 中路對線長草（左上 / 右下各 1）
    { id: "bush_mid_nw",  kind: "mid",   s: LANE.midS,       d: -182, hs: 115, hd: 38, rad: 34 },
    // 2. 龍坑口埋伏草（左上 / 右下各 1）
    { id: "bush_pit_nw",  kind: "pit",   s: LANE.midS - 235, d: -385, hs: 72,  hd: 36, rad: 32 },
    // 3. 野區／外塔側翼草（藍半場 2，鏡像紅半場 2）
    { id: "bush_blue_top", kind: "flank", s: 1185,           d: -265, hs: 75,  hd: 36, rad: 32 },
    { id: "bush_blue_bot", kind: "flank", s: 1365,           d: 245,  hs: 75,  hd: 36, rad: 32 }
  ];
  var mirrorMap = {
    bush_mid_nw: "bush_mid_se",
    bush_pit_nw: "bush_pit_se",
    bush_blue_top: "bush_red_bot",
    bush_blue_bot: "bush_red_top"
  };

  function makeTufts(idStr, hs, hd) {
    // 固定本地 LCG 產生草叢葉簇位置（純視覺，絕不使用 Math.random 或 nextRand）
    var seed = 0;
    for (var k = 0; k < idStr.length; k++) seed = (seed * 131 + idStr.charCodeAt(k)) >>> 0;
    function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
    var tufts = [];
    var n = Math.max(10, Math.round((hs * 2) / 18));
    for (var i = 0; i < n; i++) {
      var ts = (i / Math.max(1, n - 1) * 2 - 1) * (hs - 14) + (rnd() - 0.5) * 14;
      var td = (rnd() * 2 - 1) * (hd * 0.62);
      tufts.push({
        ds: ts,
        dd: td,
        r: 16 + rnd() * 11,
        tone: rnd()
      });
    }
    return tufts;
  }

  var list = [];
  baseDefs.forEach(function (b) {
    var p1 = lanePoint(b.s, b.d);
    list.push({
      id: b.id, kind: b.kind, s: b.s, d: b.d,
      hs: b.hs, hd: b.hd, rad: b.rad,
      x: p1.x, y: p1.y,
      tufts: makeTufts(b.id, b.hs, b.hd)
    });
    var ms = LANE.len - b.s, md = -b.d;
    var p2 = lanePoint(ms, md);
    var mid = mirrorMap[b.id];
    list.push({
      id: mid, kind: b.kind, s: ms, d: md,
      hs: b.hs, hd: b.hd, rad: b.rad,
      x: p2.x, y: p2.y,
      tufts: makeTufts(mid, b.hs, b.hd)
    });
  });
  return list;
})();

function getBrushAt(x, y) {
  if (!isFinite(x) || !isFinite(y)) return null;
  var lc = toLaneCoord(x, y);
  for (var i = 0; i < BUSHES.length; i++) {
    var b = BUSHES[i];
    var ds = Math.abs(lc.s - b.s);
    var dd = Math.abs(lc.d - b.d);
    if (ds > b.hs || dd > b.hd) continue;
    // 膠囊圓角收邊，符合實際繪製形狀
    var cs = Math.max(0, ds - (b.hs - b.hd));
    if (cs * cs + dd * dd <= b.hd * b.hd) return b;
  }
  return null;
}

function isNearBush(x, y, pad) {
  var extra = pad || 0;
  var lc = toLaneCoord(x, y);
  for (var i = 0; i < BUSHES.length; i++) {
    var b = BUSHES[i];
    if (Math.abs(lc.s - b.s) <= b.hs + extra && Math.abs(lc.d - b.d) <= b.hd + extra) return true;
  }
  return false;
}

/* ---------- 確定性視野與揭露判定 ---------- */
function markActionReveal(u, dur) {
  if (!u || !G) return;
  var d = (typeof dur === "number" && isFinite(dur)) ? dur : BUSH_REVEAL_DUR;
  u.revealUntil = Math.max(u.revealUntil || 0, G.time + d);
}

function getTeamVisionSources(team) {
  var sources = [];
  if (!G) return sources;
  var f = FOUNTAIN_POS && FOUNTAIN_POS[team];
  if (f) sources.push({ x: f.x, y: f.y, r: VISION_RADIUS.fountain });
  var heroes = G.heroes || [];
  for (var i = 0; i < heroes.length; i++) {
    var h = heroes[i];
    if (h && h.alive && h.team === team) {
      sources.push({ x: h.x, y: h.y, r: VISION_RADIUS.hero });
    }
  }
  var structs = G.structures || [];
  for (var j = 0; j < structs.length; j++) {
    var st = structs[j];
    if (st && st.alive && st.team === team) {
      sources.push({ x: st.x, y: st.y, r: st.kind === "nexus" ? VISION_RADIUS.nexus : VISION_RADIUS.tower });
    }
  }
  var minions = G.minions || [];
  for (var k = 0; k < minions.length; k++) {
    var m = minions[k];
    if (m && m.alive && m.team === team) {
      sources.push({ x: m.x, y: m.y, r: VISION_RADIUS.minion });
    }
  }
  return sources;
}

function isPointVisibleToTeam(observerTeam, x, y) {
  if (isVisionDisabled()) return true;
  if (!G || !isFinite(x) || !isFinite(y)) return true;
  var sources = getTeamVisionSources(observerTeam);
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var dx = x - s.x, dy = y - s.y;
    if (dx * dx + dy * dy <= s.r * s.r) return true;
  }
  return false;
}

function isAreaVisibleToTeam(observerTeam, x, y, r) {
  if (isVisionDisabled()) return true;
  if (!G || !isFinite(x) || !isFinite(y)) return true;
  var rad = Math.max(0, r || 0);
  var sources = getTeamVisionSources(observerTeam);
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var dx = x - s.x, dy = y - s.y;
    var reach = s.r + rad;
    if (dx * dx + dy * dy <= reach * reach) return true;
  }
  return false;
}

function canTeamSee(observerTeam, target) {
  if (isVisionDisabled()) return true;
  if (!target || !G) return false;
  if (target.team === observerTeam) return true;
  if (target.kind === "tower" || target.kind === "nexus") return true;

  var b = getBrushAt(target.x, target.y);
  if (b) {
    // 條件 c：位於敵隊（即 observerTeam）存活防禦塔/主堡攻擊範圍內（真視）
    var structs = G.structures || [];
    for (var si = 0; si < structs.length; si++) {
      var st = structs[si];
      if (st && st.alive && st.team === observerTeam) {
        var sr = structureRange(st);
        var sdx = target.x - st.x, sdy = target.y - st.y;
        if (sdx * sdx + sdy * sdy <= sr * sr) return true;
      }
    }
    // 條件 a：observerTeam 有存活英雄或小兵位於同一塊草叢內
    var heroes = G.heroes || [];
    for (var hi = 0; hi < heroes.length; hi++) {
      var h = heroes[hi];
      if (h && h.alive && h.team === observerTeam && getBrushAt(h.x, h.y) === b) return true;
    }
    var minions = G.minions || [];
    for (var mi = 0; mi < minions.length; mi++) {
      var m = minions[mi];
      if (m && m.alive && m.team === observerTeam && getBrushAt(m.x, m.y) === b) return true;
    }
    // 條件 b：在草內出手暴露且落在 observerTeam 視野半徑內
    if (G.time < (target.revealUntil || 0) && isPointVisibleToTeam(observerTeam, target.x, target.y)) {
      return true;
    }
    return false;
  }
  return isPointVisibleToTeam(observerTeam, target.x, target.y);
}

function isUnitHiddenInBush(u) {
  if (isVisionDisabled()) return false;
  if (!u || !u.alive || !G) return false;
  if (!getBrushAt(u.x, u.y)) return false;
  return !canTeamSee(enemyOf(u.team), u);
}

function isBrushOccupiedByTeam(team, brush) {
  if (!G || !brush) return false;
  var heroes = G.heroes || [];
  for (var i = 0; i < heroes.length; i++) {
    var h = heroes[i];
    if (h && h.alive && h.team === team && getBrushAt(h.x, h.y) === brush) return true;
  }
  var minions = G.minions || [];
  for (var j = 0; j < minions.length; j++) {
    var m = minions[j];
    if (m && m.alive && m.team === team && getBrushAt(m.x, m.y) === brush) return true;
  }
  return false;
}

/* 純視覺點位可見度：草叢內未進草且無人暴露時視為不可見（隱藏強化/蓄力/位移特效） */
function isPointOrBrushVisibleToTeam(observerTeam, x, y) {
  if (isVisionDisabled()) return true;
  if (!G || !isFinite(x) || !isFinite(y)) return true;
  if (!isPointVisibleToTeam(observerTeam, x, y)) return false;
  var b = getBrushAt(x, y);
  if (!b) return true;
  if (isBrushOccupiedByTeam(observerTeam, b)) return true;
  var heroes = G.heroes || [];
  for (var i = 0; i < heroes.length; i++) {
    var h = heroes[i];
    if (h && h.alive && h.team !== observerTeam && getBrushAt(h.x, h.y) === b && canTeamSee(observerTeam, h)) {
      return true;
    }
  }
  return false;
}

function isAoeVisibleToTeam(observerTeam, a) {
  if (isVisionDisabled()) return true;
  if (!a || !G || a.team === observerTeam || a.team === "neutral") return true;
  var k = a.kind;
  // 純自身強化光環／瞬移與回城圈：僅在施法者可見或落點不在隱藏草叢內時顯示
  if (k === "ring" && a.selfBuff) {
    return a.source ? canTeamSee(observerTeam, a.source) : isPointOrBrushVisibleToTeam(observerTeam, a.x, a.y);
  }
  // 純位移殘影：起終點都在無視野或隱藏草叢內時不顯示
  if (k === "heroAfterimage" || k === "foxAfterimage" || k === "sheikAfterimage") {
    return isPointOrBrushVisibleToTeam(observerTeam, a.x, a.y);
  }
  // 攻擊性直線／矩形特效：以線段中點＋涵蓋半徑判斷是否進入敵方視野（與施法者是否隱形脫鉤）
  if ((k === "yoneThrust" || k === "yoneRSlash" || k === "kongSlam" || k === "foxBombBlast") &&
      typeof a.angle === "number" && isFinite(a.angle)) {
    var segLen = a.len || ((a.seg1 != null && a.seg0 != null) ? (a.seg1 - a.seg0) : 160);
    var segStart = a.seg0 || 0;
    var midD = segStart + segLen * 0.5;
    var mx = a.x + Math.cos(a.angle) * midD;
    var my = a.y + Math.sin(a.angle) * midD;
    return isAreaVisibleToTeam(observerTeam, mx, my, segLen * 0.5 + (a.halfW || 36));
  }
  // 所有其餘攻擊／揮擊／爆炸／控制擴散／預警圈／煙霧／非 selfBuff 環形衝擊：落點或範圍進入視野即繪製
  return isAreaVisibleToTeam(observerTeam, a.x, a.y, a.r || a.len || 90);
}

function isParticleVisibleToTeam(observerTeam, pt) {
  if (isVisionDisabled()) return true;
  if (!pt || !G) return true;
  return isPointOrBrushVisibleToTeam(observerTeam, pt.x, pt.y);
}

/* ---------- 視覺繪製：史詩野坑、草叢、1/4 解析度戰爭迷霧與小地圖 ---------- */
function drawEpicPitsStatic(c) {
  EPIC_PITS.forEach(function (pit) {
    c.save();
    // 坑底暗石地紋
    var fg = c.createRadialGradient(pit.x, pit.y, pit.pitR * 0.18, pit.x, pit.y, pit.pitR + 18);
    fg.addColorStop(0, "rgba(28, 34, 42, 0.88)");
    fg.addColorStop(0.68, "rgba(44, 52, 60, 0.82)");
    fg.addColorStop(1, "rgba(38, 87, 61, 0)");
    c.fillStyle = fg;
    c.beginPath();
    c.arc(pit.x, pit.y, pit.pitR + 18, 0, Math.PI * 2);
    c.fill();

    // 內圈石紋法陣（為未來史詩野怪預留空間）
    c.strokeStyle = pit.side === "nw" ? "rgba(96, 165, 250, 0.34)" : "rgba(251, 146, 60, 0.34)";
    c.lineWidth = 3;
    c.beginPath();
    c.arc(pit.x, pit.y, pit.pitR * 0.62, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = "rgba(148, 163, 184, 0.24)";
    c.lineWidth = 2;
    c.setLineDash([12, 10]);
    c.beginPath();
    c.arc(pit.x, pit.y, pit.pitR * 0.84, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);

    // C 字形岩壁陰影與立體石脊
    c.lineCap = "round";
    c.strokeStyle = "rgba(0, 0, 0, 0.36)";
    c.lineWidth = pit.wallThickR * 2 + 10;
    c.beginPath();
    c.arc(pit.x + 5, pit.y + 8, pit.wallArcR, pit.wallStart, pit.wallEnd);
    c.stroke();

    c.strokeStyle = "#4b5563";
    c.lineWidth = pit.wallThickR * 2;
    c.beginPath();
    c.arc(pit.x, pit.y, pit.wallArcR, pit.wallStart, pit.wallEnd);
    c.stroke();

    c.strokeStyle = "#6b7280";
    c.lineWidth = pit.wallThickR * 1.38;
    c.beginPath();
    c.arc(pit.x, pit.y - 3, pit.wallArcR, pit.wallStart + 0.03, pit.wallEnd - 0.03);
    c.stroke();

    c.strokeStyle = "#94a3b8";
    c.lineWidth = pit.wallThickR * 0.48;
    c.beginPath();
    c.arc(pit.x - 2, pit.y - 7, pit.wallArcR, pit.wallStart + 0.07, pit.wallEnd - 0.07);
    c.stroke();

    // 岩壁邊緣節理刻線
    c.strokeStyle = "rgba(15, 23, 42, 0.42)";
    c.lineWidth = 2.2;
    for (var j = 1; j < 10; j++) {
      var ang = pit.wallStart + pit.wallSpan * (j / 10);
      var rIn = pit.wallArcR - pit.wallThickR * 0.85;
      var rOut = pit.wallArcR + pit.wallThickR * 0.85;
      c.beginPath();
      c.moveTo(pit.x + Math.cos(ang) * rIn, pit.y + Math.sin(ang) * rIn);
      c.lineTo(pit.x + Math.cos(ang) * rOut, pit.y + Math.sin(ang) * rOut);
      c.stroke();
    }

    // 坑底微紋章（取代靜態文字，避免與史詩野怪本體／倒數重疊）
    c.save();
    c.translate(pit.x, pit.y);
    c.strokeStyle = pit.side === "nw" ? "rgba(191, 219, 254, 0.28)" : "rgba(254, 215, 170, 0.28)";
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(0, -22); c.lineTo(22, 0); c.lineTo(0, 22); c.lineTo(-22, 0);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(-14, 0); c.lineTo(14, 0);
    c.moveTo(0, -14); c.lineTo(0, 14);
    c.stroke();
    c.restore();
    c.restore();
  });
}

function drawBushes(c, now, localTeam) {
  if (!c) return;
  var myHero = null;
  if (G && G.heroes) {
    for (var hi = 0; hi < G.heroes.length; hi++) {
      var hh = G.heroes[hi];
      if (hh && hh.alive && hh.team === localTeam) { myHero = hh; break; }
    }
  }
  var myBrush = myHero ? getBrushAt(myHero.x, myHero.y) : null;
  var sway = (typeof reducedMotion !== "undefined" && reducedMotion) ? 0 : Math.sin((now || 0) / 760) * 1.6;

  BUSHES.forEach(function (b) {
    var allyIn = (myBrush === b);
    c.save();
    c.translate(b.x, b.y);
    c.rotate(LANE.angle);

    // 地面柔和投影
    c.fillStyle = "rgba(2, 20, 10, 0.42)";
    c.beginPath();
    c.roundRect ? c.roundRect(-b.hs + 3, -b.hd + 6, b.hs * 2, b.hd * 2, b.hd)
                : c.ellipse(3, 6, b.hs, b.hd, 0, 0, Math.PI * 2);
    c.fill();

    // 清晰戰術區域深外框（一眼區分一般背景裝飾）
    c.strokeStyle = "rgba(4, 38, 20, 0.95)";
    c.lineWidth = 5;
    c.beginPath();
    c.roundRect ? c.roundRect(-b.hs, -b.hd, b.hs * 2, b.hd * 2, b.hd)
                : c.ellipse(0, 0, b.hs, b.hd, 0, 0, Math.PI * 2);
    c.stroke();

    // 高飽和深翠綠底層
    c.fillStyle = allyIn ? "rgba(13, 92, 51, 0.72)" : "rgba(13, 92, 51, 0.94)";
    c.beginPath();
    c.roundRect ? c.roundRect(-b.hs, -b.hd, b.hs * 2, b.hd * 2, b.hd)
                : c.ellipse(0, 0, b.hs, b.hd, 0, 0, Math.PI * 2);
    c.fill();

    // 多層亮翠綠葉簇＋葉緣高光
    for (var i = 0; i < b.tufts.length; i++) {
      var t = b.tufts[i];
      var tx = t.ds + (t.tone - 0.5) * sway;
      var ty = t.dd;
      c.fillStyle = t.tone < 0.32 ? "#15803d" : (t.tone < 0.68 ? "#16a34a" : "#22c55e");
      c.globalAlpha = allyIn ? 0.66 : 0.95;
      c.beginPath();
      c.arc(tx, ty, t.r * 1.05, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = t.tone > 0.5 ? "#86efac" : "#4ade80";
      c.globalAlpha = allyIn ? 0.32 : 0.36;
      c.beginPath();
      c.arc(tx - t.r * 0.24, ty - t.r * 0.28, t.r * 0.46, 0, Math.PI * 2);
      c.fill();
    }

    c.globalAlpha = 1;
    // 區域微發光邊界（常態亮綠細邊、友方進草強化發光）
    c.strokeStyle = allyIn ? "rgba(134, 239, 172, 0.96)" : "rgba(74, 222, 128, 0.56)";
    c.lineWidth = allyIn ? 2.8 : 1.8;
    c.beginPath();
    c.roundRect ? c.roundRect(-b.hs, -b.hd, b.hs * 2, b.hd * 2, b.hd)
                : c.ellipse(0, 0, b.hs, b.hd, 0, 0, Math.PI * 2);
    c.stroke();
    if (allyIn) {
      c.strokeStyle = "rgba(187, 247, 208, 0.35)";
      c.lineWidth = 6;
      c.beginPath();
      c.roundRect ? c.roundRect(-b.hs + 3, -b.hd + 3, (b.hs - 3) * 2, (b.hd - 3) * 2, Math.max(8, b.hd - 3))
                  : c.ellipse(0, 0, b.hs - 3, b.hd - 3, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  });
}

var FOG_CANVAS = null;
var FOG_CTX = null;
function drawFogOfWar(mainCtx, vw, vh, dprX, dprY, camX, camY, scale, localTeam) {
  if (isVisionDisabled()) return;
  if (!mainCtx || !G || vw <= 0 || vh <= 0 || typeof document === "undefined") return;
  var fw = Math.max(64, Math.ceil(vw / 4));
  var fh = Math.max(64, Math.ceil(vh / 4));
  if (!FOG_CANVAS) {
    FOG_CANVAS = document.createElement("canvas");
    FOG_CTX = FOG_CANVAS.getContext("2d");
  }
  if (!FOG_CTX) return;
  if (FOG_CANVAS.width !== fw || FOG_CANVAS.height !== fh) {
    FOG_CANVAS.width = fw;
    FOG_CANVAS.height = fh;
  }

  var fx = FOG_CTX;
  fx.setTransform(1, 0, 0, 1, 0, 0);
  fx.globalCompositeOperation = "source-over";
  fx.clearRect(0, 0, fw, fh);
  fx.fillStyle = "rgba(5, 12, 22, 0.42)";
  fx.fillRect(0, 0, fw, fh);

  fx.globalCompositeOperation = "destination-out";
  var rx = fw / vw, ry = fh / vh;
  var sources = getTeamVisionSources(localTeam);
  for (var i = 0; i < sources.length; i++) {
    var src = sources[i];
    var sx = ((src.x - camX) * scale + vw * 0.5) * rx;
    var sy = ((src.y - camY) * scale + vh * 0.5) * ry;
    var sr = src.r * scale * rx;
    if (sx + sr < -8 || sx - sr > fw + 8 || sy + sr < -8 || sy - sr > fh + 8) continue;
    var rg = fx.createRadialGradient(sx, sy, sr * 0.72, sx, sy, sr);
    rg.addColorStop(0, "rgba(0,0,0,1)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    fx.fillStyle = rg;
    fx.beginPath();
    fx.arc(sx, sy, sr, 0, Math.PI * 2);
    fx.fill();
  }
  fx.globalCompositeOperation = "source-over";

  mainCtx.save();
  mainCtx.setTransform(dprX, 0, 0, dprY, 0, 0);
  mainCtx.imageSmoothingEnabled = true;
  mainCtx.drawImage(FOG_CANVAS, 0, 0, vw + 1, VH_SAFE(vh));
  mainCtx.restore();
}
function VH_SAFE(vh) { return vh + 1; }

function drawMinimapTerrain(mmx, sx, sy) {
  if (!mmx) return;
  // 史詩野坑 C 形岩壁輪廓
  EPIC_PITS.forEach(function (pit) {
    mmx.save();
    mmx.fillStyle = "rgba(30, 38, 46, 0.78)";
    mmx.beginPath();
    mmx.arc(pit.x * sx, pit.y * sy, pit.pitR * sx, 0, Math.PI * 2);
    mmx.fill();
    mmx.strokeStyle = "rgba(148, 163, 184, 0.85)";
    mmx.lineWidth = Math.max(2, pit.wallThickR * 1.45 * sx);
    mmx.lineCap = "round";
    mmx.beginPath();
    mmx.arc(pit.x * sx, pit.y * sy, pit.wallArcR * sx, pit.wallStart, pit.wallEnd);
    mmx.stroke();
    mmx.restore();
  });
  // 8 塊戰術草叢小地圖色塊
  BUSHES.forEach(function (b) {
    mmx.save();
    mmx.translate(b.x * sx, b.y * sy);
    mmx.rotate(LANE.angle);
    mmx.fillStyle = "rgba(22, 163, 74, 0.72)";
    mmx.beginPath();
    mmx.ellipse(0, 0, b.hs * sx, b.hd * sy, 0, 0, Math.PI * 2);
    mmx.fill();
    mmx.restore();
  });
}

var MM_FOG_CANVAS = null;
var MM_FOG_CTX = null;
function drawMinimapFog(mmx, W, H, sx, sy, localTeam) {
  if (isVisionDisabled()) return;
  if (!mmx || !G || typeof document === "undefined") return;
  if (!MM_FOG_CANVAS) {
    MM_FOG_CANVAS = document.createElement("canvas");
    MM_FOG_CTX = MM_FOG_CANVAS.getContext("2d");
  }
  if (!MM_FOG_CTX) return;
  if (MM_FOG_CANVAS.width !== W || MM_FOG_CANVAS.height !== H) {
    MM_FOG_CANVAS.width = W;
    MM_FOG_CANVAS.height = H;
  }
  var mx = MM_FOG_CTX;
  mx.globalCompositeOperation = "source-over";
  mx.clearRect(0, 0, W, H);
  mx.fillStyle = "rgba(4, 10, 18, 0.42)";
  mx.fillRect(0, 0, W, H);

  mx.globalCompositeOperation = "destination-out";
  var sources = getTeamVisionSources(localTeam);
  for (var i = 0; i < sources.length; i++) {
    var src = sources[i];
    var cx = src.x * sx, cy = src.y * sy;
    var r = src.r * sx;
    var rg = mx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r);
    rg.addColorStop(0, "rgba(0,0,0,1)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    mx.fillStyle = rg;
    mx.beginPath();
    mx.arc(cx, cy, r, 0, Math.PI * 2);
    mx.fill();
  }
  mx.globalCompositeOperation = "source-over";
  mmx.drawImage(MM_FOG_CANVAS, 0, 0);
}
