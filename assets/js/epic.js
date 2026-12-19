"use strict";
/* assets/js/epic.js — v1.1-e：方案 A1 輪替史詩野怪（遠古巨龍）
   職責：EPIC_CONFIG、確定性初始坑位與雙側輪替（pit_nw <-> pit_se）、
         隨時間成長血量/攻擊、巨龍重擊 AOE、拉脫緩衝、團隊經濟/經驗與「巨龍之力」增益、
         遠古巨龍繪製與小地圖專屬圖標。全程零 Math.random()（僅 initEpicMatch 使用 nextRand）。 */

var EPIC_CONFIG = {
  name: "遠古巨龍",
  icon: "🐉",
  initialSpawn: 120,
  respawnDur: 90,
  r: 44,
  speed: 108,
  atkCd: 1.25,
  leashRange: 430,
  leashGrace: 1.5,
  buffDur: 75,
  teamGold: 220,
  teamXp: 200,
  structDmgMul: 1.25,
  oocSpeedBonus: 0.15,
  cdrBonus: 0.10,
  slamEvery: 3,
  slamWindupDur: 0.75,
  slamRadius: 165,
  slamDmgMul: 1.45,
  slamSlowFactor: 0.25,
  slamSlowDur: 1.2
};

function calcEpicMaxHp(timeSec, killsCount) {
  var mins = Math.max(0, (timeSec || 0) / 60);
  var late = Math.max(0, mins - 6);
  return Math.round(3200 + mins * 520 + late * 360 + (killsCount || 0) * 450);
}

function calcEpicAd(timeSec, killsCount) {
  return Math.round(58 + Math.max(0, (timeSec || 0) / 60) * 7.5 + (killsCount || 0) * 8);
}

function getEpicPit(idx) {
  if (typeof EPIC_PITS !== "undefined" && EPIC_PITS && EPIC_PITS.length >= 2) {
    return EPIC_PITS[idx ? 1 : 0];
  }
  var fallback = lanePoint(LANE.midS, idx ? 645 : -645);
  var sign = idx ? -1 : 1;
  return {
    id: idx ? "pit_se" : "pit_nw",
    side: idx ? "se" : "nw",
    x: fallback.x,
    y: fallback.y,
    pitR: 198,
    mouthAngle: Math.atan2(LANE.ny * sign, LANE.nx * sign)
  };
}

function syncEpicMonsterToPit(mon, pitIndex) {
  if (!mon) return null;
  var pit = getEpicPit(pitIndex);
  mon.pitId = pit.id;
  mon.homeX = pit.x;
  mon.homeY = pit.y;
  mon.x = pit.x;
  mon.y = pit.y;
  mon.facing = pit.mouthAngle;
  return pit;
}

function makeEpicMonster() {
  var pit = getEpicPit(0);
  return {
    kind: "monster",
    isEpic: true,
    team: "neutral",
    id: "epic_boss",
    side: "neutral",
    campType: "epic",
    name: EPIC_CONFIG.name,
    pitId: pit.id,
    x: pit.x,
    y: pit.y,
    homeX: pit.x,
    homeY: pit.y,
    r: EPIC_CONFIG.r,
    hp: 3200,
    maxHp: 3200,
    ad: 58,
    speed: EPIC_CONFIG.speed,
    atkCdBase: EPIC_CONFIG.atkCd,
    goldValue: EPIC_CONFIG.teamGold,
    xpValue: EPIC_CONFIG.teamXp,
    healPct: 0,
    respawnDur: EPIC_CONFIG.respawnDur,
    buffType: "epic",
    leashRange: EPIC_CONFIG.leashRange,
    leashOutTimer: 0,
    alive: false,
    spawnedOnce: false,
    atkCd: 0,
    flash: 0,
    facing: pit.mouthAngle,
    aggro: null,
    respawnAt: EPIC_CONFIG.initialSpawn,
    respawns: 0,
    epicAtkCount: 0,
    epicSlamWindup: null,
    walkPhase: 0,
    moving: false,
    slowUntil: 0,
    slowFactor: 0,
    stunUntil: 0,
    stunDur: 0,
    stunLabel: "",
    shield: 0,
    shieldUntil: 0,
    sleepUntil: 0,
    sleepDur: 0,
    poisonUntil: 0,
    poisonDps: 0,
    poisonSource: null,
    poisonTickAt: 0,
    redBurnUntil: 0,
    redBurnDps: 0,
    redBurnSource: null,
    redBurnTickAt: 0,
    toadShieldUntil: 0,
    toadOwner: null,
    toadDps: 0,
    speedBuffUntil: 0,
    speedBuffFactor: 0
  };
}

function initEpicMatch() {
  if (!G) return;
  var pitIdx = (typeof nextRand === "function" ? nextRand() : 0) < 0.5 ? 0 : 1;
  G.epic = {
    pitIndex: pitIdx,
    nextSpawnAt: EPIC_CONFIG.initialSpawn,
    kills: 0,
    initialized: true
  };
  var mon = G.epicMonster;
  if (!mon && G.monsters) {
    for (var i = 0; i < G.monsters.length; i++) {
      if (G.monsters[i] && G.monsters[i].isEpic) { mon = G.monsters[i]; G.epicMonster = mon; break; }
    }
  }
  if (!mon) {
    mon = makeEpicMonster();
    G.epicMonster = mon;
    if (G.monsters) G.monsters.push(mon);
  }
  syncEpicMonsterToPit(mon, pitIdx);
  mon.alive = false;
  mon.spawnedOnce = false;
  mon.respawns = 0;
  mon.respawnAt = EPIC_CONFIG.initialSpawn;
  mon.aggro = null;
  mon.leashOutTimer = 0;
  mon.epicAtkCount = 0;
  mon.epicSlamWindup = null;
  mon.maxHp = calcEpicMaxHp(0, 0);
  mon.hp = mon.maxHp;
  mon.ad = calcEpicAd(0, 0);
}

function spawnEpicMonsterNow(mon, silent) {
  if (!mon || !G) return;
  if (!G.epic) G.epic = { pitIndex: 0, nextSpawnAt: EPIC_CONFIG.initialSpawn, kills: 0, initialized: true };
  var pit = syncEpicMonsterToPit(mon, G.epic.pitIndex);
  mon.alive = true;
  mon.spawnedOnce = true;
  mon.aggro = null;
  mon.leashOutTimer = 0;
  mon.epicAtkCount = 0;
  mon.epicSlamWindup = null;
  mon.maxHp = calcEpicMaxHp(G.time, G.epic.kills || 0);
  mon.hp = mon.maxHp;
  mon.ad = calcEpicAd(G.time, G.epic.kills || 0);
  mon.respawnAt = 0;
  if (typeof addParticles === "function") {
    addParticles(mon.x, mon.y, 48, "#f59e0b", 290, 0.95, 6);
    addParticles(mon.x, mon.y, 26, "#a855f7", 230, 0.85, 5);
  }
  if (!silent) {
    var pitLabel = (pit && pit.side === "nw") ? "左上野坑" : "右下野坑";
    if (typeof enqueueKillBanner === "function") {
      enqueueKillBanner({
        killerBadge: "epic",
        killerTeam: "epic",
        killerName: EPIC_CONFIG.name,
        victimBadge: (pit && pit.side === "nw") ? "pit_nw" : "pit_se",
        victimTeam: "epic",
        victimName: pitLabel,
        label: "巨龍降臨",
        tag: pitLabel + " · 爭奪巨龍之力",
        tone: "epic",
        showSlash: false,
        durMs: 2800
      });
    }
    if (typeof feed === "function") feed("🐉 " + EPIC_CONFIG.name + "已降臨「" + pitLabel + "」！");
    if (typeof sfx === "function") sfx("level");
  }
}

function onEpicMonsterKilled(mon, source) {
  if (!mon || !G) return;
  var killX = mon.x, killY = mon.y;
  if (!G.epic) G.epic = { pitIndex: 0, nextSpawnAt: EPIC_CONFIG.initialSpawn, kills: 0, initialized: true };
  mon.aggro = null;
  mon.epicSlamWindup = null;
  mon.leashOutTimer = 0;
  mon.respawns = (mon.respawns || 0) + 1;
  G.epic.kills = (G.epic.kills || 0) + 1;
  G.epic.pitIndex = 1 - (G.epic.pitIndex ? 1 : 0);
  mon.respawnAt = G.time + EPIC_CONFIG.respawnDur;
  G.epic.nextSpawnAt = mon.respawnAt;
  syncEpicMonsterToPit(mon, G.epic.pitIndex);

  if (typeof addParticles === "function") {
    addParticles(killX, killY, 64, "#f59e0b", 320, 1.0, 6.5);
    addParticles(killX, killY, 34, "#c084fc", 260, 0.9, 5.5);
    addParticles(killX, killY, 22, "#fef08a", 210, 0.75, 4.5);
  }

  var killerTeam = (source && (source.team === "blue" || source.team === "red")) ? source.team : null;
  if (killerTeam && G.heroes) {
    for (var i = 0; i < G.heroes.length; i++) {
      var hh = G.heroes[i];
      if (hh && hh.team === killerTeam) {
        if (typeof gainGold === "function") {
          gainGold(hh, EPIC_CONFIG.teamGold, hh === source ? { x: killX, y: killY } : null);
        }
        if (typeof gainXp === "function") gainXp(hh, EPIC_CONFIG.teamXp);
        hh.epicBuffUntil = G.time + EPIC_CONFIG.buffDur;
        if (hh.alive && typeof addText === "function") {
          addText(hh.x, hh.y - 22, "🐉 巨龍之力 " + EPIC_CONFIG.buffDur + "s", "#fde047", true);
        }
      }
    }
  }

  var killerPayload;
  if (source && source.kind === "hero") {
    var kArchObj = ARCHETYPES[source.archetype];
    var kName = (typeof getHeroDisplayName === "function")
      ? getHeroDisplayName(source, true)
      : ((typeof shortHeroName === "function" && kArchObj) ? shortHeroName(kArchObj) : source.name);
    killerPayload = {
      killerArch: source.archetype,
      killerTeam: killerTeam || "neutral",
      killerName: kName
    };
  } else {
    killerPayload = {
      killerArch: null,
      killerBadge: "team_crest",
      killerTeam: killerTeam || "neutral",
      killerName: killerTeam ? (TEAM[killerTeam].name + "方") : "戰場"
    };
  }
  if (typeof enqueueKillBanner === "function") {
    enqueueKillBanner({
      killerArch: killerPayload.killerArch,
      killerBadge: killerPayload.killerBadge || null,
      killerTeam: killerPayload.killerTeam,
      killerName: killerPayload.killerName,
      victimArch: null,
      victimBadge: "epic",
      victimTeam: "epic",
      victimName: EPIC_CONFIG.name,
      label: "擊殺巨龍",
      tag: "全隊獲巨龍之力",
      tone: killerTeam || "neutral",
      showSlash: true,
      durMs: 2500
    });
  }
  var nextPitLabel = G.epic.pitIndex === 0 ? "左上野坑" : "右下野坑";
  if (typeof feed === "function") {
    feed("🐉 " + killerPayload.killerName + " 擊殺了" + EPIC_CONFIG.name + "！全隊獲得巨龍之力（下輪刷新：" + nextPitLabel + "）");
  }
  if (typeof sfx === "function") sfx("tower");
}

function updateEpicMonster(mon, dt) {
  if (!mon || !G) return;
  if (!G.epic || !G.epic.initialized) initEpicMatch();
  mon.flash = Math.max(0, (mon.flash || 0) - dt);
  if (!mon.alive) {
    if (G.time >= mon.respawnAt && G.mode === "playing") {
      spawnEpicMonsterNow(mon, false);
    }
    return;
  }
  mon.atkCd -= dt;
  if (typeof updatePoison === "function") updatePoison(mon);
  if (typeof updateRedBurn === "function") updateRedBurn(mon);
  if (!mon.alive) return;
  if ((typeof isStunned === "function" && isStunned(mon)) ||
      (typeof isSleeping === "function" && isSleeping(mon))) {
    mon.moving = false;
    return;
  }

  // 巨龍重擊蓄力前搖與 AOE 結算
  if (mon.epicSlamWindup) {
    mon.moving = false;
    mon.epicSlamWindup.t += dt;
    if (mon.epicSlamWindup.t >= mon.epicSlamWindup.dur) {
      var slamR = mon.epicSlamWindup.radius || EPIC_CONFIG.slamRadius;
      var slamDmg = Math.round(mon.ad * EPIC_CONFIG.slamDmgMul);
      mon.epicSlamWindup = null;
      var targets = (G.heroes || []).concat(G.minions || []);
      for (var i = 0; i < targets.length; i++) {
        var u = targets[i];
        if (!u || !u.alive) continue;
        if (typeof isKongFlying === "function" && isKongFlying(u)) continue;
        if (dist(mon, u) <= slamR + (u.r || 18) * 0.5) {
          damage(u, slamDmg, mon, { dmgType: "magic", skill: true });
          if (u.alive && typeof applySlow === "function") {
            applySlow(u, EPIC_CONFIG.slamSlowFactor, EPIC_CONFIG.slamSlowDur);
          }
        }
      }
      if (G.aoes) {
        G.aoes.push({ kind: "ring", x: mon.x, y: mon.y, r: slamR, t: 0, dur: 0.42, team: "neutral" });
      }
      if (typeof addParticles === "function") {
        addParticles(mon.x, mon.y, 26, "#f59e0b", 260, 0.55, 5.5);
        addParticles(mon.x, mon.y, 14, "#c084fc", 210, 0.45, 4.5);
      }
      if (typeof sfx === "function") sfx("boom");
    }
    return;
  }

  var target = mon.aggro;
  var leashR = mon.leashRange || EPIC_CONFIG.leashRange;
  var grace = EPIC_CONFIG.leashGrace || 1.5;
  var invalidTarget = !target || !target.alive ||
    (typeof isKongFlying === "function" && isKongFlying(target)) ||
    (typeof sheikIsStealthed === "function" && sheikIsStealthed(target));
  var dHomeTarget = invalidTarget ? 1e9 : distXY(mon.homeX, mon.homeY, target.x, target.y);
  var dHomeMon = distXY(mon.homeX, mon.homeY, mon.x, mon.y);
  var hardBreak = invalidTarget || dHomeTarget > leashR + 140;
  var softOut = !hardBreak && (dHomeTarget > leashR || dHomeMon > leashR);
  var leashBroken = false;
  if (hardBreak) {
    leashBroken = true;
    mon.leashOutTimer = 0;
  } else if (softOut) {
    mon.leashOutTimer = (mon.leashOutTimer || 0) + dt;
    if (mon.leashOutTimer >= grace) {
      leashBroken = true;
      mon.leashOutTimer = 0;
    } else if (dHomeMon > 12) {
      moveToward(mon, mon.homeX, mon.homeY, dt, 125);
      return;
    }
  } else {
    mon.leashOutTimer = 0;
  }

  if (leashBroken) {
    mon.aggro = null;
    mon.epicSlamWindup = null;
    if (dHomeMon > 8) {
      moveToward(mon, mon.homeX, mon.homeY, dt, 200);
    } else {
      mon.moving = false;
    }
    mon.hp = Math.min(mon.maxHp, mon.hp + mon.maxHp * JUNGLE_LEASH_HEAL_RATE * dt);
    return;
  }

  var speed = (mon.speed || EPIC_CONFIG.speed) * (G.time < mon.slowUntil ? 1 - mon.slowFactor : 1);
  var d = dist(mon, target);
  if (d <= (mon.r || EPIC_CONFIG.r) + 38 + (target.r || 20)) {
    mon.moving = false;
    mon.facing = Math.atan2(target.y - mon.y, target.x - mon.x);
    if (mon.atkCd <= 0) {
      mon.epicAtkCount = (mon.epicAtkCount || 0) + 1;
      if (mon.epicAtkCount % EPIC_CONFIG.slamEvery === 0) {
        mon.epicSlamWindup = {
          t: 0,
          dur: EPIC_CONFIG.slamWindupDur,
          radius: EPIC_CONFIG.slamRadius
        };
        mon.atkCd = 1.45;
      } else {
        mon.atkCd = (mon.atkCdBase || EPIC_CONFIG.atkCd) *
          (G.time < (mon.atkSpdDownUntil || 0) ? 1 / 0.75 : 1) *
          ((target.kind === "hero" && hasItem(target, "paladin_shield") &&
            dist(mon, target) <= 180) ? 1 / 0.80 : 1);
        damage(target, mon.ad, mon, { dmgType: "phys", basic: true });
        if (typeof addParticles === "function") {
          addParticles(target.x, target.y - 12, 11, "#fcd34d", 180, 0.38, 4.5);
        }
        if (G.aoes) {
          G.aoes.push({ kind: "slash", x: mon.x, y: mon.y, r: (mon.r || 44) + 64, angle: mon.facing, arc: 1.75, t: 0, dur: 0.22, team: "neutral" });
        }
      }
    }
  } else {
    moveToward(mon, target.x, target.y, dt, speed);
  }
}

function drawEpicMonster(mon, now) {
  if (!mon) return;
  if (!mon.alive) {
    var remain = Math.max(0, Math.ceil((mon.respawnAt || 0) - G.time));
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 3.2;
    ctx.setLineDash([12, 9]);
    ctx.beginPath();
    ctx.arc(mon.homeX, mon.homeY, 54 + Math.sin(now / 360) * 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = "900 16px 'PingFang TC','Microsoft JhengHei',sans-serif";
    ctx.textAlign = "center";
    var timerTxt = EPIC_CONFIG.icon + " " + (remain >= 60 ? fmtTime(remain) : (remain + "s"));
    var pw = 128;
    ctx.fillStyle = "rgba(18, 12, 28, 0.86)";
    roundRect(mon.homeX - pw / 2, mon.homeY - 16, pw, 30, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.72)";
    ctx.lineWidth = 1.6;
    roundRect(mon.homeX - pw / 2, mon.homeY - 16, pw, 30, 8);
    ctx.stroke();
    ctx.fillStyle = "#fde68a";
    ctx.fillText(timerTxt, mon.homeX, mon.homeY + 4);
    ctx.restore();
    return;
  }

  // 巨龍重擊地面預警圈
  if (mon.epicSlamWindup) {
    var sp = clamp(mon.epicSlamWindup.t / Math.max(0.01, mon.epicSlamWindup.dur), 0, 1);
    var sr = mon.epicSlamWindup.radius || EPIC_CONFIG.slamRadius;
    ctx.save();
    ctx.fillStyle = "rgba(245, 158, 11, 0.16)";
    ctx.beginPath();
    ctx.arc(mon.x, mon.y, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.90)";
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.fillStyle = "rgba(239, 68, 68, 0.28)";
    ctx.beginPath();
    ctx.arc(mon.x, mon.y, sr * sp, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  var bob = mon.moving ? Math.abs(Math.sin(mon.walkPhase)) * 5 : Math.sin(now / 420) * 3;
  var fx = Math.cos(mon.facing), fy = Math.sin(mon.facing);
  var wingFlap = Math.sin(now / 260) * 7;

  // 地面陰影與金紫光環
  ctx.fillStyle = "rgba(0,0,0,.38)";
  ctx.beginPath();
  ctx.ellipse(mon.x + 6, mon.y + 38, 52, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(251, 191, 36, 0.88)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(mon.x, mon.y + 35, 58 + Math.sin(now / 280) * 3.5, 20, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(192, 132, 252, 0.58)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(mon.x, mon.y + 35, 67 - Math.sin(now / 280) * 3, 24, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.translate(mon.x, mon.y - bob);

  // 雙翼
  ctx.fillStyle = "#581c87";
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-18, -6);
  ctx.lineTo(-68, -28 + wingFlap);
  ctx.lineTo(-56, 10 + wingFlap * 0.5);
  ctx.lineTo(-24, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(18, -6);
  ctx.lineTo(68, -28 + wingFlap);
  ctx.lineTo(56, 10 + wingFlap * 0.5);
  ctx.lineTo(24, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 龍軀主體
  var bg = ctx.createRadialGradient(-12, -20, 8, 0, 0, 52);
  bg.addColorStop(0, "#fde68a");
  bg.addColorStop(0.45, "#d97706");
  bg.addColorStop(0.82, "#6b21a8");
  bg.addColorStop(1, "#3b0764");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(254, 240, 138, 0.90)";
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // 結晶龍角
  ctx.fillStyle = "#fde047";
  [[-22, -32, 28, -0.35], [22, -32, 28, 0.35], [0, -40, 22, 0]].forEach(function (hc) {
    ctx.save();
    ctx.translate(hc[0], hc[1]);
    ctx.rotate(hc[3]);
    ctx.beginPath();
    ctx.moveTo(0, -hc[2]);
    ctx.lineTo(9, 10);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // 胸口金晶核心
  var pulse = 1 + Math.sin(now / 260) * 0.14;
  ctx.save();
  ctx.translate(0, 4);
  ctx.scale(pulse, pulse);
  if (typeof LOW_FX === "undefined" || !LOW_FX) {
    ctx.shadowColor = "#f59e0b";
    ctx.shadowBlur = 22;
  }
  ctx.fillStyle = "#fef9c3";
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(13, 0);
  ctx.lineTo(0, 18);
  ctx.lineTo(-13, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 雙眼追蹤朝向
  ctx.fillStyle = "#fef08a";
  ctx.beginPath();
  ctx.arc(fx * 16 - fy * 11, -18 + fy * 8 + fx * 5, 4.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(fx * 16 + fy * 11, -18 + fy * 8 - fx * 5, 4.8, 0, Math.PI * 2);
  ctx.fill();

  if (G.time < mon.slowUntil) {
    ctx.fillStyle = "rgba(165,243,252,.36)";
    ctx.beginPath();
    ctx.arc(0, -2, 48, 0, Math.PI * 2);
    ctx.fill();
  }
  if (mon.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255," + (mon.flash * 3.2) + ")";
    ctx.beginPath();
    ctx.arc(0, -2, 48, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (typeof isStunned === "function" && isStunned(mon)) {
    ctx.font = "26px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("💫", mon.x, mon.y - 86);
  }
  ctx.font = "900 15px 'PingFang TC','Microsoft JhengHei',sans-serif";
  ctx.textAlign = "center";
  var label = EPIC_CONFIG.icon + " " + EPIC_CONFIG.name;
  var tw = ctx.measureText(label).width;
  ctx.fillStyle = "rgba(16, 10, 26, 0.82)";
  roundRect(mon.x - tw / 2 - 10, mon.y - 114, tw + 20, 23, 6);
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.fillText(label, mon.x, mon.y - 97);

  drawBar(mon.x, mon.y - 84, 128, 11, mon.hp / Math.max(1, mon.maxHp), "#f59e0b", now);
  drawUnitStatus(mon, now, 126);
}

function drawEpicMinimap(mmx, sx, sy, now) {
  if (!mmx || !G || !G.epicMonster) return;
  var mon = G.epicMonster;
  var mx = mon.homeX * sx;
  var my = mon.homeY * sy;
  mmx.save();
  if (mon.alive) {
    var pulse = 1 + Math.sin((now || 0) / 280) * 0.14;
    mmx.fillStyle = "#f59e0b";
    mmx.strokeStyle = "#fef9c3";
    mmx.lineWidth = 2.6;
    mmx.beginPath();
    mmx.arc(mx, my, 10.5 * pulse, 0, Math.PI * 2);
    mmx.fill();
    mmx.stroke();
    mmx.fillStyle = "#1e1b4b";
    mmx.font = "900 12px sans-serif";
    mmx.textAlign = "center";
    mmx.fillText("龍", mx, my + 4.2);
  } else {
    var remain = Math.max(0, Math.ceil((mon.respawnAt || 0) - G.time));
    mmx.fillStyle = "rgba(30, 20, 44, 0.88)";
    mmx.strokeStyle = "rgba(251, 191, 36, 0.8)";
    mmx.lineWidth = 2;
    mmx.beginPath();
    mmx.arc(mx, my, 9.8, 0, Math.PI * 2);
    mmx.fill();
    mmx.stroke();
    mmx.fillStyle = "#fde68a";
    mmx.font = "900 9.5px sans-serif";
    mmx.textAlign = "center";
    var txt = remain >= 60 ? fmtTime(remain) : (remain + "s");
    mmx.fillText(txt, mx, my + 3.4);
  }
  mmx.restore();
}
