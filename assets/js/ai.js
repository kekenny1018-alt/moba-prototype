"use strict";
/* assets/js/ai.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：getEnemyTowerThreat/aiBuy/aiSpendSkillPoints/updateAI/updateMinion（純宣告） */
function aiRand() {
  return (typeof nextRand === "function" && typeof G !== "undefined" && G) ? nextRand() : Math.random();
}
function aiSpendSkillPoints(h) {
  if (!h || !h.skillRanks) return;
  var order = AI_SKILL_ORDER[h.archetype] || AI_SKILL_ORDER.ranged;
  var guard = 0;
  while ((h.skillPoints || 0) > 0 && guard++ < 24) {
    var spent = false;
    for (var i = 0; i < order.length; i++) {
      if (canLevelSkill(h, order[i])) { levelUpSkill(h, order[i]); spent = true; break; }
    }
    if (!spent) break;   // 點數留待升級（門檻未到）不硬點
  }
}
function updateMinion(m, dt) {
  if (!m.alive) return;
  m.atkCd -= dt; m.flash = Math.max(0, m.flash - dt);
  updatePoison(m);   // 任務二十六：中毒結算
  updateRedBurn(m);  // 任務五十三：紅 Buff 真傷灼燒結算
  if (!m.alive) return;
  if (isStunned(m) || isSleeping(m)) { m.moving = false; return; }
  var pushSign = teamPushSign(m.team);   // 任務十四：沿 s 軸推向敵方
  var target = null;

  if (m.aggroTarget && m.aggroTarget.alive && !isKongFlying(m.aggroTarget) && !sheikIsStealthed(m.aggroTarget) &&
      (typeof canTeamSee !== "function" || canTeamSee(m.team, m.aggroTarget)) &&
      G.time < m.aggroUntil && dist(m, m.aggroTarget) < 420)   // 任務三十四 / v1.1-c：進草或隱匿斷小兵仇恨
    target = m.aggroTarget;
  else {
    m.aggroTarget = null;
    // v1.1-g：進塔範圍或貼近敵方建築時優先拆塔；否則先打小兵再打近身英雄
    var foeStruct = frontStructure(enemyOf(m.team));
    if (foeStruct && foeStruct.alive && !structureInvulnerable(foeStruct) &&
        dist(m, foeStruct) <= structureRange(foeStruct) + 35) {
      target = foeStruct;
    } else {
      target = nearestEnemyUnit(m, 265, false);
      if (!target) {
        var foeHero = G.heroes.filter(function (h) {
          return h.alive && h.team !== m.team && !isKongFlying(h) && !sheikIsStealthed(h) &&
            (typeof canTeamSee !== "function" || canTeamSee(m.team, h));
        })[0];
        if (foeHero && dist(m, foeHero) < 190) target = foeHero;
      }
      if (!target) target = foeStruct;
    }
  }
  if (!target) {
    // 任務十四：無鎖定目標沿兵線主軸前進——前瞻 140px、法線偏移收斂至 laneOff
    var lc = toLaneCoord(m.x, m.y);
    var nextS = clamp(lc.s + pushSign * 140, 0, LANE.len);
    var ahead = lanePoint(nextS, m.laneOff);
    moveToward(m, ahead.x, ahead.y, dt,
      m.speed * (G.time < (m.slowUntil || 0) ? 1 - m.slowFactor : 1) *
        (G.time < (m.speedBuffUntil || 0) ? 1 + (m.speedBuffFactor || 0) : 1));
    return;
  }

  var d = dist(m, target);
  var reach = m.range + target.r;
  if (d <= reach) {
    m.moving = false;
    m.facing = Math.atan2(target.y - m.y, target.x - m.x);
    if (m.atkCd <= 0) {
      // 任務三十六護衛軍降攻速/聖騎光環：攻速降低換算為攻擊間隔拉長
      m.atkCd = (m.type === "caster" ? 1.25 : 1.1) *
        (G.time < (m.atkSpdDownUntil || 0) ? 1 / 0.80 : 1) *
        ((target.kind === "hero" && hasItem(target, "paladin_shield") &&
          dist(m, target) <= 180) ? 1 / 0.84 : 1);
      var rampMin = Math.max(0, (G.time - MINION_RAMP_START) / 60);
      var structMul = Math.min(MINION_STRUCT_MUL_CAP, 1 + rampMin * MINION_RAMP_STRUCT_PER_MIN);   // 任務六十二：3 分鐘起對建築逐分增傷
      if (m.type === "caster") {
        var cDmg = m.ad * ((target.kind === "tower" || target.kind === "nexus") ? structMul : 1);
        G.projectiles.push({ kind: "caster", team: m.team, source: m, target: target,
          x: m.x, y: m.y - 14, speed: 430, dmg: cDmg, radius: 6, life: 2.5,
          color: TEAM[m.team].main, dmgType: "magic" });
      } else {
        var dmg = m.ad;
        if (target.kind === "tower" || target.kind === "nexus")
          dmg *= (m.type === "siege" ? 2.1 : 0.85) * structMul;
        damage(target, dmg, m, { basic: true });   // 任務三十六近戰小兵普攻旗標（護衛軍/物防鞋判定）
        addParticles(target.x, target.y, 3, "#e2e8f0", 90, 0.3, 3);
      }
    }
  } else {
    // 任務十四：朝目標移動改 (s,d) 運算——目標點沿 s 軸退 target.r*0.4（貼建築邊緣），
    // 打建築時法線偏移收斂至 laneOff*0.7（保持在兵線附近，0° 與改版前完全一致），
    // 打小兵/英雄時 d 對齊目標 d
    var tc = toLaneCoord(target.x, target.y);
    var aimD = (target.kind === "minion" || target.kind === "hero") ? tc.d : m.laneOff * 0.7;
    var aim = lanePoint(tc.s - pushSign * (target.r * 0.4), aimD);
    moveToward(m, aim.x, aim.y, dt,
      m.speed * (G.time < (m.slowUntil || 0) ? 1 - m.slowFactor : 1) *
        (G.time < (m.speedBuffUntil || 0) ? 1 + (m.speedBuffFactor || 0) : 1));
  }
}

/* ---------- AI 英雄 ---------- */
function aiBuy(h, force) {
  if (G.time < 18 && !force) return;   // 開局先讓玩家有時間買第一件散件（訓練 +14000 force 立即買）
  // 任務十九：AI 依 REC_ORDER 目標大裝走散件合成（recommendedItems 已判定：
  // 買得起大裝先合成、否則買得起的散件；第 6 大裝時 5 大+1 空先買散件
  // 填滿、存夠差價後滿格合成，不跳買大裝、不卡格）
  var guard = 0;
  while (guard++ < 8) {
    var recs = recommendedItems(h);
    if (!recs.length) break;
    var item = recs[0];
    if (item.tier === 2 && h.items.length < MAX_ITEMS &&
        getItemPurchaseInfo(h, item).consumeIdx.length === 0)
      item = itemById(item.recipe[0]);   // 先買散件再合成，不跳買大裝
    if (!purchaseItem(h, item)) break;
    if (item.tier === 2) feed("敵方英雄合成了" + item.icon + item.name);
  }
}
/* Gemini 任務六建立、任務七收窄、任務九統一坦塔半徑、任務十二主堡納入攻防：
   掃描存活敵方建築（tower/nexus），射程依建築（塔 310 / 主堡 295）+ 緩衝 pad 14；
   hasMinionTank 為建築中心射程+30（塔 340 / 主堡 325）內有存活己方小兵，
   與無兵減傷 100% 恢復半徑一致。優先回傳鎖定 h 者，其次最近的塔/主堡威脅；
   規則 A/B 對塔與主堡皆適用（有兵坦住正常拆、無兵/被鎖定撤出等兵線）。 */
function getEnemyTowerThreat(h) {
  var pad = 14;   // 任務七：38 -> 14
  var targeting = null, nearestTower = null, nearestNexus = null;
  G.structures.forEach(function (st) {
    if (!st.alive || st.team === h.team) return;
    var d = dist(h, st);
    // aggroHero 需同時檢查 aggroUntil，過期仇恨不算鎖定（updateTower 每幀亦會清除）
    var isTargetingMe = st.currentTarget === h ||
      (st.aggroHero === h && G.time < st.aggroUntil);
    var rng = structureRange(st);
    var inRange = d < rng + pad;
    if (!isTargetingMe && !inRange) return;
    var hasMinionTank = false;
    for (var i = 0; i < G.minions.length; i++) {
      var m = G.minions[i];
      if (m.alive && m.team === h.team && dist(m, st) <= rng + 30) {   // 塔 340 / 主堡 325，與減傷半徑一致
        hasMinionTank = true; break;
      }
    }
    var info = { tower: st, dist: d, range: rng, isTargetingMe: isTargetingMe,
                 inRange: inRange, hasMinionTank: hasMinionTank };
    if (isTargetingMe) {
      if (!targeting || d < targeting.dist) targeting = info;
    } else if (st.kind === "tower") {
      if (!nearestTower || d < nearestTower.dist) nearestTower = info;
    } else if (!nearestNexus || d < nearestNexus.dist) {
      nearestNexus = info;
    }
  });
  return targeting || nearestTower || nearestNexus;
}
function pickAiEnemyHero(h) {
  var best = null, bd = 1e9, fallback = null;
  for (var i = 0; i < G.heroes.length; i++) {
    var o = G.heroes[i];
    if (o.team === h.team) continue;
    if (!fallback) fallback = o;
    if (!o.alive) continue;
    var d = dist(h, o);
    if (d < bd) { bd = d; best = o; }
  }
  return best || fallback || h;
}
function findEnemyWarningThreat(h) {
  var enemyTeam = enemyOf(h.team);
  for (var i = 0; i < G.aoes.length; i++) {
    var a = G.aoes[i];
    if (a.team !== enemyTeam || a.fired) continue;
    if ((a.kind === "meteor" || a.kind === "samusBomb" || a.kind === "lianggeQ") &&
        distXY(a.x, a.y, h.x, h.y) <= (a.r || 95) + 18)
      return { x: a.x, y: a.y, r: a.r || 95, isUlt: a.kind === "meteor" };
  }
  for (var j = 0; j < G.heroes.length; j++) {
    var o = G.heroes[j];
    if (!o.alive || o.team !== enemyTeam) continue;
    if (o.kongLaunch && distXY(o.kongLaunch.targetX, o.kongLaunch.targetY, h.x, h.y) <= 185)
      return { x: o.kongLaunch.targetX, y: o.kongLaunch.targetY, r: 170, isUlt: true };
    if (o.kongWindup && distXY(o.kongWindup.ox, o.kongWindup.oy, h.x, h.y) <= (o.kongWindup.len || 136) + 28)
      return { x: o.kongWindup.ox, y: o.kongWindup.oy, r: 120, isUlt: false };
    if (o.peachChannelR && dist(o, h) <= 275)
      return { x: o.x, y: o.y, r: 260, isUlt: true };
    if (o.meleeRWindup && dist(o, h) <= (o.meleeRWindup.radius || 190) + 28)
      return { x: o.x, y: o.y, r: (o.meleeRWindup.radius || 190), isUlt: true };
    if (o.brickEWindup && distXY(o.brickEWindup.x, o.brickEWindup.y, h.x, h.y) <= (o.brickEWindup.r || 90) + 24)
      return { x: o.brickEWindup.x, y: o.brickEWindup.y, r: (o.brickEWindup.r || 90) + 12, isUlt: false };
    if (o.brickRChannel && dist(o, h) <= (o.brickRChannel.r || 175) + 24 &&
        Math.abs(angDiff(safeAngleTo(o, h, o.brickRChannel.angle), o.brickRChannel.angle)) <= (o.brickRChannel.halfArc || Math.PI / 6) + 0.2)
      return { x: o.x, y: o.y, r: (o.brickRChannel.r || 175), isUlt: true };
    if (o.yoneRWindup) {
      var yw = o.yoneRWindup, yCos = Math.cos(yw.angle), ySin = Math.sin(yw.angle);
      var ydx = h.x - yw.ox, ydy = h.y - yw.oy;
      var yProj = ydx * yCos + ydy * ySin;
      var yPerp = Math.abs(-ydx * ySin + ydy * yCos);
      if (yProj >= -20 && yProj <= yw.len + 30 && yPerp <= yw.halfW + 45)
        return { x: yw.ox + yCos * clamp(yProj, 0, yw.len), y: yw.oy + ySin * clamp(yProj, 0, yw.len), r: yw.halfW + 50, isUlt: true };
    }
    if (o.foxSquadron && o.foxSquadron.waves < 15) {
      var sq = o.foxSquadron, seg = sq.segments[sq.waves];
      var midD = (seg[0] + seg[1]) * 0.5;
      var sx = sq.ox + Math.cos(sq.angle) * midD, sy = sq.oy + Math.sin(sq.angle) * midD;
      if (distXY(sx, sy, h.x, h.y) <= sq.halfW + 65)
        return { x: sx, y: sy, r: sq.halfW + 50, isUlt: true };
    }
  }
  return null;
}
/* v1.1-f：史詩野坑口導航繞牆輔助（確保從背面或側翼也能從坑口進坑打遠古巨龍，不撞 C 字岩壁） */
function steerAroundEpicPit(h, tx, ty) {
  if (typeof EPIC_PITS === "undefined" || !EPIC_PITS || !EPIC_PITS.length) {
    return { x: tx, y: ty };
  }
  for (var i = 0; i < EPIC_PITS.length; i++) {
    var pit = EPIC_PITS[i];
    if (distXY(tx, ty, pit.x, pit.y) >= pit.wallArcR + pit.wallThickR + 20) continue;
    var heroDist = distXY(h.x, h.y, pit.x, pit.y);
    var heroAng = Math.atan2(h.y - pit.y, h.x - pit.x);
    var diff = angDiff(heroAng, pit.mouthAngle);
    if (heroDist < pit.pitR - 12 || Math.abs(diff) < 0.85) {
      return { x: tx, y: ty };
    }
    if (Math.abs(diff) > 1.75) {
      var sideSign = diff >= 0 ? 1 : -1;
      var sideAng = pit.mouthAngle + sideSign * 1.15;
      var sideR = pit.wallArcR + pit.wallThickR + 62;
      return {
        x: clamp(pit.x + Math.cos(sideAng) * sideR, 70, WORLD.w - 70),
        y: clamp(pit.y + Math.sin(sideAng) * sideR, 80, WORLD.h - 80)
      };
    }
    var mouthR = pit.wallArcR + pit.wallThickR + 52;
    return {
      x: clamp(pit.x + Math.cos(pit.mouthAngle) * mouthR, 70, WORLD.w - 70),
      y: clamp(pit.y + Math.sin(pit.mouthAngle) * mouthR, 80, WORLD.h - 80)
    };
  }
  return { x: tx, y: ty };
}

function updateAI(h, dt) {
  if (!h.alive) return;
  if ((h.skillPoints || 0) > 0) aiSpendSkillPoints(h);   // 任務二十：有點先點（未學技能 castSkill 亦會擋）
  var ai = h.ai, foe = pickAiEnemyHero(h), enemyTeam = enemyOf(h.team);
  var diff = G.diff || DIFFS.normal;
  /* 任務三十四 AI 隱匿應對：玩家希克煙內隱匿時，AI 不取得精確座標，
     只用隱匿前最後已知位置移動/範圍技覆蓋，不貼身普攻精確鎖定。
     knownFoe 在可見時即敵方英雄本體座標、隱匿時凍結為 lastKnown。 */
  var foeStealthed = !!(foe && foe.alive && (
    (typeof sheikIsStealthed === "function" && sheikIsStealthed(foe)) ||
    (typeof canTeamSee === "function" && !canTeamSee(h.team, foe))
  ));
  if (foe && foe.alive && !foeStealthed) {
    ai.lastKnownX = foe.x; ai.lastKnownY = foe.y; ai.lastKnownAt = G.time;
  }
  var knownFoe = {
    x: foeStealthed && isFinite(ai.lastKnownX) ? ai.lastKnownX : foe.x,
    y: foeStealthed && isFinite(ai.lastKnownY) ? ai.lastKnownY : foe.y
  };
  // 任務十 AI 森喜鋼：Q 短蓄力約 0.4s 自動放開（任何路徑開始蓄力皆由此收尾，
  // 避免打野/清波 castSkill('q') 後無人放開而永久鎖移動）
  if (h.archetype === "kong" && h.kongChargingQ) {
    if (!ai.kongReleaseAt) ai.kongReleaseAt = G.time + 0.4;
    if (G.time >= ai.kongReleaseAt) { kongReleaseCharge(h); ai.kongReleaseAt = 0; }
  }
  // 任務二十八 AI 薩姆斯（四十六讀 diff.samusCharge）：Q 蓄能後朝目標放開
  if (h.archetype === "samus" && h.samusChargingQ) {
    if (!ai.samusReleaseAt) ai.samusReleaseAt = G.time + (diff.samusCharge || 0.75);
    if (G.time >= ai.samusReleaseAt) {
      var relAng = (foe.alive && dist(h, knownFoe) <= 440)
        ? Math.atan2(knownFoe.y - h.y, knownFoe.x - h.x) +
          (aiRand() * 2 - 1) * (diff.aimErr || 0.15)
        : null;
      samusReleaseCharge(h, relAng);
      ai.samusReleaseAt = 0;
    }
  }
  if (isStunned(h) || isSleeping(h)) return;
  // 任務二十八 AI 薩姆斯 R 雷射（二十九轉速 2.5）：鎖移動，平滑轉向追蹤目標
  if (h.samusBeam) {
    h.moving = false;
    if (foe.alive)
      h.samusBeam.targetAngle = Math.atan2(knownFoe.y - h.y, knownFoe.x - h.x);   // 隱匿時只掃最後位置
    return;
  }
  if (G.training && G.train.aiMode !== "normal") { h.moving = false; return; }  // 木樁/關閉
  if (h.recallActive) { h.moving = false; return; }   // 任務二十四：AI 回城吟唱原地站定，被打斷後下幀走路撤退
  if (h.peachChannelR) { h.moving = false; return; }   // 任務二十六：碧姬 R 吟唱鎖移動
  if (h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0) { h.moving = false; return; }   // 任務六十五/六十六/六十七/六十八：前搖/引導/出鉤與施法硬直鎖移動
  ai.think -= dt;
  var hpRatio = h.hp / h.maxHp;
  var myNexus = nexusOf(h.team);
  var myFountain = FOUNTAIN_POS[h.team], enemyFountain = FOUNTAIN_POS[enemyTeam];
  var myTower = frontStructure(h.team);
  var foeTower = frontStructure(enemyTeam);
  var arch = h.archetype;
  var meleeLike = isMeleeLike(h);
  function tryAiCast(key, aimObj) {
    if (G.time < (ai.nextSkillAt || 0)) return false;
    if (castSkill(h, key, aimObj)) {
      ai.nextSkillAt = G.time + (diff.comboDelay || 0);
      return true;
    }
    return false;
  }

  /* 任務四十六優先級重整（每幀評估，確保不白扛塔與追擊/撤退不衝突）：
     1. 最高優先：被塔鎖定或無兵在塔圈內且無確定進塔斬殺把握 → 立即出塔撤退。
     2. 第二優先：自身危險殘血且無確定收頭把握 → 優先撤退回補。
     3. 第三優先：敵方殘血進斬殺線且自身安全 → 追擊收頭。
     4. 一般狀態：對線消耗／搶尾兵／拉打（受 0.35s stateLockUntil 保護防抖）。 */
  var threat = getEnemyTowerThreat(h);
  var underEmptyTower = !!(threat && threat.inRange && !threat.hasMinionTank);
  var ownSign = teamOwnSign(h.team);     // 沿 s 軸撤回己方（紅 +1 / 藍 -1）
  var pushSign = teamPushSign(h.team);   // 沿 s 軸推向敵方（紅 -1 / 藍 +1）
  var aiRange = heroStats(h).range;
  var engageRange = (arch === "mage" || arch === "samus") ? 540 : (meleeLike ? 540 : (arch === "peach" ? 500 : 450));
  var pHpRatio = foe.maxHp > 0 ? foe.hp / foe.maxHp : 1;
  var distToPlayer = foe.alive ? dist(h, knownFoe) : 1e9;
  var execP = diff.execP || 0.22, execMe = diff.execMe || 0.42;
  var baseRetreat = arch === "tank" ? 0.30 : ((arch === "mage" || arch === "samus") ? 0.42 : 0.37);
  var retreatAt = clamp(baseRetreat + (diff.retreatBonus || 0), 0.22, 0.58);
  var criticalHp = retreatAt * 0.65;
  var foeInFountainBan = foe.alive &&
    distXY(knownFoe.x, knownFoe.y, enemyFountain.x, enemyFountain.y) < FOUNTAIN_BAN_R;
  var canExecute = !foeStealthed && !foeInFountainBan && foe.alive && pHpRatio < execP &&
    distToPlayer <= aiRange + 55 && hpRatio > execMe;
  var canDiveKill = canExecute && !(threat && threat.tower.stackTarget === h && threat.tower.stackCount >= 2) &&
    hpRatio > Math.max(execMe, 0.32);
  var confirmedKill = !foeStealthed && !foeInFountainBan && foe.alive && pHpRatio < execP * 0.72 &&
    distToPlayer <= aiRange + 35 && hpRatio > criticalHp && !underEmptyTower &&
    !(threat && threat.isTargetingMe);
  var execIntent = !foeStealthed && !foeInFountainBan && foe.alive && pHpRatio < execP &&
    hpRatio > execMe && (!underEmptyTower || canDiveKill);
  // 最高優先：只要被塔鎖定或無兵在塔圈內且非確定進塔強殺，一律撤離塔圈
  var towerRetreat = !!(threat && (threat.isTargetingMe || underEmptyTower) && !canDiveKill);
  var noHeroAggro = foeInFountainBan || towerRetreat || !!(threat &&
    threat.dist < threat.range + 10 && !threat.hasMinionTank && !canDiveKill);
  /* 任務二十四 AI 三鍵（每幀判定，依難度控制躲招與閃現）：
     瞬移：hp<28% 且敵人 240 內威脅，或僅困難/地獄在高閃避率下躲大招紅圈；
     恢復：hp<68% 且距敵 >300 或脫戰（4 秒未受英雄傷）且不在泉水圈；
     回城：hp<35%、距自家泉水 >650、不在敵塔威脅、距敵 >520、周圍 260 無敵方小兵。 */
  if (!kongLocked(h) && !h.kongChargingQ && !h.samusChargingQ) {
    var utilDanger = (diff.dashDodge && diff.dodgeChance >= 0.7) && G.aoes.some(function (a) {
      return a.kind === "meteor" && a.team === enemyTeam && !a.fired &&
             distXY(a.x, a.y, h.x, h.y) < a.r;
    });
    if ((hpRatio < 0.28 && foe.alive && distToPlayer <= 240) ||
        (utilDanger && aiRand() < (diff.dodgeChance || 0))) {
      var toFountain = Math.atan2(myFountain.y - h.y, myFountain.x - h.x);
      var flickAngles = [toFountain, toFountain + 0.6, toFountain - 0.6,
                         toFountain + 1.2, toFountain - 1.2];
      for (var fai = 0; fai < flickAngles.length; fai++) {
        var flx = clamp(h.x + Math.cos(flickAngles[fai]) * FLICKER_DIST, 46, WORLD.w - 46);
        var fly = clamp(h.y + Math.sin(flickAngles[fai]) * FLICKER_DIST, 60, WORLD.h - 60);
        if (distXY(flx, fly, enemyFountain.x, enemyFountain.y) < FOUNTAIN_BAN_R) continue;
        if (castFlicker(h, flickAngles[fai])) break;
      }
    }
    if (hpRatio < 0.68 && h.hp < h.maxHp &&
        distXY(h.x, h.y, myFountain.x, myFountain.y) > FOUNTAIN_R &&
        ((!foe.alive || distToPlayer > 300) || G.time - h.lastHeroDamagedAt > 4))
      castRecovery(h);
    if (hpRatio < 0.35 && G.time >= (ai.recallRetryAt || 0) &&
        distXY(h.x, h.y, myFountain.x, myFountain.y) > 650 &&
        !(threat && threat.inRange) && !towerRetreat &&
        (!foe.alive || distToPlayer > 520) &&
        !G.minions.some(function (m) {
          return m.alive && m.team !== h.team && dist(m, h) <= 260;
        }) &&
        !(G.monsters || []).some(function (jm) {
          return jm && jm.alive && jm.aggro === h && dist(jm, h) <= 260;
        })) {
      if (castRecall(h)) { h.moving = false; return; }
    }
  }
  /* 任務九：無兵線退回目標——己方最前線存活小兵附近（後方 72px 清線站位）；
     無小兵退回前線塔後安全區（主堡則退其後方），不再卡在敵塔邊緣。 */
  var waveFallback = function () {
    var front = null, frontS = 0;
    G.minions.forEach(function (m) {
      if (!m.alive || m.team !== h.team) return;
      var ms = toLaneCoord(m.x, m.y).s;
      if (!front || (pushSign > 0 ? ms > frontS : ms < frontS)) { front = m; frontS = ms; }
    });
    if (front) return lanePoint(frontS + ownSign * 72, ai.strafeDir * 28);
    if (myTower) return lanePoint(toLaneCoord(myTower.x, myTower.y).s +
      ownSign * (myTower.kind === "nexus" ? -140 : 150), 0);
    return lanePoint(LANE.midS + ownSign * 80, 0);
  };

  /* 防卡死偵測 */
  var movedDist = distXY(h.x, h.y, ai.lastX, ai.lastY);
  var wantMove = distXY(h.x, h.y, ai.tx, ai.ty) > 35;
  var atOwnFountain = distXY(h.x, h.y, myFountain.x, myFountain.y) <= FOUNTAIN_R + 30;
  var hasTargetInRange = !!nearestEnemyUnit(h, aiRange + 30, true);
  var trading = foe.alive && distToPlayer <= aiRange + 40;
  if (wantMove && !atOwnFountain && ai.state !== "heal" && ai.state !== "retreat" &&
      !towerRetreat && !trading && !kongLocked(h) &&
      G.time >= (h.attackLockUntil || 0) &&
      !hasTargetInRange && G.time >= ai.unstuckUntil) {
    if (movedDist < 6 * dt) ai.stuckT += dt; else ai.stuckT = 0;
    if (ai.stuckT >= 0.90) {
      ai.stuckT = 0;
      ai.unstuckUntil = G.time + 0.55;
      ai.unstuckDirY = toLaneCoord(h.x, h.y).d < 0 ? -1 : 1;
    }
  } else if (!wantMove || hasTargetInRange) ai.stuckT = 0;
  var edgeDist = foeTower ? dist(h, foeTower) : 1e9;
  var edgeRange = foeTower ? structureRange(foeTower) : TOWER_RANGE;
  if (ai.state === "push" && !towerRetreat && !canDiveKill && !kongLocked(h) &&
      edgeDist >= edgeRange - 12 && edgeDist <= edgeRange + 48 &&
      !hasTargetInRange && !trading && G.time >= ai.unstuckUntil) {
    if (movedDist < 6 * dt) ai.edgeStuckT += dt; else ai.edgeStuckT = 0;
    if (ai.edgeStuckT >= 0.65) {
      ai.edgeStuckT = 0;
      ai.edgeRetreatUntil = G.time + 1.2;
    }
  } else ai.edgeStuckT = 0;
  ai.lastX = h.x; ai.lastY = h.y;

  if (ai.think <= 0) {
    var rMin = diff.reactMin || diff.react || 0.35;
    var rMax = diff.reactMax || rMin;
    ai.think = rMin + aiRand() * Math.max(0, rMax - rMin);
    aiBuy(h);
    // 塔傷疊層危險：被敵塔連打疊到 3 層以上就撤出塔範圍
    var stackDanger = foeTower &&
      foeTower.currentTarget === h && foeTower.stackTarget === h && foeTower.stackCount >= 3;
    var foeTowerDanger = foeTower &&
      dist(knownFoe, foeTower) < structureRange(foeTower) + 33 &&
      !G.minions.some(function (m) { return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30; });
    var foeTowerAlive = !!(foeTower && foeTower.alive && !structureInvulnerable(foeTower));
    var allyMinionsUnderFoeTower = foeTowerAlive && G.minions.some(function (m) {
      return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
    });
    var allyWaveNearFoeTower = foeTowerAlive && G.minions.some(function (m) {
      return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 280;
    });
    var foeDeadPushWindow = foeTowerAlive && !foe.alive && G.minions.some(function (m) {
      return m.alive && m.team === h.team && dist(m, foeTower) <= 1050;
    });
    var hasPushPriority = foeTowerAlive && !stackDanger && (allyMinionsUnderFoeTower || foeDeadPushWindow ||
      (allyWaveNearFoeTower && (dist(h, foeTower) < 780 || pHpRatio < 0.45)));

    var enemyMinionsNearMyTower = G.minions.some(function (m) {
      if (!m.alive || m.team !== enemyTeam) return false;
      if (myTower && dist(m, myTower) < 580) return true;
      var ms = toLaneCoord(m.x, m.y).s;
      return (ms - LANE.midS) * ownSign > -80;
    });
    var laneWaveNearMe = G.minions.some(function (m) {
      if (!m.alive || m.team !== enemyTeam) return false;
      if (dist(h, m) < 540) return true;
      var ms = toLaneCoord(m.x, m.y).s;
      if ((ms - LANE.midS) * ownSign <= -140) return false;
      return G.minions.some(function (am) {
        return am.alive && am.team === h.team && dist(am, m) < 420;
      });
    });
    var nearFoeTowerPush = foeTowerAlive && dist(h, foeTower) < 680 && allyWaveNearFoeTower;
    var waveClearedAndSafe = !enemyMinionsNearMyTower && !laneWaveNearMe && !hasPushPriority && !nearFoeTowerPush;

    // 狀態機（嚴格依 4 層優先級 + 0.35s stateLockUntil 保護）
    if (ai.state === "retreat" || ai.state === "heal") {
      if (hpRatio > 0.85) { ai.state = "push"; ai.stateLockUntil = G.time + 0.35; }
    } else if ((hpRatio < retreatAt && !confirmedKill) || (stackDanger && hpRatio < 0.78)) {
      // 優先級 2：自身危險殘血撤退（繞過 stateLockUntil）
      ai.state = "retreat";
      var dashKey = (arch === "kong" || arch === "samus" || arch === "fox" || arch === "sheik" || arch === "tank") ? "w" : "e";
      if (arch === "assassin" && h.yoneE) {
        tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
      } else if (arch !== "mage" && (diff.dashDodge || hpRatio < criticalHp) && h.cds[dashKey] <= 0 && h.mp >= skillDef(h, dashKey).mana && foe.alive && dist(h, knownFoe) < 340)
        tryAiCast(dashKey, { angle: Math.atan2(myFountain.y - h.y, myFountain.x - h.x), x: myFountain.x, y: myFountain.y });
      if ((arch === "peach" || arch === "fox" || arch === "mage") && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
        tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
      if (arch !== "assassin" && arch !== "ranged" && arch !== "kong" && arch !== "peach" && arch !== "samus" && arch !== "fox" && arch !== "sheik" && arch !== "mage" && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana &&
          ((foe.alive && dist(h, knownFoe) < 230) || nearestEnemyUnit(h, 200, false) || arch === "tank"))
        tryAiCast("w", { angle: Math.atan2(knownFoe.y - h.y, knownFoe.x - h.x), x: knownFoe.x, y: knownFoe.y });
    } else if (!towerRetreat && !foeStealthed && !foeInFountainBan && foe.alive &&
               pHpRatio < execP && hpRatio > execMe && distToPlayer <= engageRange + 140 &&
               (!foeTowerDanger || canDiveKill)) {
      // 優先級 3：敵方殘血且自身安全 → 追擊收頭
      ai.state = "chase";
      ai.stateLockUntil = G.time + 0.35;
    } else if (ai.state === "chase") {
      if (towerRetreat || !foe.alive || foeStealthed || foeInFountainBan ||
          pHpRatio >= execP + 0.08 || hpRatio <= execMe || distToPlayer > engageRange + 190 ||
          (foeTowerDanger && !canDiveKill)) {
        ai.state = "push";
        ai.stateLockUntil = G.time + 0.35;
      }
    } else if (ai.state === "jungle") {
      var mon0 = ai.jungleTarget;
      var monHpPct = mon0 ? (mon0.hp / Math.max(1, mon0.maxHp)) : 1;
      var monAlmostDead = !!(mon0 && mon0.alive && monHpPct < (mon0.isEpic ? 0.22 : 0.30) && dist(h, mon0) <= aiRange + 90);
      var hitByHeroNow = foe.alive && (G.time - (h.lastHeroDamagedAt || -99)) < 1.2 && dist(h, knownFoe) < 420;
      var enemyClosing = !!(mon0 && foe.alive && dist(knownFoe, mon0) < (mon0.isEpic ? 460 : 380) && (hpRatio < 0.72 || hpRatio < pHpRatio - 0.10));
      var towerEmergency = !!(myTower && G.minions.some(function (m) { return m.alive && m.team === enemyTeam && dist(m, myTower) < 440; }));
      if (!mon0 || !mon0.alive || hpRatio < (mon0.isEpic ? 0.42 : 0.48) ||
          hitByHeroNow || enemyClosing || towerEmergency ||
          (enemyMinionsNearMyTower && !monAlmostDead) ||
          (hasPushPriority && !monAlmostDead)) {
        ai.state = (hpRatio < retreatAt + 0.06 || ((enemyClosing || hitByHeroNow) && hpRatio < 0.55)) ? "retreat" : "push";
        ai.jungleTarget = null;
        ai.stateLockUntil = G.time + 0.4;
      }
    } else if (G.time >= (ai.stateLockUntil || 0)) {
      ai.state = "push";
      ai.jungleTarget = null;
      var waveNearCount = G.minions.filter(function (m) {
        return m.alive && m.team === enemyTeam && dist(h, m) < 540;
      }).length;
      var canCheckDragon = !enemyMinionsNearMyTower && !hasPushPriority && !nearFoeTowerPush &&
        (!laneWaveNearMe || (!foe.alive && waveNearCount <= 1)) &&
        hpRatio >= 0.58 && h.level >= 4 && (diff.kiteChance || 0.5) >= 0.25;
      var canCheckCamp = waveClearedAndSafe && hpRatio > 0.65 && h.level >= 2 && (diff.kiteChance || 0.5) >= 0.25;
      if (canCheckDragon || canCheckCamp) {
        var bestMon = null, bestMonScore = -1e9;
        var isApHero = arch === "mage" || arch === "peach" || arch === "samus";
        (G.monsters || []).forEach(function (cand) {
          if (!cand || !cand.alive) return;
          var dCand = dist(h, cand);
          if (dCand > (cand.isEpic ? 1850 : 1350)) return;
          var sc;
          if (cand.isEpic) {
            if (!canCheckDragon) return;
            var foeToEpic = foe.alive ? dist(knownFoe, cand) : 9999;
            if (foe.alive && foeToEpic <= 460 && pHpRatio >= hpRatio - 0.12) return;
            sc = (!foe.alive ? 320 : 210) - dCand * 0.14;
          } else {
            if (!canCheckCamp) return;
            var ownSide = cand.side === h.team;
            if (!ownSide && ((diff.kiteChance || 0) < 0.85 || hpRatio < 0.78)) return;
            if (cand.campType !== "small" && (h.level < 3 || hpRatio < 0.68)) return;
            var foeDistToCamp = foe.alive ? dist(knownFoe, cand) : 9999;
            var playerAway = !foe.alive || foeDistToCamp > (ownSide ? 420 : 650) ||
              (foe.hp / foe.maxHp < hpRatio - 0.25);
            if (!playerAway) return;
            sc = (ownSide ? 180 : 0) - dCand * 0.25 +
              (cand.campType === "blue" && isApHero ? 90 : 0) +
              (cand.campType === "red" && !isApHero ? 90 : 0) +
              (cand.campType === "small" && hpRatio < 0.75 ? 70 : 0);
          }
          if (sc > bestMonScore) { bestMonScore = sc; bestMon = cand; }
        });
        if (bestMon && aiRand() < (bestMon.isEpic ? ((diff.kiteChance || 0) >= 0.50 ? 0.90 : 0.65) : 0.45)) {
          ai.state = "jungle";
          ai.jungleTarget = bestMon;
          ai.stateLockUntil = G.time + 0.5;
        }
      }
    }

    // 目標位置
    if (ai.state === "retreat" || ai.state === "heal") {
      ai.tx = myFountain.x; ai.ty = myFountain.y;
      if (distXY(h.x, h.y, myFountain.x, myFountain.y) <= FOUNTAIN_R) ai.state = "heal";
    } else if (ai.state === "jungle" && ai.jungleTarget && ai.jungleTarget.alive) {
      var jt = ai.jungleTarget;
      if (jt.isEpic) {
        var eAnchorD = meleeLike ? 60 : Math.min(145, aiRange * 0.72);
        var eMouth = (typeof getEpicPit === "function" && G.epic)
          ? getEpicPit(G.epic.pitIndex).mouthAngle
          : (jt.facing || 0);
        var eGoal = steerAroundEpicPit(h, jt.homeX + Math.cos(eMouth) * eAnchorD, jt.homeY + Math.sin(eMouth) * eAnchorD);
        ai.tx = eGoal.x;
        ai.ty = eGoal.y;
      } else {
        var hc = toLaneCoord(jt.homeX, jt.homeY);
        var mp = lanePoint(hc.s + ownSign * (meleeLike ? 52 : Math.min(140, aiRange * 0.72)), hc.d + (hc.d < 0 ? 18 : -18));
        ai.tx = mp.x; ai.ty = mp.y;
      }
      if (h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
          dist(h, jt) < (meleeLike ? 175 : 460)) {
        if (tryAiCast("q", { angle: Math.atan2(jt.y - h.y, jt.x - h.x),
                            x: jt.x, y: jt.y }) && arch === "samus")
          ai.samusReleaseAt = G.time + (diff.samusCharge || 0.75);
      }
      if (arch === "tank" && hpRatio < 0.75 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
        tryAiCast("w", { angle: h.facing, x: h.x, y: h.y });
      if (jt.isEpic && h.mp >= h.maxMp * 0.35 && dist(h, jt) < (meleeLike ? 190 : 440)) {
        var jtAng = Math.atan2(jt.y - h.y, jt.x - h.x);
        if ((arch === "ranged" || arch === "mage" || arch === "melee" || arch === "peach" || arch === "samus" || arch === "sheik") &&
            h.cds.w <= 0 && h.mp >= skillDef(h, "w").mana) {
          tryAiCast("w", { angle: jtAng, x: jt.x, y: jt.y });
        } else if ((arch === "melee" || arch === "kong" || arch === "fox" || arch === "ranged") &&
            h.cds.e <= 0 && h.mp >= skillDef(h, "e").mana) {
          tryAiCast("e", { angle: jtAng, x: jt.x, y: jt.y });
        }
      }
    } else {
      // 跟著最前線的自家小兵推進；沒有兵線就守在自家塔後
      var front = null, frontS = 0;
      G.minions.forEach(function (m) {
        if (!m.alive || m.team !== h.team) return;
        var ms = toLaneCoord(m.x, m.y).s;
        if (!front || (pushSign > 0 ? ms > frontS : ms < frontS)) { front = m; frontS = ms; }
      });
      var playerNear = foe.alive && !foeStealthed && dist(h, knownFoe) < (ai.state === "chase" ? engageRange + 150 : engageRange);
      var enemyPressure = !!(myTower && G.minions.some(function (m) {
        return m.alive && m.team === enemyTeam && dist(m, myTower) < 430;
      }));
      var preferTowerNow = allyMinionsUnderFoeTower && !stackDanger && !execIntent &&
        (!foe.alive || pHpRatio >= 0.45) && dist(h, foeTower) < structureRange(foeTower) + 120;
      if (playerNear && !preferTowerNow && !foeInFountainBan && (hpRatio > 0.4 || execIntent || ai.state === "chase")) {
        var away = Math.atan2(h.y - knownFoe.y, h.x - knownFoe.x);
        var want = arch === "mage" ? 222 : (arch === "samus" ? 214 : (arch === "ranged" ? 210 : (arch === "fox" ? 205 : (arch === "peach" ? 202 : (arch === "sheik" ? 78 : (arch === "tank" ? 68 : 62))))));
        if (ai.state === "chase") want = Math.min(want, aiRange * 0.82);
        if (foeStealthed) want = Math.max(want, 175);
        var kiteMul = Math.max(0.2, diff.kiteChance || 0.55);
        var strafeAmt = (foeStealthed ? 85 : (meleeLike ? 18 : 55)) * kiteMul;
        ai.tx = knownFoe.x + Math.cos(away) * want + Math.cos(away + Math.PI / 2) * ai.strafeDir * strafeAmt;
        ai.ty = knownFoe.y + Math.sin(away) * want + Math.sin(away + Math.PI / 2) * ai.strafeDir * strafeAmt;
        var ec = toLaneCoord(ai.tx, ai.ty);
        var ep = lanePoint(ec.s, clamp(ec.d, -820, 820));
        ai.tx = ep.x; ai.ty = ep.y;
        if (foeTower) {
          var minionsUnder = G.minions.some(function (m) {
            return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
          });
          if (!execIntent && !minionsUnder && distXY(ai.tx, ai.ty, foeTower.x, foeTower.y) < structureRange(foeTower) + 24) {
            var fb0 = waveFallback();
            ai.tx = fb0.x; ai.ty = fb0.y;
          }
        }
      } else if (front) {
        // 任務四十六防抖：保持安全側向偏移，修正漏寫 ai.ty 的斜向偏移 bug
        var sideOffset = ai.strafeDir * (meleeLike ? 26 : 34);
        var baseDist = meleeLike ? 72 : (arch === "mage" ? 165 : (arch === "samus" ? 155 : (arch === "peach" ? 150 : 120)));
        var fp = lanePoint(frontS + ownSign * baseDist, sideOffset);
        ai.tx = fp.x; ai.ty = fp.y;
        if (hpRatio >= 0.52 && !enemyPressure) {
          fp = lanePoint(frontS + ownSign * 72, sideOffset);
          ai.tx = fp.x; ai.ty = fp.y;
        }
        if (foeTower && dist(front, foeTower) > structureRange(foeTower) + 18) {
          var bc = toLaneCoord(ai.tx, ai.ty);
          var bp = lanePoint(clampSafeS(bc.s,
            toLaneCoord(foeTower.x, foeTower.y).s + ownSign * (structureRange(foeTower) + 60),
            ownSign), bc.d);
          ai.tx = bp.x; ai.ty = bp.y;
        }
        if (foeTower && !structureInvulnerable(foeTower)) {
          var tanking2 = G.minions.some(function (m) {
            return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
          });
          if (tanking2 && !stackDanger) {
            var dp = lanePoint(toLaneCoord(foeTower.x, foeTower.y).s +
              ownSign * (foeTower.r + (meleeLike ? Math.min(48, aiRange * 0.72) : Math.max(120, aiRange - 28))), meleeLike ? 30 : 0);
            ai.tx = dp.x; ai.ty = dp.y;
          }
        }
        // 近戰/坦克補刀：走向射程外最近的殘血敵方小兵
        if (meleeLike) {
          var lastHit = null, lhd = 340;
          G.minions.forEach(function (m) {
            if (!m.alive || m.team === h.team) return;
            var dd = dist(h, m);
            if (m.hp <= basicDamageOf(h) * 1.2 && dd < lhd) { lhd = dd; lastHit = m; }
          });
          if (lastHit && !(foeTower && dist(lastHit, foeTower) < structureRange(foeTower) + 8 &&
              !G.minions.some(function (m) { return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30; }))) {
            var lhc = toLaneCoord(lastHit.x, lastHit.y);
            var lhp = lanePoint(lhc.s + ownSign * 46, lhc.d);
            ai.tx = lhp.x; ai.ty = lhp.y;
          }
        }
      } else if (myTower) {
        var gp = (hpRatio >= 0.52 && !enemyPressure)
          ? lanePoint(LANE.midS + ownSign * 80, 0)
          : lanePoint(toLaneCoord(myTower.x, myTower.y).s +
              ownSign * (myTower.kind === "nexus" ? -140 : 150), 0);
        ai.tx = gp.x; ai.ty = gp.y;
      }
      ai.tx = clamp(ai.tx, 70, WORLD.w - 70);
      ai.ty = clamp(ai.ty, 80, WORLD.h - 80);
    }
    ai.strafeT -= rMin;
    if (ai.strafeT <= 0) { ai.strafeDir *= -1; ai.strafeT = 1.6 + aiRand() * 1.6; }

    // 施放技能（依定位與難度 comboDelay 節奏；草叢/迷霧不可見時不主動施放）
    if ((ai.state === "push" || ai.state === "chase") && foe.alive && !foeStealthed) {
      var dP = dist(h, knownFoe);
      var err = function () { return (aiRand() * 2 - 1) * (diff.aimErr || 0.15); };
      var aimAtPlayer = function () {
        var a = Math.atan2(knownFoe.y - h.y, knownFoe.x - h.x) + err();
        var spread = foeStealthed ? 120 : 70;
        return { angle: a, x: knownFoe.x + (aiRand() * spread - spread / 2),
                 y: knownFoe.y + (aiRand() * spread - spread / 2) };
      };
      var towerDanger = foeTowerDanger;
      if (!noHeroAggro && arch === "melee") {
        var foeControlled = G.time < (foe.slowUntil || 0) || isStunned(foe);
        if (dP < 190 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (foeControlled || foe.hp / foe.maxHp < 0.65 ||
             (dP < 150 && foe.hp / foe.maxHp < 0.85)))
          tryAiCast("r", aimAtPlayer());
        else if (dP < 150 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          tryAiCast("q", aimAtPlayer());
        if (dP < 145 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana &&
            (hpRatio < 0.8 || G.time >= (foe.swordMarkUntil || 0)))
          tryAiCast("w", aimAtPlayer());
        if (dP > 150 && dP < 330 && hpRatio > 0.5 && !towerDanger &&
            G.time >= (h.comboBoostUntil || 0) &&
            h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && aiRand() < 0.8)
          tryAiCast("e", aimAtPlayer());
      } else if (!noHeroAggro && arch === "ranged") {
        if (dP < 270 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (foe.hp / foe.maxHp < 0.7 || hpRatio > 0.45))
          tryAiCast("r", aimAtPlayer());
        else if (dP < 290 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          tryAiCast("q", aimAtPlayer());
        if (dP < 340 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && aiRand() < 0.85)
          tryAiCast("w", aimAtPlayer());
        if (dP < 150 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && aiRand() < 0.8)
          tryAiCast("e", { angle: Math.atan2(h.y - knownFoe.y, h.x - knownFoe.x), x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "mage") {
        // 任務六十八/六十九莉安格 AI：R 遠距轟炸(420) -> W 暈眩法球 -> Q 星芒法陣(280) -> E 護盾反噬
        if (dP <= 415 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (foe.hp / foe.maxHp < 0.65 || isStunned(foe) || (dP <= 340 && hpRatio > 0.50)))
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 335 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && aiRand() < 0.88)
          tryAiCast("w", aimAtPlayer());
        else if (dP <= 275 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && aiRand() < 0.90)
          tryAiCast("q", aimAtPlayer());
        if ((dP < 240 || hpRatio < 0.72) && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "assassin") {
        if (h.yoneE && (hpRatio < 0.35 || !foe.alive || towerDanger))
          tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
        else if (dP <= 400 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (foe.hp / foe.maxHp < 0.62 || dP < 260))
          tryAiCast("r", aimAtPlayer());
        else if (!h.yoneE && dP > 110 && dP <= 310 && hpRatio > 0.48 && !towerDanger &&
                 h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", aimAtPlayer());
        if (dP <= 170 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", aimAtPlayer());
        var yqRange = (h.yoneQStacks || 0) >= 2 ? 260 : 150;
        if (dP <= yqRange && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && aiRand() < 0.9)
          tryAiCast("q", aimAtPlayer());
      } else if (!noHeroAggro && arch === "kong") {
        if (dP >= 350 && dP <= 1550 && hpRatio > 0.55 && !towerDanger &&
            h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana && aiRand() < 0.45)
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 126 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && aiRand() < 0.85)
          tryAiCast("e", aimAtPlayer());
        if (!h.kongChargingQ && !h.kongWindup && !h.kongLaunch &&
            dP < 240 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && aiRand() < 0.8) {
          if (tryAiCast("q", aimAtPlayer())) ai.kongReleaseAt = G.time + 0.4;
        }
        if (dP > 150 && dP < 300 && hpRatio > 0.45 && !towerDanger &&
            !h.kongChargingQ && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && aiRand() < 0.75)
          tryAiCast("w", aimAtPlayer());
      } else if (!noHeroAggro && arch === "peach") {
        if (dP <= 220 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 155 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", aimAtPlayer());
        if ((dP <= 230 || hpRatio < 0.85) && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
        if (dP <= 400 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && aiRand() < 0.88)
          tryAiCast("q", aimAtPlayer());
        else if (h.cds.q <= 0 && h.mp >= Math.max(skillDef(h,'q').mana, 120)) {
          var healTarget = null, healScore = 1e9;
          G.minions.forEach(function (m) {
            if (!m.alive || m.team !== h.team || dist(h, m) > 380) return;
            var mr = m.hp / Math.max(1, m.maxHp);
            if (m.type === "siege" ? mr >= 0.75 : mr >= 0.45) return;
            var score = mr - (m.type === "siege" ? 0.5 : 0);
            if (score < healScore) { healScore = score; healTarget = m; }
          });
          if (healTarget)
            tryAiCast("q", { angle: Math.atan2(healTarget.y - h.y, healTarget.x - h.x),
                                x: healTarget.x, y: healTarget.y });
        }
      } else if (!noHeroAggro && arch === "samus" && !h.samusChargingQ) {
        if (dP <= 165 && (hpRatio < 0.65 || dP <= 110) &&
            h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", { angle: Math.atan2(h.y - knownFoe.y, h.x - knownFoe.x), x: h.x, y: h.y });
        else if (dP <= 390 && dP > 140 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 410 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
                 aiRand() < 0.88) {
          if (tryAiCast("q", aimAtPlayer())) {
            var chargeDur = diff.samusCharge || 0.75;
            if (hpRatio < 0.45) chargeDur *= 0.7;
            ai.samusReleaseAt = G.time + chargeDur;
          }
        }
        if (!h.samusChargingQ && !h.samusBeam && dP <= 380 &&
            h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && aiRand() < 0.85)
          tryAiCast("e", aimAtPlayer());
      } else if (!noHeroAggro && arch === "fox") {
        if (dP <= 170 && hpRatio < 0.55 &&
            h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", { angle: Math.atan2(h.y - knownFoe.y, h.x - knownFoe.x), x: h.x, y: h.y });
        else if (dP >= 110 && dP <= 185 && foe.hp / foe.maxHp < 0.35 &&
                 hpRatio > 0.45 && !towerDanger &&
                 h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", aimAtPlayer());
        else if (dP <= 460 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 270 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          tryAiCast("q", { angle: h.facing, x: h.x, y: h.y });
        if (dP <= 260 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", { angle: h.facing, x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "sheik") {
        var sheikStacks = sheikMarkStacks(h, foe);
        var sheikExec = foe.hp / foe.maxHp < 0.65 || sheikStacks >= 2;
        if (dP <= 290 && sheikExec && h.cds.r <= 0 &&
            h.mp >= skillDef(h,'r').mana &&
            (sheikStacks >= 2 || foe.hp / foe.maxHp < 0.45))
          tryAiCast("r", aimAtPlayer());
        else if (dP > 100 && dP <= 330 && sheikExec && !towerDanger &&
                 h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", aimAtPlayer());
        if (dP <= 355 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", aimAtPlayer());
        if (dP <= 320 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
            aiRand() < 0.9)
          tryAiCast("q", aimAtPlayer());
      } else if (!noHeroAggro && arch === "tank") {
        // 任務六十七/六十八/六十九布里克 AI：無小兵擋線出 Q 飛爪(312) -> E 近身暈眩 -> R 60°磁力漩渦(175) -> W 超頻加速護盾
        if (dP <= 168 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (foe.hp / foe.maxHp < 0.72 || isStunned(foe)))
          tryAiCast("r", aimAtPlayer());
        else if (dP <= 135 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          tryAiCast("e", aimAtPlayer());
        else if (dP >= 90 && dP <= 310 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana) {
          var hAng = Math.atan2(knownFoe.y - h.y, knownFoe.x - h.x);
          var hCos = Math.cos(hAng), hSin = Math.sin(hAng);
          var hookBlocked = G.minions.some(function (m) {
            if (!m.alive || m.team === h.team) return false;
            var mdx = m.x - h.x, mdy = m.y - h.y;
            var mProj = mdx * hCos + mdy * hSin;
            var mPerp = Math.abs(-mdx * hSin + mdy * hCos);
            return mProj > 10 && mProj < dP - 10 && mPerp < 28 + (m.r || 12);
          });
          if (!hookBlocked) tryAiCast("q", aimAtPlayer());
        }
        if ((hpRatio < 0.78 || (dP > 130 && dP < 360)) && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          tryAiCast("w", { angle: h.facing, x: h.x, y: h.y });
      }
      // v1.1-g 守塔清兵：允許使用非大招技能（Q/W/E）清兵，嚴格禁止拿 R 清兵
      var waveNear = G.minions.filter(function (m) {
        return m.alive && m.team === enemyTeam && dist(h, m) < 380;
      });
      if (ai.state === "push" && !towerRetreat && (waveNear.length >= 2 || (waveNear.length >= 1 && enemyMinionsNearMyTower))) {
        var cx = 0, cy = 0;
        waveNear.forEach(function (m) { cx += m.x; cy += m.y; });
        cx /= waveNear.length; cy /= waveNear.length;
        var waveAim = { angle: Math.atan2(cy - h.y, cx - h.x), x: cx, y: cy };
        if ((dP > 240 || enemyMinionsNearMyTower) && h.cds.q <= 0 && h.mp >= skillDef(h, "q").mana &&
            (!meleeLike || arch === "assassin" || waveNear.some(function (m) { return dist(h, m) < (skillDef(h, "q").aimRadius || 190); }))) {
          if (tryAiCast("q", waveAim) && arch === "samus") ai.samusReleaseAt = G.time + 0.6;
        } else if ((arch === "ranged" || arch === "mage" || arch === "melee" || arch === "peach" || arch === "samus" || arch === "sheik") &&
            waveNear.length >= 2 && (dP > 220 || enemyMinionsNearMyTower) &&
            h.cds.w <= 0 && h.mp >= Math.max(skillDef(h, "w").mana, h.maxMp * 0.28) &&
            (!meleeLike || waveNear.some(function (m) { return dist(h, m) < (skillDef(h, "w").aimRadius || 165); }))) {
          tryAiCast("w", waveAim);
        } else if ((arch === "kong" || arch === "fox" || arch === "sheik" || arch === "melee" || arch === "samus") &&
            (waveNear.length >= 3 || (enemyMinionsNearMyTower && waveNear.length >= 2)) &&
            dP > 320 && h.cds.e <= 0 && h.mp >= Math.max(skillDef(h, "e").mana, h.maxMp * 0.35)) {
          tryAiCast("e", waveAim);
        }
      }
      if (arch === "fox" && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
          foeTower && !structureInvulnerable(foeTower) &&
          dist(h, foeTower) - foeTower.r <= heroStats(h).range + 20 &&
          G.minions.some(function (m) {
            return m.alive && m.team === h.team &&
              dist(m, foeTower) <= structureRange(foeTower) + 30;
          }))
        tryAiCast("q", { angle: h.facing, x: h.x, y: h.y });
      // 敵方範圍警示技閃避（依難度 dodgeChance 與 dashDodge 控制）
      var warnThreat = findEnemyWarningThreat(h);
      if (warnThreat && G.time >= (ai.dodgeCheckAt || 0)) {
        ai.dodgeCheckAt = G.time + 0.85;
        if (aiRand() < (diff.dodgeChance || 0)) {
          var awayWarn = Math.atan2(h.y - warnThreat.y, h.x - warnThreat.x);
          var escKey = (arch === "kong" || arch === "samus" || arch === "fox" || arch === "sheik" || arch === "tank") ? "w" : "e";
          if (arch === "assassin" && h.yoneE) {
            tryAiCast("e", { angle: awayWarn, x: h.x, y: h.y });
          } else if (arch !== "mage" && diff.dashDodge && h.cds[escKey] <= 0 && h.mp >= skillDef(h, escKey).mana) {
            tryAiCast(escKey, { angle: awayWarn, x: h.x, y: h.y });
          } else {
            ai.tx = clamp(warnThreat.x + Math.cos(awayWarn) * (warnThreat.r + 65), 120, WORLD.w - 120);
            ai.ty = clamp(warnThreat.y + Math.sin(awayWarn) * (warnThreat.r + 65), 90, WORLD.h - 90);
            ai.moveGoalX = ai.tx; ai.moveGoalY = ai.ty;
          }
        }
      }
    }
  }

  /* 任務二十六碧姬 AI 撿桃 */
  if (arch === "peach" && ai.state === "push" && hpRatio < 0.85 && G.pickups) {
    var bestPeach = null, bestPeachD = 280;
    G.pickups.forEach(function (pk) {
      if (!pk.alive || pk.team !== h.team) return;
      var pd = dist(h, pk);
      if (pd > bestPeachD) return;
      if (distXY(pk.x, pk.y, enemyFountain.x, enemyFountain.y) < FOUNTAIN_BAN_R) return;
      var inTowerDanger = G.structures.some(function (st) {
        return st.alive && st.team !== h.team &&
          distXY(pk.x, pk.y, st.x, st.y) <= structureRange(st) + 10;
      });
      if (inTowerDanger) return;
      bestPeachD = pd; bestPeach = pk;
    });
    if (bestPeach) { ai.tx = bestPeach.x; ai.ty = bestPeach.y; }
  }
  if (G.time < ai.unstuckUntil && !towerRetreat) {
    if (ai.state === "jungle" && ai.jungleTarget && ai.jungleTarget.alive) {
      var ujt = ai.jungleTarget;
      if (ujt.isEpic) {
        var uGoal = steerAroundEpicPit(h, ujt.homeX, ujt.homeY);
        ai.tx = uGoal.x;
        ai.ty = uGoal.y;
      } else {
        ai.tx = clamp(ujt.homeX + ai.strafeDir * 42, 70, WORLD.w - 70);
        ai.ty = clamp(ujt.homeY + ai.unstuckDirY * 32, 80, WORLD.h - 80);
      }
    } else {
      var hc = toLaneCoord(h.x, h.y);
      var up = lanePoint(hc.s + pushSign * 120, ai.unstuckDirY * 115);
      ai.tx = clamp(up.x, 120, WORLD.w - 120);
      ai.ty = clamp(up.y, 140, WORLD.h - 140);
    }
  }
  var clampedToEdge = false;
  var tc0 = toLaneCoord(ai.tx, ai.ty);
  if (!towerRetreat && (ai.state === "push" || ai.state === "chase") && foe.alive && !execIntent &&
      foeTower &&
      (tc0.s - toLaneCoord(foeTower.x, foeTower.y).s) * ownSign < 0 &&
      !G.minions.some(function (m) {
        return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
      })) {
    clampedToEdge = true;
  }
  if (!towerRetreat && threat &&
      threat.inRange && !threat.hasMinionTank && !execIntent) {
    var limitSB = toLaneCoord(threat.tower.x, threat.tower.y).s + ownSign * (threat.range + 24);
    if (clampSafeS(tc0.s, limitSB, ownSign) !== tc0.s) clampedToEdge = true;
  }
  if ((clampedToEdge && (ai.state === "push" || ai.state === "chase")) ||
      (G.time < ai.edgeRetreatUntil && ai.state === "push" && !towerRetreat)) {
    var fb = waveFallback();
    ai.tx = fb.x; ai.ty = fb.y;
  }
  // 最高優先：被敵方建築鎖定或無兵在塔圈內且非強殺 → 立即退至射程外 +72px 安全線
  if (towerRetreat) {
    var limitSA = toLaneCoord(threat.tower.x, threat.tower.y).s + ownSign * (threat.range + 72);
    var rp = lanePoint(clampSafeS(toLaneCoord(ai.tx, ai.ty).s, limitSA, ownSign), 0);
    ai.tx = rp.x; ai.ty = rp.y;
  }
  /* 任務十二泉水絕對禁區夾制（最高優先，覆寫以上所有目標） */
  var efS = h.team === "blue" ? LANE.len : 0;
  var banLimitS = efS + ownSign * FOUNTAIN_BAN_R;
  var tcB = toLaneCoord(ai.tx, ai.ty);
  var bpB = lanePoint(clampSafeS(tcB.s, banLimitS, ownSign), tcB.d);
  ai.tx = bpB.x; ai.ty = bpB.y;
  var banD = distXY(ai.tx, ai.ty, enemyFountain.x, enemyFountain.y);
  if (banD < FOUNTAIN_BAN_R) {
    if (banD > 0.01) {
      ai.tx = enemyFountain.x + (ai.tx - enemyFountain.x) / banD * FOUNTAIN_BAN_R;
      ai.ty = enemyFountain.y + (ai.ty - enemyFountain.y) / banD * FOUNTAIN_BAN_R;
    } else {
      var bpC = lanePoint(banLimitS, 0);
      ai.tx = bpC.x; ai.ty = bpC.y;
    }
  }
  if (distXY(h.x, h.y, enemyFountain.x, enemyFountain.y) < FOUNTAIN_BAN_R) {
    var bpD = lanePoint(efS + ownSign * (FOUNTAIN_BAN_R + 120), 0);
    ai.tx = bpD.x; ai.ty = bpD.y;
  }

  if (!towerRetreat && ai.state !== "retreat" && ai.state !== "heal") {
    var routed = steerAroundEpicPit(h, ai.tx, ai.ty);
    ai.tx = routed.x;
    ai.ty = routed.y;
  }

  // 任務四十六防抖：目標點死區 (28px) + 移動施密特觸發遲滯 (38px 開動 / 18px 停步)
  if (towerRetreat || ai.state === "retreat" || ai.state === "heal" ||
      !isFinite(ai.moveGoalX) || distXY(ai.tx, ai.ty, ai.moveGoalX, ai.moveGoalY) > 28) {
    ai.moveGoalX = ai.tx; ai.moveGoalY = ai.ty;
  }
  var speed = heroStats(h).speed * (G.time < h.slowUntil ? 1 - h.slowFactor : 1);
  var goalD = distXY(h.x, h.y, ai.moveGoalX, ai.moveGoalY);
  if (towerRetreat || ai.state === "retreat") {
    ai.isMovingToGoal = goalD > 16;
  } else {
    if (goalD > 38) ai.isMovingToGoal = true;
    else if (goalD < 18) ai.isMovingToGoal = false;
  }
  if (kongLocked(h) || !ai.isMovingToGoal || G.time < (h.attackLockUntil || 0)) h.moving = false;
  else moveToward(h, ai.moveGoalX, ai.moveGoalY, dt, speed);

  // 普攻（含入門/標準難度偶發停頓不完美拉打）
  if ((ai.state === "push" || ai.state === "chase" || ai.state === "jungle") && h.atkCd <= 0) {
    if (G.time < (ai.aaPauseUntil || 0)) return;
    if ((diff.aaHesitate || 0) > 0 && aiRand() < diff.aaHesitate) {
      ai.aaPauseUntil = G.time + 0.18 + aiRand() * 0.16;
      return;
    }
    var s = heroStats(h);
    var target = null;
    if (ai.state === "jungle" && ai.jungleTarget && ai.jungleTarget.alive &&
        dist(h, ai.jungleTarget) - ai.jungleTarget.r <= s.range) {
      target = ai.jungleTarget;
    } else if (ai.state === "push" || ai.state === "chase") {
      var tankingTower = !!(foeTower && !structureInvulnerable(foeTower) &&
        dist(h, foeTower) - foeTower.r <= s.range &&
        G.minions.some(function (m) {
          return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
        }));
      if (tankingTower && (!foe.alive || (ai.state !== "chase" && foe.hp / foe.maxHp > 0.55))) {
        target = foeTower;
      }
      var bd = 1e9;
      if (!target) G.minions.forEach(function (m) {
        if (!m.alive || m.team === h.team) return;
        var d = dist(h, m) - m.r;
        if (d > s.range) return;
        var score = d - (m.hp <= basicDamageOf(h) ? 500 : 0);
        if (score < bd) { bd = score; target = m; }
      });
      if (!noHeroAggro && !foeStealthed && foe.alive && dist(h, foe) - foe.r <= s.range &&
          (ai.state === "chase" || foe.hp / foe.maxHp < 0.6 || (!target && !tankingTower) || aiRand() < 0.4))
        target = foe;
      if (!target && tankingTower) target = foeTower;
    }
    if (target) basicAttack(h, Math.atan2(target.y - h.y, target.x - h.x));
  }
}

