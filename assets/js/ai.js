"use strict";
/* assets/js/ai.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：getEnemyTowerThreat/aiBuy/aiSpendSkillPoints/updateAI/updateMinion（純宣告） */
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
  if (!m.alive) return;
  if (isStunned(m) || isSleeping(m)) { m.moving = false; return; }
  var pushSign = teamPushSign(m.team);   // 任務十四：沿 s 軸推向敵方
  var target = null;

  if (m.aggroTarget && m.aggroTarget.alive && !isKongFlying(m.aggroTarget) && !sheikIsStealthed(m.aggroTarget) && G.time < m.aggroUntil && dist(m, m.aggroTarget) < 420)   // 任務三十四：小兵不鎖隱匿
    target = m.aggroTarget;
  else {
    m.aggroTarget = null;
    // 先打附近敵方小兵；敵方英雄很近時才打英雄
    target = nearestEnemyUnit(m, 265, false);
    if (!target) {
      var foeHero = G.heroes.filter(function (h) { return h.alive && h.team !== m.team && !isKongFlying(h) && !sheikIsStealthed(h); })[0];
      if (foeHero && dist(m, foeHero) < 190) target = foeHero;
    }
    if (!target) target = frontStructure(enemyOf(m.team));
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
        (G.time < (m.atkSpdDownUntil || 0) ? 1 / 0.75 : 1) *
        ((target.kind === "hero" && hasItem(target, "paladin_shield") &&
          dist(m, target) <= 180) ? 1 / 0.80 : 1);
      var structMul = (G.time > 360) ? 1.8 : 1;   // 6 分鐘後決戰時刻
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
  if (G.time < 18 && !force) return;   // 開局先讓玩家有時間買第一件散件（訓練 +12000 force 立即買）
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
function updateAI(h, dt) {
  if (!h.alive) return;
  if ((h.skillPoints || 0) > 0) aiSpendSkillPoints(h);   // 任務二十：有點先點（未學技能 castSkill 亦會擋）
  var ai = h.ai, player = G.player;
  /* 任務三十四 AI 隱匿應對：玩家希克煙內隱匿時，AI 不取得精確座標，
     只用隱匿前最後已知位置移動/範圍技覆蓋，不貼身普攻精確鎖定。
     knownPlayer 在可見時即玩家本體座標、隱匿時凍結為 lastKnown。 */
  var playerStealthed = !!(player.alive && typeof sheikIsStealthed === "function" &&
    sheikIsStealthed(player));
  if (player.alive && !playerStealthed) {
    ai.lastKnownX = player.x; ai.lastKnownY = player.y; ai.lastKnownAt = G.time;
  }
  var knownPlayer = {
    x: playerStealthed && isFinite(ai.lastKnownX) ? ai.lastKnownX : player.x,
    y: playerStealthed && isFinite(ai.lastKnownY) ? ai.lastKnownY : player.y
  };
  // 任務十 AI 森喜鋼：Q 短蓄力約 0.4s 自動放開（任何路徑開始蓄力皆由此收尾，
  // 避免打野/清波 castSkill('q') 後無人放開而永久鎖移動）
  if (h.archetype === "kong" && h.kongChargingQ) {
    if (!ai.kongReleaseAt) ai.kongReleaseAt = G.time + 0.4;
    if (G.time >= ai.kongReleaseAt) { kongReleaseCharge(h); ai.kongReleaseAt = 0; }
  }
  // 任務二十八 AI 薩姆斯（二十九不變）：Q 蓄能依難度/血量蓄 0.5~1.1s 後朝玩家放開
  // （玩家不在 440 內則朝蓄能起始角，任務三十同步 Q 距離）；蓄能中可移動拉打（移速 0.80x）
  if (h.archetype === "samus" && h.samusChargingQ) {
    if (!ai.samusReleaseAt) ai.samusReleaseAt = G.time + 0.7;
    if (G.time >= ai.samusReleaseAt) {
      var relAng = (player.alive && dist(h, knownPlayer) <= 440)
        ? Math.atan2(knownPlayer.y - h.y, knownPlayer.x - h.x) +
          (Math.random() * 2 - 1) * G.diff.aimErr
        : null;
      samusReleaseCharge(h, relAng);
      ai.samusReleaseAt = 0;
    }
  }
  if (isStunned(h) || isSleeping(h)) return;
  // 任務二十八 AI 薩姆斯 R 雷射（二十九轉速 2.5）：鎖移動，以 2.5 rad/s（updateHeroCommon
  // 轉速上限）平滑轉向追蹤玩家，不放其他技能/普攻
  if (h.samusBeam) {
    h.moving = false;
    if (player.alive)
      h.samusBeam.targetAngle = Math.atan2(knownPlayer.y - h.y, knownPlayer.x - h.x);   // 隱匿時只掃最後位置
    return;
  }
  if (G.training && G.train.aiMode !== "normal") { h.moving = false; return; }  // 木樁/關閉
  if (h.recallActive) { h.moving = false; return; }   // 任務二十四：AI 回城吟唱原地站定，被打斷後下幀走路撤退
  if (h.peachChannelR) { h.moving = false; return; }   // 任務二十六：碧姬 R 吟唱鎖移動
  ai.think -= dt;
  var hpRatio = h.hp / h.maxHp;
  var myNexus = nexusOf("red");
  var myFountain = FOUNTAIN_POS.red, enemyFountain = FOUNTAIN_POS.blue;
  var myTower = frontStructure("red");
  var foeTower = frontStructure("blue");
  var arch = h.archetype;
  var meleeLike = isMeleeLike(h);

  /* 任務六防越塔、任務七侵略度修正：每幀評估（think 間隔外也能即時撤退）。
     canExecute 斬殺例外依難度：easy 玩家<12%且AI>55%、normal <22%且>38%、
     hard <30%且>30%（另保留攻擊距離條件），才允許短暫越塔。 */
  var threat = getEnemyTowerThreat(h);
  // 任務十四：站位/夾制全面改 LANE (s,d) 空間運算，最後 lanePoint 轉回世界座標
  var ownSign = teamOwnSign(h.team);     // 沿 s 軸撤回己方（紅 +1 / 藍 -1）
  var pushSign = teamPushSign(h.team);   // 沿 s 軸推向敵方（紅 -1 / 藍 +1）
  var aiRange = heroStats(h).range;
  var pHpRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  var distToPlayer = player.alive ? dist(h, knownPlayer) : 1e9;   // 任務三十四：隱匿時為最後位置距離
  var execTh = G.diffKey === "easy" ? { p: 0.12, me: 0.55 }
             : G.diffKey === "hard" ? { p: 0.30, me: 0.30 } : { p: 0.22, me: 0.38 };
  /* 任務十二 AI 泉水絕對禁區（最高優先）：玩家在敵泉水禁區（215）內時，
     含 canExecute 任何難度一律放棄追擊/不打玩家，改推線拆主堡（下方目標夾制 tx>=335） */
  var playerInFountainBan = player.alive &&
    distXY(knownPlayer.x, knownPlayer.y, enemyFountain.x, enemyFountain.y) < FOUNTAIN_BAN_R;
  var canExecute = !playerStealthed && !playerInFountainBan && player.alive && pHpRatio < execTh.p &&
    distToPlayer < aiRange + 45 && hpRatio > execTh.me;
  /* 任務九：斬殺意圖（血量條件成立但尚未進斬殺距離）——允許接近塔下殘血玩家，
     否則無兵退回邏輯會讓 AI 永遠走不到 canExecute 距離；進距離後 canExecute 接手 */
  var execIntent = !playerStealthed && !playerInFountainBan && player.alive && pHpRatio < execTh.p && hpRatio > execTh.me;
  // 任務十二：規則 A 對塔與主堡皆適用（被鎖定且非斬殺 → 撤出射程+52 等兵線）
  var towerRetreat = !!(threat && threat.isTargetingMe && !canExecute && !execIntent);
  // 任務七/十二：noHeroAggro 只在被建築鎖定、實際站位已進射程（dist<range+4）且無兵線坦、
  // 或玩家在泉水禁區時封鎖打玩家；退到射程+14 外（threat 消失）立即恢復換血
  var noHeroAggro = playerInFountainBan || towerRetreat || !!(threat &&
    threat.dist < threat.range + 4 && !threat.hasMinionTank && !canExecute);
  /* 任務二十四 AI 三鍵（每幀判定，冷卻/條件把關）：
     瞬移：hp<28% 且玩家 240 內威脅，或站在玩家 R 紅圈（meteor 未爆）內，
       朝自家泉水瞬移 96，落點守敵泉水禁區 FOUNTAIN_BAN_R（試偏角）；
     恢復：hp<68% 且距玩家 >300 或脫戰（4 秒未受英雄傷）且不在泉水圈；
     回城：hp<35%、距自家泉水 >650、不在敵塔威脅（threat 未進射程）、
       距玩家 >520、周圍 260 無敵方小兵（野怪貼身亦不回），原地吟唱。 */
  if (!kongLocked(h) && !h.kongChargingQ && !h.samusChargingQ) {
    var utilDanger = G.aoes.some(function (a) {
      return a.kind === "meteor" && a.team === "blue" && !a.fired &&
             distXY(a.x, a.y, h.x, h.y) < a.r;
    });
    if ((hpRatio < 0.28 && player.alive && distToPlayer <= 240) || utilDanger) {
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
        ((!player.alive || distToPlayer > 300) || G.time - h.lastHeroDamagedAt > 4))
      castRecovery(h);
    if (hpRatio < 0.35 && G.time >= (ai.recallRetryAt || 0) &&
        distXY(h.x, h.y, myFountain.x, myFountain.y) > 650 &&
        !(threat && threat.inRange) && !towerRetreat &&
        (!player.alive || distToPlayer > 520) &&
        !G.minions.some(function (m) {
          return m.alive && m.team !== h.team && dist(m, h) <= 260;
        }) &&
        !(G.monster && G.monster.alive && G.monster.aggro === h && dist(G.monster, h) <= 260)) {
      if (castRecall(h)) { h.moving = false; return; }
    }
  }
  /* 任務九：無兵線退回目標——己方最前線存活小兵附近（後方 45px 清線站位）；
     無小兵退回前線塔後安全區（主堡則退其後方），不再卡在敵塔邊緣。 */
  var waveFallback = function () {
    var front = null, frontS = 0;
    G.minions.forEach(function (m) {
      if (!m.alive || m.team !== "red") return;
      var ms = toLaneCoord(m.x, m.y).s;   // 任務十四：前線小兵比較 s（紅取最小、藍取最大）
      if (!front || (pushSign > 0 ? ms > frontS : ms < frontS)) { front = m; frontS = ms; }
    });
    if (front) return lanePoint(frontS + ownSign * 45, 0);   // 己方最前線小兵後方 45px
    if (myTower) return lanePoint(toLaneCoord(myTower.x, myTower.y).s +
      ownSign * (myTower.kind === "nexus" ? -140 : 150), 0);   // 守塔站位（主堡前方 140 / 塔後 150）
    return lanePoint(LANE.midS + ownSign * 80, 0);   // 無兵安全線：中線己方側 80px
  };

  /* 任務六防卡死偵測、任務七放寬：有明確移動目標（>35px）卻幾乎沒位移
     累加 stuckT，>=0.90s 觸發脫困繞行 0.55s。
     射程內有目標站著打、與玩家換血中、撤退/回補中、被塔鎖定撤退中、
     泉水回補、定身（函式開頭已 return）不算卡死，避免干擾走位。 */
  var movedDist = distXY(h.x, h.y, ai.lastX, ai.lastY);
  var wantMove = distXY(h.x, h.y, ai.tx, ai.ty) > 35;
  var atOwnFountain = distXY(h.x, h.y, myFountain.x, myFountain.y) <= FOUNTAIN_R + 30;
  var hasTargetInRange = !!nearestEnemyUnit(h, aiRange + 30, true);
  var trading = player.alive && distToPlayer <= aiRange + 40;
  if (wantMove && !atOwnFountain && ai.state !== "heal" && ai.state !== "retreat" &&
      !towerRetreat && !trading && !kongLocked(h) &&
      !hasTargetInRange && G.time >= ai.unstuckUntil) {
    if (movedDist < 6 * dt) ai.stuckT += dt; else ai.stuckT = 0;
    if (ai.stuckT >= 0.90) {
      ai.stuckT = 0;
      ai.unstuckUntil = G.time + 0.55;
      ai.unstuckDirY = toLaneCoord(h.x, h.y).d < 0 ? -1 : 1;   // 任務十四：依所在法線側繞行
    }
  } else if (!wantMove || hasTargetInRange) ai.stuckT = 0;
  /* 任務九塔邊緣防卡死：推塔/移動中在敵建築射程邊緣（range-12 ~ range+48；
     任務二十一塔 298–358 / 主堡 283–343）停滯 >0.65s、且非站樁普攻
     （射程內無目標）、非換血、未被塔鎖定 → 強制退回己方兵線 1.2s */
  var edgeDist = foeTower ? dist(h, foeTower) : 1e9;   // 任務十二：主堡邊緣同塔防卡死
  var edgeRange = foeTower ? structureRange(foeTower) : TOWER_RANGE;
  if (ai.state === "push" && !towerRetreat && !canExecute && !kongLocked(h) &&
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
    ai.think = G.diff.react;
    aiBuy(h);
    // 塔傷疊層危險：被敵塔連打疊到 3 層以上就撤出塔範圍
    var stackDanger = foeTower &&
      foeTower.currentTarget === h && foeTower.stackTarget === h && foeTower.stackCount >= 3;
    var retreatAt = arch === "tank" ? 0.3 : ((arch === "mage" || arch === "samus") ? 0.42 : 0.37);
    // 狀態機
    if (ai.state === "retreat" || ai.state === "heal") {
      if (hpRatio > 0.88) ai.state = "push";
    } else if ((hpRatio < retreatAt && !execIntent) || (stackDanger && hpRatio < 0.78)) {   // 任務七/九：斬殺機會不進撤退
      ai.state = "retreat";
      var dashKey = (arch === "assassin" || arch === "kong" || arch === "samus" || arch === "fox" || arch === "sheik") ? "w" : "e";   // 刺客/森喜鋼/薩姆斯/火狐/希克位移鍵是 W
      if (h.cds[dashKey] <= 0 && h.mp >= skillDef(h, dashKey).mana && player.alive && dist(h, knownPlayer) < 340)
        castSkill(h, dashKey, { angle: Math.atan2(myFountain.y - h.y, myFountain.x - h.x), x: myFountain.x, y: myFountain.y });
      // 任務九：遊俠 W 改破甲箭（進攻標記），撤退不亂丟；劍士 W 護盾/坦克 W 回復/法師 W 新星維持
      // 任務二十六：碧姬撤退開 E 群盾（W 是朝前衝撞，不朝玩家丟）；
      // 任務三十二：火狐撤退 W 幻影脫離（上方 dashKey）＋E 反射罩加速
      if ((arch === "peach" || arch === "fox" || arch === "sheik") && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)   // 希克撤退開煙霧
        castSkill(h, "e", { angle: h.facing, x: h.x, y: h.y });
      if (arch !== "assassin" && arch !== "ranged" && arch !== "kong" && arch !== "peach" && arch !== "samus" && arch !== "fox" && arch !== "sheik" && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana &&
          ((player.alive && dist(h, knownPlayer) < 230) || nearestEnemyUnit(h, 200, false) || arch === "tank"))
        castSkill(h, "w", { angle: Math.atan2(knownPlayer.y - h.y, knownPlayer.x - h.x), x: knownPlayer.x, y: knownPlayer.y });
    } else if (ai.state === "jungle") {
      var mon0 = G.monster;
      if (!mon0 || !mon0.alive || hpRatio < 0.45 ||
          (player.alive && dist(knownPlayer, mon0) < 320 && hpRatio < 0.72) ||
          G.minions.some(function (m) { return m.alive && m.team === "blue" && myTower && dist(m, myTower) < 340; }))
        ai.state = "push";
    } else {
      ai.state = "push";
      // 藍 buff 爭奪：血量足夠、兵線不虧、玩家不在附近時去打野怪
      var mon = G.monster;
      var waveSafe = !G.minions.some(function (m) {
        return m.alive && m.team === "blue" && myTower && dist(m, myTower) < 360;
      });
      var playerAway = !player.alive || dist(knownPlayer, mon) > 420 ||
        (player.hp / player.maxHp < hpRatio - 0.25);
      if (mon && mon.alive && hpRatio > 0.62 && h.level >= 3 && waveSafe && playerAway &&
          dist(h, mon) < 980 && G.time > 55 && Math.random() < 0.6)
        ai.state = "jungle";
    }

    // 目標位置
    if (ai.state === "retreat" || ai.state === "heal") {
      // 回補目標為自家泉水中心（紅 2800,200），進回復圈（105）切 heal
      ai.tx = myFountain.x; ai.ty = myFountain.y;
      if (distXY(h.x, h.y, myFountain.x, myFountain.y) <= FOUNTAIN_R) ai.state = "heal";
    } else if (ai.state === "jungle" && G.monster && G.monster.alive) {
      var mc = toLaneCoord(G.monster.x, G.monster.y);   // 任務十四：野怪己方側站位改 (s,d) 偏移
      var mp = lanePoint(mc.s + ownSign * (meleeLike ? 66 : 165), mc.d + 26);
      ai.tx = mp.x; ai.ty = mp.y;
      // 打野時用 Q 加速（法師/射手遠程丟，近戰貼身丟）
      if (h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
          dist(h, G.monster) < (meleeLike ? 175 : 460)) {
        if (castSkill(h, "q", { angle: Math.atan2(G.monster.y - h.y, G.monster.x - h.x),
                            x: G.monster.x, y: G.monster.y }) && arch === "samus")
          ai.samusReleaseAt = G.time + 0.7;   // 任務二十八：打野蓄能 0.7s 放開（朝起始角）
      }
      if (arch === "tank" && hpRatio < 0.75 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
        castSkill(h, "w", { angle: h.facing, x: h.x, y: h.y });
    } else {
      // 跟著最前線的自家小兵推進；沒有兵線就守在自家塔後
      var front = null, frontS = 0;
      G.minions.forEach(function (m) {
        if (!m.alive || m.team !== "red") return;
        var ms = toLaneCoord(m.x, m.y).s;   // 任務十四：前線小兵比較 s（紅取最小）
        if (!front || (pushSign > 0 ? ms > frontS : ms < frontS)) { front = m; frontS = ms; }
      });
      var engageRange = (arch === "mage" || arch === "samus") ? 540 : (meleeLike ? 540 : (arch === "peach" ? 500 : 450));
      var playerNear = player.alive && dist(h, knownPlayer) < engageRange;
      // 敵方兵線壓到自家前線建築附近 = 需守塔；否則血量足時應前壓對線而非龜塔
      var enemyPressure = !!(myTower && G.minions.some(function (m) {
        return m.alive && m.team === "blue" && dist(m, myTower) < 430;
      }));
      if (playerNear && !playerInFountainBan && (hpRatio > 0.4 || execIntent)) {   // 玩家在泉水禁區不追擊，落入下方推線/拆建築
        // 交戰距離依定位：法師最遠、射手次之、近戰/坦克貼身
        var away = Math.atan2(h.y - knownPlayer.y, h.x - knownPlayer.x);
        var want = arch === "mage" ? 248 : (arch === "samus" ? 235 : (arch === "ranged" ? 188 : (arch === "fox" ? 185 : (arch === "peach" ? 212 : (arch === "sheik" ? 78 : (arch === "tank" ? 68 : 62))))));   // 希克 range 115 貼身穿插普攻
        if (playerStealthed) want = Math.max(want, 175);   // 任務三十四：只靠近最後位置外圍，不貼身追蹤
        var strafeAmt = playerStealthed ? 85 : (meleeLike ? 18 : 55);
        ai.tx = knownPlayer.x + Math.cos(away) * want + Math.cos(away + Math.PI / 2) * ai.strafeDir * strafeAmt;
        ai.ty = knownPlayer.y + Math.sin(away) * want + Math.sin(away + Math.PI / 2) * ai.strafeDir * strafeAmt;
        // 任務十四：交戰/風箏退後為 2D 向量（已確認非純 X），法線偏移夾制改 d ±250
        var ec = toLaneCoord(ai.tx, ai.ty);
        var ep = lanePoint(ec.s, clamp(ec.d, -250, 250));
        ai.tx = ep.x; ai.ty = ep.y;
        // 任務九：有兵線（射程+30 內）解除夾制正常進塔；無兵線不卡塔邊——
        // 目標直接改回己方最前線小兵附近清線（無小兵退前線塔後），除非 canExecute
        if (foeTower) {
          var minionsUnder = G.minions.some(function (m) {
            return m.alive && m.team === "red" && dist(m, foeTower) <= structureRange(foeTower) + 30;
          });
          if (!execIntent && !minionsUnder && distXY(ai.tx, ai.ty, foeTower.x, foeTower.y) < structureRange(foeTower) + 24) {
            var fb0 = waveFallback();
            ai.tx = fb0.x; ai.ty = fb0.y;
          }
        }
      } else if (front) {
        // 任務十四：跟兵站位改 (s,d)——前線小兵後方依定位距離、法線正弦微擺
        var swayD = Math.sin(G.time * 0.7) * 40;
        var fp = lanePoint(frontS + ownSign * (meleeLike ? 62 : (arch === "mage" ? 195 : (arch === "samus" ? 185 : (arch === "peach" ? 175 : 152)))), swayD);
        ai.tx = fp.x; ai.ty = fp.y;
        // 任務七解除龜塔：hp>=52% 且無壓塔兵線時站己方最前線小兵後方 45px，
        // 不再無條件孤身前壓中線（下方拆塔/補刀邏輯仍可覆寫）
        if (hpRatio >= 0.52 && !enemyPressure) {
          fp = lanePoint(frontS + ownSign * 45, swayD);
          ai.tx = fp.x;
        }
        if (foeTower && dist(front, foeTower) > structureRange(foeTower) + 18) {
          // 前線小兵尚未進塔：目標 s 夾制在敵建築射程+60 安全線外（保留 d）
          var bc = toLaneCoord(ai.tx, ai.ty);
          var bp = lanePoint(clampSafeS(bc.s,
            toLaneCoord(foeTower.x, foeTower.y).s + ownSign * (structureRange(foeTower) + 60),
            ownSign), bc.d);
          ai.tx = bp.x; ai.ty = bp.y;
        }
        if (foeTower && !structureInvulnerable(foeTower)) {
          var tanking2 = G.minions.some(function (m) {
            return m.alive && m.team === "red" && dist(m, foeTower) <= structureRange(foeTower) + 30;   // 塔 340 / 主堡 325
          });
          if (tanking2 && !stackDanger) {   // 有兵線正常進塔拆（近戰貼塔/遠程射程內）；主堡同理須有兵線坦
            var dp = lanePoint(toLaneCoord(foeTower.x, foeTower.y).s +
              ownSign * (foeTower.r + (meleeLike ? 52 : 168)), meleeLike ? 30 : 0);
            ai.tx = dp.x; ai.ty = dp.y;
          }
        }
        // 近戰/坦克補刀：走向射程外最近的殘血敵方小兵
        if (meleeLike) {
          var lastHit = null, lhd = 340;
          G.minions.forEach(function (m) {
            if (!m.alive || m.team === "red") return;
            var dd = dist(h, m);
            if (m.hp <= basicDamageOf(h) * 1.2 && dd < lhd) { lhd = dd; lastHit = m; }
          });
          if (lastHit && !(foeTower && dist(lastHit, foeTower) < structureRange(foeTower) + 8 &&
              !G.minions.some(function (m) { return m.alive && m.team === "red" && dist(m, foeTower) <= structureRange(foeTower) + 30; }))) {
            var lhc = toLaneCoord(lastHit.x, lastHit.y);   // 任務十四：補刀站位改 (s,d)（目標己方側 46px）
            var lhp = lanePoint(lhc.s + ownSign * 46, lhc.d);
            ai.tx = lhp.x; ai.ty = lhp.y;
          }
        }
      } else if (myTower) {
        // 無前線小兵：任務七 hp>=52% 且無壓塔威脅時推到中線安全側 80px 對線，
        // 不無限龜塔；守塔站位距塔中心 150，不在塔體碰撞圓內（任務十四改 (s,d)，d=0）
        var gp = (hpRatio >= 0.52 && !enemyPressure)
          ? lanePoint(LANE.midS + ownSign * 80, 0)
          : lanePoint(toLaneCoord(myTower.x, myTower.y).s +
              ownSign * (myTower.kind === "nexus" ? -140 : 150), 0);
        ai.tx = gp.x; ai.ty = gp.y;
      }
      ai.tx = clamp(ai.tx, 120, WORLD.w - 120);
      ai.ty = clamp(ai.ty, 90, WORLD.h - 90);
    }
    ai.strafeT -= G.diff.react;
    if (ai.strafeT <= 0) { ai.strafeDir *= -1; ai.strafeT = 1.4 + Math.random() * 1.6; }

    // 施放技能（依定位）
    if (ai.state === "push" && player.alive) {
      var dP = dist(h, knownPlayer);   // 任務三十四：隱匿時技能只朝最後位置範圍覆蓋
      var err = function () { return (Math.random() * 2 - 1) * G.diff.aimErr; };
      var aimAtPlayer = function () {
        var a = Math.atan2(knownPlayer.y - h.y, knownPlayer.x - h.x) + err();
        var spread = playerStealthed ? 120 : 70;   // 隱匿時落點誤差放大，不精確鎖定
        return { angle: a, x: knownPlayer.x + (Math.random() * spread - spread / 2),
                 y: knownPlayer.y + (Math.random() * spread - spread / 2) };
      };
      var towerDanger = foeTower &&
        dist(knownPlayer, foeTower) < structureRange(foeTower) + 33 &&
        !G.minions.some(function (m) { return m.alive && m.team === "red" && dist(m, foeTower) <= structureRange(foeTower) + 30; });
      if (!noHeroAggro && arch === "melee") {
        // 任務九連段：E 突進附標記+強化 → Q 定身消耗 → W 震地續標記/護盾 → R 對控制中目標收尾
        var playerControlled = G.time < (player.slowUntil || 0) || isStunned(player);
        if (dP < 190 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (playerControlled || player.hp / player.maxHp < 0.65 ||
             (dP < 150 && player.hp / player.maxHp < 0.85)))
          castSkill(h, "r", aimAtPlayer());
        else if (dP < 150 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          castSkill(h, "q", aimAtPlayer());
        if (dP < 145 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana &&
            (hpRatio < 0.8 || G.time >= (player.swordMarkUntil || 0)))
          castSkill(h, "w", aimAtPlayer());
        if (dP > 150 && dP < 330 && hpRatio > 0.5 && !towerDanger &&
            G.time >= (h.comboBoostUntil || 0) &&
            h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && Math.random() < 0.8)
          castSkill(h, "e", aimAtPlayer());
      } else if (!noHeroAggro && arch === "ranged") {
        // 任務九普攻核心：交戰距離內開 R/Q 強化普攻、W 破甲標記、被貼身 E 翻滾拉開
        if (dP < 270 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (player.hp / player.maxHp < 0.7 || hpRatio > 0.45))
          castSkill(h, "r", aimAtPlayer());
        else if (dP < 290 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          castSkill(h, "q", aimAtPlayer());
        if (dP < 340 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && Math.random() < 0.85)
          castSkill(h, "w", aimAtPlayer());
        if (dP < 150 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && Math.random() < 0.8)
          castSkill(h, "e", { angle: Math.atan2(h.y - knownPlayer.y, h.x - knownPlayer.x), x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "mage") {
        // 法師：保持距離丟技能，被貼身閃現拉開
        if (dP < ARCHETYPES.mage.range && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          castSkill(h, "e", { angle: Math.atan2(h.y - knownPlayer.y, h.x - knownPlayer.x), x: h.x, y: h.y });
        else if (dP < 420 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (player.hp / player.maxHp < 0.6 || (dP < 270 && hpRatio > 0.55)))
          castSkill(h, "r", aimAtPlayer());
        else if (dP < 415 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && Math.random() < 0.88)
          castSkill(h, "q", aimAtPlayer());
        if (dP < 330 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && Math.random() < 0.85)
          castSkill(h, "w", aimAtPlayer());
      } else if (!noHeroAggro && arch === "assassin") {
        // 刺客：R 瞬移斬殺、E 扇形爆發、W 突進貼臉、Q 飛刃消耗
        if (dP < 215 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (player.hp / player.maxHp < 0.38 || (dP < 150 && player.hp / player.maxHp < 0.55)))
          castSkill(h, "r", aimAtPlayer());
        else if (dP < 132 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          castSkill(h, "e", aimAtPlayer());
        if (dP > 190 && dP < 390 && hpRatio > 0.45 && !towerDanger &&   // 任務三十五 W 210 切入
            h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && Math.random() < 0.8)
          castSkill(h, "w", aimAtPlayer());
        else if (dP < 355 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && Math.random() < 0.85)
          castSkill(h, "q", aimAtPlayer());
      } else if (!noHeroAggro && arch === "kong") {
        // 森喜鋼（任務十）：R 血量充足且距離 350~1200 偶爾空降支援、E 槌擊暈眩、
        // Q 短蓄力 0.4s 放開強化普攻（updateAI 開頭收尾）、W 翻滾貼身
        if (dP >= 350 && dP <= 1200 && hpRatio > 0.55 && !towerDanger &&
            h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana && Math.random() < 0.45)
          castSkill(h, "r", aimAtPlayer());
        // 任務二十四：E 矩形長 136，目標 dist<=126 才朝目標方向（aimAtPlayer 的 atan2）施放，150 不空放
        else if (dP <= 126 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && Math.random() < 0.85)
          castSkill(h, "e", aimAtPlayer());
        if (!h.kongChargingQ && !h.kongWindup && !h.kongLaunch &&
            dP < 240 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && Math.random() < 0.8) {
          if (castSkill(h, "q", aimAtPlayer())) ai.kongReleaseAt = G.time + 0.4;
        }
        if (dP > 150 && dP < 300 && hpRatio > 0.45 && !towerDanger &&
            !h.kongChargingQ && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana && Math.random() < 0.75)
          castSkill(h, "w", aimAtPlayer());
      } else if (!noHeroAggro && arch === "peach") {
        // 碧姬公主（任務二十六）：R 敵 220 內吟唱睡眠、W 敵 155 內撞擊、
        // E 交戰 230 內或血量 <85% 開盾、Q 敵 400 內朝放；
        // 無敵可打時魔力充裕（>=120）Q 治療殘血友攻城/小兵
        if (dP <= 220 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          castSkill(h, "r", aimAtPlayer());
        else if (dP <= 155 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", aimAtPlayer());
        if ((dP <= 230 || hpRatio < 0.85) && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          castSkill(h, "e", { angle: h.facing, x: h.x, y: h.y });
        if (dP <= 400 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana && Math.random() < 0.88)
          castSkill(h, "q", aimAtPlayer());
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
            castSkill(h, "q", { angle: Math.atan2(healTarget.y - h.y, healTarget.x - h.x),
                                x: healTarget.x, y: healTarget.y });
        }
      } else if (!noHeroAggro && arch === "samus" && !h.samusChargingQ) {
        // 薩姆斯（任務二十八；二十九 R 縮短）：W 敵 <=165 且低血/貼身朝遠離方向翻滾留彈；
        // R 敵 <=390 且 >140 安全距離施放（轉向追蹤在 updateAI 開頭）；
        // Q 敵 <=410 蓄能 0.5~1.1s（依難度，低血縮短）後朝玩家放開；
        // E 敵 <=380 追蹤導彈（任務三十同步 Q/E 距離縮短）
        if (dP <= 165 && (hpRatio < 0.65 || dP <= 110) &&
            h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", { angle: Math.atan2(h.y - knownPlayer.y, h.x - knownPlayer.x), x: h.x, y: h.y });
        else if (dP <= 390 && dP > 140 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          castSkill(h, "r", aimAtPlayer());
        else if (dP <= 410 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
                 Math.random() < 0.88) {
          if (castSkill(h, "q", aimAtPlayer())) {
            var chargeDur = G.diffKey === "easy" ? 0.5
              : (G.diffKey === "hard" ? 1.1 : 0.8);
            if (hpRatio < 0.45) chargeDur *= 0.7;
            ai.samusReleaseAt = G.time + chargeDur;
          }
        }
        if (!h.samusChargingQ && !h.samusBeam && dP <= 380 &&
            h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && Math.random() < 0.85)
          castSkill(h, "e", aimAtPlayer());
      } else if (!noHeroAggro && arch === "fox") {
        // 火狐（任務三十二；三十五 R 五段三輪）：W 敵 <=170 低血幻影脫離、
        // 殘血追擊 110-185 切入；R 前方 460 敵英雄五段三輪推進轟炸；
        // Q 交戰距離三連；E 交戰 <=260 貼身開反射罩
        if (dP <= 170 && hpRatio < 0.55 &&
            h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", { angle: Math.atan2(h.y - knownPlayer.y, h.x - knownPlayer.x), x: h.x, y: h.y });
        else if (dP >= 110 && dP <= 185 && player.hp / player.maxHp < 0.35 &&
                 hpRatio > 0.45 && !towerDanger &&
                 h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", aimAtPlayer());
        else if (dP <= 460 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana)
          castSkill(h, "r", aimAtPlayer());
        else if (dP <= 270 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          castSkill(h, "q", { angle: h.facing, x: h.x, y: h.y });
        if (dP <= 260 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          castSkill(h, "e", { angle: h.facing, x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "sheik") {
        // 希克（任務三十四；三十五 Q 穿透/W 255）：Q <=320 優先對英雄
        // 穿兵射疊印記；敵血 <65% 或印記 >=2 時 W 255 突進/普攻/R 290
        // 引爆收割；血 <45% 或冷卻中 E 煙霧隱匿
        var sheikStacks = sheikMarkStacks(h, player);
        var sheikExec = player.hp / player.maxHp < 0.65 || sheikStacks >= 2;
        if (hpRatio < 0.45 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana)
          castSkill(h, "e", { angle: h.facing, x: h.x, y: h.y });
        else if (dP <= 290 && sheikExec && h.cds.r <= 0 &&
                 h.mp >= skillDef(h,'r').mana &&
                 (sheikStacks >= 2 || player.hp / player.maxHp < 0.45))
          castSkill(h, "r", aimAtPlayer());
        else if (dP > 100 && dP <= 330 && sheikExec && !towerDanger &&
                 h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", aimAtPlayer());
        if (dP <= 320 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
            Math.random() < 0.9)   // 任務三十五 Q 穿小兵/野怪，AI 仍優先瞄準英雄（<=320）
          castSkill(h, "q", aimAtPlayer());
        if (dP <= 210 && h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana &&
            (hpRatio < 0.6 || (h.cds.q > 1 && h.cds.w > 1 && sheikStacks === 0)))
          castSkill(h, "e", { angle: h.facing, x: h.x, y: h.y });
      } else if (!noHeroAggro && arch === "tank") {
        // 坦克輔助：主動貼身開戰，殘血開盾回復
        if (dP < 200 && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana &&
            (hpRatio < 0.72 || player.hp / player.maxHp < 0.55))
          castSkill(h, "r", aimAtPlayer());
        else if (dP < 140 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana)
          castSkill(h, "q", aimAtPlayer());
        if (hpRatio < 0.78 && dP < 340 && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana)
          castSkill(h, "w", aimAtPlayer());
        if (dP > 160 && dP < 310 && hpRatio > 0.45 && !towerDanger &&
            h.cds.e <= 0 && h.mp >= skillDef(h,'e').mana && Math.random() < 0.85)
          castSkill(h, "e", aimAtPlayer());
      }
      // 守塔清兵：敵方兵線壓塔時用技能清波
      var waveNear = G.minions.filter(function (m) {
        return m.alive && m.team === "blue" && dist(h, m) < 330;
      });
      if (waveNear.length >= 3 && dP > 360 && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
          (!meleeLike || arch === "assassin" || waveNear.some(function (m) { return dist(h, m) < (skillDef(h, 'q').aimRadius || 185); }))) {
        var cx = 0, cy = 0;
        waveNear.forEach(function (m) { cx += m.x; cy += m.y; });
        cx /= waveNear.length; cy /= waveNear.length;
        if (castSkill(h, "q", { angle: Math.atan2(cy - h.y, cx - h.x), x: cx, y: cy }) &&
            arch === "samus")
          ai.samusReleaseAt = G.time + 0.6;   // 任務二十八：清波蓄能 0.6s 放開
      }
      // 任務三十二火狐清兵/點塔（三十五 R 五段三輪）：整波兵（420 內 >=4）R 朝兵群中心轟炸；
      // 有兵線坦塔且在普攻射程內時 Q 三連點塔（清兵 Q 走上方 waveNear 分支）
      if (arch === "fox" && h.cds.r <= 0 && h.mp >= skillDef(h,'r').mana && dP > 300) {
        var foxWave = G.minions.filter(function (m) {
          return m.alive && m.team === "blue" && dist(h, m) <= 420;
        });
        if (foxWave.length >= 4) {
          var foxCx = 0, foxCy = 0;
          foxWave.forEach(function (m) { foxCx += m.x; foxCy += m.y; });
          foxCx /= foxWave.length; foxCy /= foxWave.length;
          castSkill(h, "r", { angle: Math.atan2(foxCy - h.y, foxCx - h.x), x: foxCx, y: foxCy });
        }
      }
      if (arch === "fox" && h.cds.q <= 0 && h.mp >= skillDef(h,'q').mana &&
          foeTower && !structureInvulnerable(foeTower) &&
          dist(h, foeTower) - foeTower.r <= heroStats(h).range + 20 &&
          G.minions.some(function (m) {
            return m.alive && m.team === "red" &&
              dist(m, foeTower) <= structureRange(foeTower) + 30;
          }))
        castSkill(h, "q", { angle: h.facing, x: h.x, y: h.y });
      if (waveNear.length >= 4 && arch === "mage" && h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana) {
        var cx2 = 0, cy2 = 0;
        waveNear.forEach(function (m) { cx2 += m.x; cy2 += m.y; });
        castSkill(h, "w", { angle: h.facing, x: cx2 / waveNear.length, y: cy2 / waveNear.length });
      } else if (waveNear.length >= 4 && arch === "melee" &&
          h.cds.w <= 0 && h.mp >= skillDef(h,'w').mana &&
          waveNear.some(function (m) { return dist(h, m) < (skillDef(h, 'w').aimRadius || 145); }))
        castSkill(h, "w", { angle: h.facing, x: h.x, y: h.y });   // 任務九：遊俠 W 改破甲箭，不再清波（Q 連弩 buff 清波走上方 q 分支）
      // 玩家大招紅圈下有機會閃開
      var danger = G.aoes.some(function (a) {
        return a.kind === "meteor" && a.team === "blue" && !a.fired &&
               distXY(a.x, a.y, h.x, h.y) < a.r;
      });
      var escKey = (arch === "assassin" || arch === "kong" || arch === "samus" || arch === "fox" || arch === "sheik") ? "w" : "e";   // 森喜鋼/薩姆斯/火狐/希克閃紅圈用 W 位移
      if (danger && h.cds[escKey] <= 0 && h.mp >= skillDef(h, escKey).mana && Math.random() < 0.75) {
        // 任務十四：逃逸方向改 lane 座標系向量（沿 s 往己方 160 + 法線偏移 d），0° 與原 atan2 一致
        var hc0 = toLaneCoord(h.x, h.y);
        var esc = Math.atan2(LANE.uy * ownSign * 160 + LANE.ny * hc0.d,
                             LANE.ux * ownSign * 160 + LANE.nx * hc0.d);
        castSkill(h, escKey, { angle: esc, x: h.x, y: h.y });
      }
    }
  }

  /* 任務二十六碧姬 AI 撿桃：己方大桃子 280 內、血量 <85%、桃子不在敵塔
     威脅區與敵方泉水禁區時優先走過去拾取（後續塔/泉水夾制仍把關） */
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
  // 任務六脫困繞行＋任務十四改 (s,d)：沿 s 前進 120、法線側移 dirD*115 避開塔碰撞圓，
  // 目標夾在地圖內（被塔鎖定撤退優先）
  if (G.time < ai.unstuckUntil && !towerRetreat) {
    var hc = toLaneCoord(h.x, h.y);
    var up = lanePoint(hc.s + pushSign * 120, ai.unstuckDirY * 115);
    ai.tx = clamp(up.x, 120, WORLD.w - 120);
    ai.ty = clamp(up.y, 140, WORLD.h - 140);
  }
  /* 任務九：規則 C/B 夾制不再把目標停在塔邊緣安全線（卡邊緣主因），
     改為偵測「目標被夾制」後直接退回己方兵線清線；有兵線（射程+30）時兩規則皆不觸發，
     正常進塔拆塔/主堡；canExecute 斬殺例外不變。 */
  var clampedToEdge = false;
  var tc0 = toLaneCoord(ai.tx, ai.ty);   // 任務十四：規則 A/B/C 全在 s 空間判斷
  // 規則C：追擊目標 s 越過最前線存活敵方建築且無小兵坦（塔 340 / 主堡 325）
  if (!towerRetreat && ai.state === "push" && player.alive && !execIntent &&
      foeTower &&
      (tc0.s - toLaneCoord(foeTower.x, foeTower.y).s) * ownSign < 0 &&
      !G.minions.some(function (m) {
        return m.alive && m.team === h.team && dist(m, foeTower) <= structureRange(foeTower) + 30;
      })) {
    clampedToEdge = true;
  }
  // 規則B：threat 建築 && inRange(+14) && 無兵線坦 && 非斬殺，目標 s 越過安全線（range+24）
  if (!towerRetreat && threat &&
      threat.inRange && !threat.hasMinionTank && !execIntent) {
    var limitSB = toLaneCoord(threat.tower.x, threat.tower.y).s + ownSign * (threat.range + 24);
    if (clampSafeS(tc0.s, limitSB, ownSign) !== tc0.s) clampedToEdge = true;
  }
  if ((clampedToEdge && ai.state === "push") ||
      (G.time < ai.edgeRetreatUntil && ai.state === "push" && !towerRetreat)) {
    var fb = waveFallback();
    ai.tx = fb.x; ai.ty = fb.y;
  }
  // 任務六規則A、任務七縮短、任務十二主堡適用：被敵方建築鎖定且非斬殺
  // → 撤退至射程+52（塔 314 / 主堡 302）等兵線，脫離仇恨後立刻能反身續打
  if (towerRetreat) {
    // 任務十四：撤退目標 s 夾制至建築 s + ownSign*(range+52)、d=0 沿主軸撤出
    var limitSA = toLaneCoord(threat.tower.x, threat.tower.y).s + ownSign * (threat.range + 52);
    var rp = lanePoint(clampSafeS(toLaneCoord(ai.tx, ai.ty).s, limitSA, ownSign), 0);
    ai.tx = rp.x; ai.ty = rp.y;
  }
  /* 任務十二泉水絕對禁區夾制（最高優先，覆寫以上所有目標）＋任務十四改 s 空間：
     敵泉水 efS（藍方 AI 為 len、紅方 AI 為 0），目標 s 以 clampSafeS 夾在
     banLimitS = efS + ownSign*FOUNTAIN_BAN_R 外（0° 紅方即 tx>=335），保留 d；
     再以歐氏距離檢查圓內推出（s 夾制後理論上已在圓外，此為斜向保險）；
     意外身處禁區內強制沿主軸撤至禁區外 120px（越過主堡碰撞圓）。 */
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

  // 移動（任務十二：猩猩 Q 蓄力可慢移 30%；E 前搖/R 發射器仍鎖移動）
  var speed = heroStats(h).speed * (G.time < h.slowUntil ? 1 - h.slowFactor : 1);
  if (kongLocked(h)) h.moving = false;
  else if (distXY(h.x, h.y, ai.tx, ai.ty) > 26) moveToward(h, ai.tx, ai.ty, dt, speed);
  else h.moving = false;

  // 普攻
  if ((ai.state === "push" || ai.state === "jungle") && h.atkCd <= 0) {
    var s = heroStats(h);
    var target = null;
    if (ai.state === "jungle" && G.monster && G.monster.alive &&
        dist(h, G.monster) - G.monster.r <= s.range + 24) {
      target = G.monster;
    } else if (ai.state === "push") {
      var bd = 1e9;
      G.minions.forEach(function (m) {
        if (!m.alive || m.team === h.team) return;
        var d = dist(h, m) - m.r;
        if (d > s.range + 20) return;
        var score = d - (m.hp <= basicDamageOf(h) ? 500 : 0);
        if (score < bd) { bd = score; target = m; }
      });
      if (!noHeroAggro && !playerStealthed && player.alive && dist(h, player) - player.r <= s.range + 20 &&   // 任務三十四：AI 不普攻鎖定隱匿
          (player.hp / player.maxHp < 0.6 || !target || Math.random() < 0.4))
        target = player;
      if (!target && foeTower && !structureInvulnerable(foeTower) &&
          dist(h, foeTower) - foeTower.r <= s.range + 20) {
        var tanking = G.minions.some(function (m) {
          return m.alive && m.team === "red" && dist(m, foeTower) <= structureRange(foeTower) + 30;   // 塔 340 / 主堡 325
        });
        if (tanking) target = foeTower;   // 有兵線正常拆（100% 傷害）；無兵不主動拆建築
      }
    }
    if (target) basicAttack(h, Math.atan2(target.y - h.y, target.x - h.x));
  }
}

