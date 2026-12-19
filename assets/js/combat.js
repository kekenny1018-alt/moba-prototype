"use strict";
/* assets/js/combat.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：damage/healHero/basicAttack/castSkill/森喜鋼蓄力/投射物/AoE/塔/泉水/killUnit/updateHeroCommon/separateUnits（純宣告） */
/* 任務十一遊俠被動：普攻命中敵方單位或建築疊 1 層專注（最高 5 層、3.5s 刷新）。
   遠程普攻走投射物，於 updateProjectiles 命中結算時呼叫（附傷 onHit 不重複疊）。 */
function rangedStackOnHit(source) {
  if (!source || source.kind !== "hero" || source.archetype !== "ranged" || !source.alive) return;
  source.rangedStacks = Math.min(5, (source.rangedStacks || 0) + 1);
  source.rangedStackUntil = G.time + 3.5;
}
function isKongFlying(u) { return !!(u && u.kongLaunch && u.kongLaunch.phase === "fly"); }
/* 任務十二：移動鎖只剩 E 前搖與 R 發射器；Q 蓄力可慢移（heroStats 移速 x0.30）。
   普攻/其他技能在蓄力中仍由 basicAttack/castSkill 個別擋下。 */
function kongLocked(h) { return !!(h && (h.kongWindup || h.kongLaunch)); }
/* 任務三十六裝備共通：韌性（硬上限 40%）、死神無敵/涅槃停滯免疫、
   穿透順序（防禦以點計：減傷 30% = 300 點；先百分比穿透、再扣固定穿透、非負）。
   固定穿透 25 點約等於 2.5 個百分點，與本作百分比減傷尺度對齊。 */
function tenacityOf(u) {
  if (!u || u.kind !== "hero" || !G) return 0;
  return Math.min(0.40, (u.bonusTenacity || 0) +
    (G.time < (u.tenacityUntil || 0) ? 0.25 : 0));
}
function clearDotEffects(u) {
  // 任務三十七保命互動：死神/涅槃觸發與復活完成時清除灼燒/中毒，
  // 避免無敵/吟唱期間累積的 DOT tick 在結束瞬間追趕結算致死或卡死。
  u.demonBurnUntil = 0; u.demonBurnDps = 0; u.demonBurnSource = null; u.demonBurnTickAt = 0;
  u.redBurnUntil = 0; u.redBurnDps = 0; u.redBurnSource = null; u.redBurnTickAt = 0;
  u.poisonUntil = 0; u.poisonDps = 0; u.poisonSource = null; u.poisonTickAt = 0;
}
function itemInvincible(u) {
  return !!(u && u.kind === "hero" && G &&
    (G.time < (u.itemInvincibleUntil || 0) || G.time < (u.nirvanaUntil || 0)));
}
function effectiveReduction(target, source, type) {
  if (!target || target.kind !== "hero" || type === "true") return 0;
  var ts = heroStats(target);
  var base = type === "magic" ? ts.mr : ts.armor;
  if (type === "phys" && G && G.time < (target.steelUntil || 0))
    base *= 1 - 0.035 * Math.min(5, target.steelStacks || 0);   // 鋼鐵長槍破甲疊層（任務三十七 3.5%/層）
  if (type === "phys" && G && G.time < (target.sheikArmorShredUntil || 0))
    base *= Math.max(0, 1 - (target.sheikArmorShredPct || 0));   // 任務六十五希克炸裂丸減物防
  var pctPen = 0, flatPen = 0;
  if (source && source.kind === "hero") {
    var ss = heroStats(source);
    pctPen = type === "magic" ? ss.magicPen : ss.armorPen;
    flatPen = type === "magic" ? ss.flatMagicPen : ss.flatArmorPen;
  }
  var points = Math.max(0, base * 1000 * (1 - pctPen) - flatPen);
  return Math.min(0.50, points / 1000);   // 任務三十七雙防減傷上限 55%->50%
}
function grantItemSpeed(h, factor, dur) {
  if (!h || !G) return;
  h.itemSpeedFactor = Math.max(
    G.time < (h.itemSpeedUntil || 0) ? (h.itemSpeedFactor || 0) : 0, factor);
  h.itemSpeedUntil = G.time + dur;
}
function addMagicShield(h, amt, dur) {
  if (!h || amt <= 0) return;
  var cur = (h.magicShield > 0 && G.time < (h.magicShieldUntil || 0)) ? h.magicShield : 0;
  if (amt >= cur) { h.magicShield = amt; h.magicShieldUntil = G.time + dur; }
}
function armOmniWeapon(h) {
  if (h && h.alive && G && hasItem(h, "omni_weapon") && G.time >= (h.omniCdUntil || 0))
    h.omniArmed = true;
}
function applySlow(u, factor, dur) {
  if (!u || u.kind === "tower" || u.kind === "nexus" || itemInvincible(u)) return;
  if (u.samusBeam) return;   // 任務六十六：薩姆斯 R 雷射期間霸體免疫緩速
  if (hasSuperArmor(u)) factor *= 0.5;
  dur *= 1 - tenacityOf(u);   // 任務三十六韌性縮短緩速
  if (G.time >= (u.slowUntil || 0) || factor >= (u.slowFactor || 0)) {
    u.slowFactor = factor; u.slowUntil = G.time + dur;
  }
}
/* 任務二十九重疊安全指向：dx=dy=0 時沿 fallback（通常 facing），
   fallback 非有限值則 (1,0)，杜絕普攻/投射/擊退/指向技 NaN。 */
function safeAngleTo(from, to, fallback) {
  var dx = to.x - from.x, dy = to.y - from.y;
  if (dx * dx + dy * dy > 0.0001) return Math.atan2(dy, dx);
  return (typeof fallback === "number" && isFinite(fallback)) ? fallback : 0;
}
function notifySuperArmorImmune(u) {
  if (!u || u.kind !== "hero" || !G) return;
  if (G.time < (u._saImmuneTextUntil || 0)) return;
  u._saImmuneTextUntil = G.time + 0.45;
  addText(u.x, u.y - 16, "霸體免疫", "#fde047", false);
}
function applyStun(u, dur, label) {
  if (!u || u.kind === "tower" || u.kind === "nexus" || itemInvincible(u)) return;
  if (hasSuperArmor(u)) { notifySuperArmorImmune(u); return; }
  dur *= 1 - tenacityOf(u);   // 任務三十六韌性縮短暈眩
  var newUntil = G.time + dur;
  if (!isStunned(u) || newUntil >= (u.stunUntil || 0)) {
    u.stunUntil = newUntil;
    u.stunDur = Math.max(0.05, dur);
    u.stunLabel = label || "暈眩";
  }
  if (u.kind === "hero") { interruptRecall(u); interruptPeachChannel(u); interruptSamusBeam(u); interruptSamusCharge(u); interruptBrickR(u); }   // 回城/碧姬吟唱/薩姆斯雷射與蓄能/布里克R皆被暈眩中斷
}
function isStunned(u) { return u && G.time < (u.stunUntil || 0); }
/* 任務二十六睡眠（碧姬 R）：尊重霸體；睡眠中不可移動/普攻/技能/回城/瞬移
   （各入口檢查 isSleeping），受下一次 dealt>0 傷害驚醒（damage 內判定）。
   睡眠本身視同硬控：中斷回城與碧姬 R 吟唱。 */
function isSleeping(u) { return !!(u && G && G.time < (u.sleepUntil || 0)); }
function applySleep(u, dur) {
  if (!u || u.kind === "tower" || u.kind === "nexus" || !u.alive || itemInvincible(u)) return false;
  if (hasSuperArmor(u)) { notifySuperArmorImmune(u); return false; }
  dur *= 1 - tenacityOf(u);   // 任務三十六韌性縮短睡眠
  var newUntil = G.time + dur;
  if (!isSleeping(u) || newUntil >= (u.sleepUntil || 0)) {
    u.sleepUntil = newUntil;
    u.sleepDur = Math.max(0.05, dur);
  }
  if (u.kind === "hero") { interruptRecall(u); interruptPeachChannel(u); interruptSamusBeam(u); interruptSamusCharge(u); interruptBrickR(u); }   // 任務二十九/六十七：睡眠中斷薩姆斯蓄能/布里克R
  addParticles(u.x, u.y - 18, 10, "#a5b4fc", 90, 0.55, 4);
  return true;
}
/* 任務二十六碧姬 R 吟唱中斷（暈眩/擊退/睡眠/死亡/瞬移；普通傷害不中斷） */
function interruptPeachChannel(h) {
  if (!h || !h.peachChannelR) return false;
  h.peachChannelR = null;
  addParticles(h.x, h.y - 12, 16, "#f9a8d4", 150, 0.45, 4);
  if (h.isPlayer) addText(h.x, h.y, "🍑 綻放中斷", "#f9a8d4", true);
  return true;
}
function interruptBrickR(h) {
  if (!h || !h.brickRChannel) return false;
  h.brickRChannel = null;
  addParticles(h.x, h.y - 12, 16, "#38bdf8", 160, 0.45, 4);
  if (h.isPlayer) addText(h.x, h.y, "🌀 漩渦中斷", "#7dd3fc", true);
  return true;
}
function lianggeGrantAp(h, amt, msg) {
  if (!h || h.archetype !== "mage" || !amt) return;
  h.magePermAp = (h.magePermAp || 0) + amt;
  addParticles(h.x, h.y - 12, 12, "#e879f9", 170, 0.45, 4);
  addParticles(h.x, h.y - 12, 6, "#fde047", 130, 0.4, 3.5);
  if (h.isPlayer) addText(h.x, h.y - 18, msg || ("✨ +" + amt + " AP"), "#f0abfc", true);
}
/* 任務二十八薩姆斯被動能量過載：技能（Q/W/E/R）命中敵方英雄且內建
   冷卻就緒時觸發強化普攻 4s（samusEmpoweredAtk/Until），內建冷卻 3.5s；
   強化普攻命中結算在 damage()（附加 20+0.25ap 魔法、非建築減 Q cd 0.8）。
   死亡/復活由 resetPassiveState 重置。 */
function samusTriggerPassive(h) {
  if (!h || h.archetype !== "samus" || !h.alive || !G) return false;
  if ((h.samusPassiveCd || 0) > 0) return false;
  h.samusPassiveCd = 3.5;
  h.samusEmpoweredAtk = true;
  h.samusEmpoweredUntil = G.time + 4.0;
  addParticles(h.x, h.y - 12, 14, "#38bdf8", 170, 0.45, 4);
  addParticles(h.x, h.y - 12, 8, "#f97316", 120, 0.4, 3.5);
  return true;
}
/* 任務三十二火狐被動光速連攜：施放任一主動技能成功後開啟 3 秒連攜窗
   （castSkill 成功路徑統一呼叫 foxOpenCombo）；窗內普攻命中敵方單位且
   內建冷卻就緒時，消耗視窗、Q/W/E 冷卻各 -0.5 秒、移速 +12%/1.5 秒
   （共用 speedBuff 計時器、與 E 反射罩 +25% 在 heroStats 疊加），
   內建冷卻 2 秒。內建冷卻未就緒時不消耗視窗，窗內後續命中仍可觸發。
   死亡/復活由 resetPassiveState 重置。 */
function foxOpenCombo(h) {
  if (!h || h.archetype !== "fox" || !h.alive || !G) return false;
  h.foxComboUntil = G.time + 3.0;
  addParticles(h.x, h.y - 12, 10, "#fb923c", 150, 0.4, 4);
  addParticles(h.x, h.y - 12, 6, "#38bdf8", 110, 0.35, 3.5);
  return true;
}
function foxBasicHitPassive(source, target) {
  if (!source || source.kind !== "hero" || source.archetype !== "fox" ||
      !source.alive || !G || !target || target.team === source.team) return false;
  if (G.time >= (source.foxComboUntil || 0)) return false;
  if ((source.foxPassiveCd || 0) > 0) return false;
  source.foxComboUntil = 0;
  source.foxPassiveCd = 2.0;
  ["q", "w", "e"].forEach(function (k) {
    source.cds[k] = Math.max(0, source.cds[k] - 0.5);
  });
  source.foxAtkSpdUntil = G.time + 2.8;   // 任務六十五：被動改為攻速 +30%（2.8 秒）
  addParticles(source.x, source.y - 12, 14, "#fb923c", 180, 0.45, 4);
  addParticles(source.x, source.y - 12, 8, "#38bdf8", 130, 0.4, 3.5);
  return true;
}
/* 任務三十二火狐 Q 雷射三連：castSkill 武裝 foxTripleShots=3，下次
   basicAttack 啟動連射（第一發立即射出，updateHeroCommon 以
   foxTripleTimer 每 0.11 秒補射，0.22 秒內共 3 發）。每發走既有普攻
   投射物管線（kind basic/basicStraight、basic 結算）：物理傷害
   (10+0.43ad)*Q等級倍率（任務三十七微調）、逐發暴擊、普攻附傷與物理吸血照常，
   對建築 0.65 倍（updateProjectiles 判定 foxTriple，不吃普攻拆塔
   1.25 倍）。目標死亡時重新挑選射程內目標，無目標朝原角度直射。 */
// v1.1-i：火的 Q 三連射期間額外暴擊率（確定性加算，每發仍只呼叫 1 次 nextRand）
var FOX_TRIPLE_CRIT_BONUS = 0.28;
function foxFireTripleShot(h) {
  if (!h || h.archetype !== "fox" || !h.alive || !G || (h.foxTripleShots || 0) <= 0)
    return false;
  h.foxTripleShots -= 1;
  var s = heroStats(h);
  var critRate = Math.min(1, s.crit + FOX_TRIPLE_CRIT_BONUS);
  var crit = nextRand() < critRate;
  var qRank = Math.max(1, h.foxTripleRank || skillRankOf(h, "q") || 1);
  var perShotRatio = 0.37 + (qRank - 1) * 0.015;   // 任務六十五：Lv1 37% ~ Lv5 43% 普攻（3發 111%~129%）
  var dmg = basicDamageOf(h) * perShotRatio * (crit ? s.critDmg : 1);
  var target = h.foxTripleTarget;
  if (target && !target.alive) {
    target = pickAttackTarget(h, h.foxTripleAngle, h.foxTripleTargetMode);
    h.foxTripleTarget = target;
  }
  var fireAngle = target ? safeAngleTo(h, target, h.facing)
    : ((typeof h.foxTripleAngle === "number" && isFinite(h.foxTripleAngle)) ? h.foxTripleAngle : h.facing);
  h.facing = fireAngle; h.atkAnimAngle = fireAngle; h.atkFaceAngle = fireAngle; h.atkFaceTimer = 0.26;
  var fmz = (typeof getFoxMuzzleWorld === "function")
    ? getFoxMuzzleWorld(h, fireAngle)
    : { x: h.x + Math.cos(fireAngle) * 24, y: h.y - 12 + Math.sin(fireAngle) * 24 };
  if (target) {
    G.projectiles.push({ kind: "basic", team: h.team, source: h, target: target,
      x: fmz.x, y: fmz.y,
      speed: 920, dmg: dmg, radius: crit ? 7 : 5.5, life: 1.6, angle: fireAngle,
      color: "#ef4444", lifesteal: true, crit: crit, dmgType: "phys",
      onHitDmg: 0, foxTriple: true, foxLaser: true });
  } else {
    var foxStartDist = distXY(h.x, h.y, fmz.x, fmz.y);
    G.projectiles.push({ kind: "basicStraight", team: h.team, source: h, target: null,
      x: fmz.x, y: fmz.y,
      vx: Math.cos(fireAngle) * 920, vy: Math.sin(fireAngle) * 920,
      ox: h.x, oy: h.y, maxRange: s.range,
      dmg: dmg, radius: crit ? 7 : 5.5, life: Math.max(0.02, (s.range - foxStartDist) / 920), angle: fireAngle,
      color: "#ef4444", lifesteal: true, crit: crit, dmgType: "phys",
      onHitDmg: 0, foxTriple: true, foxLaser: true });
  }
  addParticles(fmz.x, fmz.y, 6, "#ef4444", 150, 0.3, 3.5);
  if (h.isPlayer) beep(1240, 0.06, "triangle", 0.025, 760);
  if (h.foxTripleShots <= 0) {
    h.foxTripleActive = false; h.foxTripleTarget = null; h.foxTripleTimer = 0;
  }
  return true;
}

/* 任務三十三希克被動影針印記（v1.1-l 重調）：sheikMarks 以目標 uid 記錄
   {stacks, until, target}（上限 6 層、持續 4.5s、Q 命中刷新；單次 Q 最多疊 3 層）。
   普攻命中每次只消耗 1 層（consume: 1, mul: 1.0），剩餘層數保留；
   W 瞬身踢全引爆消耗全部剩餘層數（consume: "all", mul: 1.15, fullBonus: false）；
   R 最後一斬全引爆消耗全部剩餘層數（consume: "all", mul: 1.22, fullBonus: true，滿 6 層額外 +1 層）；
   單層基準傷害 (16+0.14*AD)*skillRankMul(Q)，引爆後移速 +25%/1.5s。
   目標死亡由 killUnit 清除、希克死亡由 resetPassiveState 清空。 */
var sheikUidSeq = 0;
function sheikUidOf(u) {
  if (!u._sheikUid) u._sheikUid = ++sheikUidSeq;
  return u._sheikUid;
}
function sheikMarkOf(h, target) {
  if (!h || h.archetype !== "sheik" || !h.sheikMarks || !target) return null;
  var m = h.sheikMarks[sheikUidOf(target)];
  if (!m || !target.alive || G.time >= m.until) return null;
  return m;
}
function sheikMarkStacks(h, target) {
  var m = sheikMarkOf(h, target);
  return m ? m.stacks : 0;
}
function sheikAddMark(h, target, castCounts) {
  // 任務六十五：改回對敵方英雄、小兵、野怪皆可疊層，上限 6 層，單次 Q 最多疊 3 層
  if (!h || h.archetype !== "sheik" || !h.alive || !target || !target.alive ||
      target.team === h.team || (target.kind !== "hero" && target.kind !== "minion" && target.kind !== "monster"))
    return 0;
  if (!h.sheikMarks) h.sheikMarks = {};
  var uid = sheikUidOf(target);
  var m = h.sheikMarks[uid];
  if (!m || G.time >= m.until) m = h.sheikMarks[uid] = { stacks: 0, until: 0, target: target };
  m.target = target;
  m.until = G.time + 4.5;   // 命中刷新持續時間（疊層上限另行把關）
  if (castCounts && (castCounts[uid] || 0) >= 3) return m.stacks;   // 單次 Q 同目標最多疊 3
  if (castCounts) castCounts[uid] = (castCounts[uid] || 0) + 1;
  m.stacks = Math.min(6, m.stacks + 1);
  addParticles(target.x, target.y - 16, m.stacks >= 6 ? 14 : 8,
    m.stacks >= 6 ? "#f59e0b" : "#a855f7", 150, 0.4, 4);
  addParticles(target.x, target.y - 16, 5, "#2dd4bf", 110, 0.35, 3.5);
  return m.stacks;
}
function sheikDetonate(h, target, opts) {
  var m = sheikMarkOf(h, target);
  if (!m || m.stacks <= 0) return 0;
  opts = opts || {};
  var uid = sheikUidOf(target);
  var consumeAll = opts.consume !== 1;
  var n = consumeAll ? m.stacks : 1;
  if (consumeAll || m.stacks <= 1) {
    delete h.sheikMarks[uid];
  } else {
    m.stacks -= 1;
  }
  var isFullSix = consumeAll && n >= 6 && opts.fullBonus !== false;
  var layers = n + (isFullSix ? 1 : 0);
  var dmg = layers * (16 + 0.14 * heroStats(h).ad) * skillRankMul(h, "q") *
    (opts.mul || 1);
  damage(target, dmg, h, { skill: true, dmgType: "magic", onHit: true });
  h.speedBuffFactor = Math.max(
    G.time < (h.speedBuffUntil || 0) ? (h.speedBuffFactor || 0) : 0, 0.25);
  h.speedBuffUntil = G.time + 1.5;
  var pCount = consumeAll ? (n >= 6 ? 26 : 16) : 10;
  var pCol = isFullSix ? "#f59e0b" : "#a855f7";
  addParticles(target.x, target.y - 14, pCount, pCol, consumeAll ? 230 : 175, consumeAll ? 0.5 : 0.38, consumeAll ? 5 : 4);
  addParticles(target.x, target.y - 14, consumeAll ? 10 : 6, "#2dd4bf", consumeAll ? 170 : 135, consumeAll ? 0.45 : 0.35, consumeAll ? 4 : 3.2);
  if (h.isPlayer)
    addText(target.x, target.y, "🥷 影針引爆 x" + n, isFullSix ? "#fbbf24" : "#d8b4fe", consumeAll);
  return n;
}
/* 任務三十四希克 E 草叢式煙霧：自身煙霧區（G.aoes sheikSmoke、半徑 160、
   持續 3.2s）內移速 +14%（heroStats）與減傷 12%（damage，非真傷/非泉水）；
   未現形（G.time >= sheikStealthUntil）時 stealthed，敵方英雄/塔不可
   普攻或指向鎖定，AOE/直線投射/流彈仍可命中；普攻/放技現形 0.75s。 */
function sheikSmokeZone(h) {
  if (!h || h.archetype !== "sheik" || !G || !G.aoes) return null;
  for (var i = 0; i < G.aoes.length; i++) {
    var a = G.aoes[i];
    if (a.kind === "sheikSmoke" && a.source === h &&
        distXY(h.x, h.y, a.x, a.y) <= a.r) return a;
  }
  return null;
}
function sheikInSmoke(h) { return !!sheikSmokeZone(h); }
function sheikIsStealthed(h) {
  var v = !!(h && h.alive && h.archetype === "sheik" && G &&
    G.time >= (h.sheikStealthUntil || 0) && sheikInSmoke(h));
  if (h) h.stealthed = v;
  return v;
}
function sheikReveal(h) {
  if (!h || h.archetype !== "sheik" || !G) return false;
  h.sheikStealthUntil = G.time + 0.75;
  h.stealthed = false;
  return true;
}
/* 任務三十三希克 Q 飛針（任務三十五穿透）：castSkill 立即射第 1 針、
   其餘 2 針由 updateHeroCommon 每 0.06s 補射（微扇角 -0.045/0/+0.045）；
   每針 (22+0.26ad)*Q等級倍率物理（施放時鎖定 ad/rm），穿透敵我小兵
   與野怪不消失（敵方小兵/野怪 50% 傷不疊印記、友方小兵不受傷，
   hitIds 防重複），命中第一個敵方英雄 100% 傷＋疊 1 層印記並消失
   （updateProjectiles sheikNeedle 分支依投影順序結算）。 */
function sheikFireNeedle(h, angle, rm, ad, castCounts) {
  if (!h || h.archetype !== "sheik" || !h.alive || !G) return false;
  h.facing = angle; h.atkAnimAngle = angle;
  G.projectiles.push({ kind: "sheikNeedle", team: h.team, source: h, target: null,
    x: h.x + Math.cos(angle) * 24, y: h.y - 12 + Math.sin(angle) * 24,
    vx: Math.cos(angle) * 950, vy: Math.sin(angle) * 950, angle: angle,
    dmg: (20 + 0.16 * ad) * rm, radius: 9, life: 340 / 950,   // 任務四十五希克 Q 保前收後；任務三十四 Q 射程 420->340
    color: "#a855f7", castCounts: castCounts, hitIds: {},
    skill: true, dmgType: "phys" });
  addParticles(h.x + Math.cos(angle) * 30, h.y - 12 + Math.sin(angle) * 30,
    5, "#2dd4bf", 140, 0.3, 3.5);
  if (h.isPlayer) beep(1320, 0.05, "triangle", 0.02, 880);
  return true;
}
/* 任務二十八薩姆斯 R 雷射中斷（暈眩/擊退/睡眠/死亡/瞬移；普通傷害不中斷） */
var SAMUS_BEAM_TURN_RATE = 0.70;   // v1.1-i：薩姆斯 R 雷射最大轉向角速度（約 40°/s）
function interruptSamusBeam(h) {
  if (!h || !h.samusBeam) return false;
  h.samusBeam = null;
  addParticles(h.x, h.y - 12, 16, "#38bdf8", 160, 0.45, 4);
  if (h.isPlayer) addText(h.x, h.y, "⚡ 雷射中斷", "#7dd3fc", true);
  return true;
}
var samusUidSeq = 0;   // 任務二十八：Q 穿透 hitIds 單位序號（懶賦值）
/* 任務二十七碧姬被動皇室庇護（純輔助，移除 +18% 移速/強化普攻）：
   以技能對敵施加控制（緩速/擊退/暈眩/睡眠）或對友治療/護盾，且內建
   冷卻就緒時觸發——自身與 260 內 1 名最低血量比例友方（優先英雄、
   其次小兵）各得 (34+0.18ap) 護盾 2.5s（與 E 盾取大不疊：已有更大
   護盾時保留原護盾與到期時間，不縮短），自身回 12 MP，冷卻 4.5s。
   同一次技能最多觸發 1 次由呼叫端保證（Q 以 passiveTriggered 旗標、
   W/E/R 單次結算）；死亡由 resetPassiveState 重置冷卻。 */
var peachTurnipUidSeq = 0;   // 任務二十七：Q 穿透 hitIds 單位序號（懶賦值）
function peachPassiveShield(u, amt, source) {
  var val = amt;
  var cur = (u.shield > 0 && G.time < (u.shieldUntil || 0)) ? u.shield : 0;
  if (val >= cur) { u.shield = val; u.shieldUntil = G.time + 2.5; }
  addParticles(u.x, u.y - 14, 10, "#fbcfe8", 130, 0.45, 4);
  addParticles(u.x, u.y - 14, 6, "#fde047", 100, 0.4, 3.5);
}
function peachTriggerPassive(h) {
  if (!h || h.archetype !== "peach" || !h.alive || !G) return false;
  if ((h.peachPassiveCd || 0) > 0) return false;
  h.peachPassiveCd = 4.5;
  var s = heroStats(h);
  var shieldAmt = 38 + 0.28 * s.ap;   // 任務六十六碧姬 AP 強化
  peachPassiveShield(h, shieldAmt, h);
  var ally = null, allyRatio = 1e9;
  G.heroes.forEach(function (o) {
    if (o === h || !o.alive || o.team !== h.team || dist(h, o) > 260) return;
    var r = o.hp / Math.max(1, o.maxHp);
    if (r < allyRatio) { allyRatio = r; ally = o; }
  });
  if (!ally) G.minions.forEach(function (m) {
    if (!m.alive || m.team !== h.team || dist(h, m) > 260) return;
    var r = m.hp / Math.max(1, m.maxHp);
    if (r < allyRatio) { allyRatio = r; ally = m; }
  });
  if (ally) peachPassiveShield(ally, shieldAmt, h);
  h.mp = Math.min(h.maxMp, h.mp + 12);
  return true;
}
/* 任務二十六中毒結算（奇諾比奧防禦反傷）：每 0.5s 結算 poisonDps*0.5
   魔法傷害，isDot 標記避免再觸發反傷/霜杖緩速/重傷與跳字洗版；
   dealt>0 仍會驚醒睡眠（damage 內統一判定）。 */
function updatePoison(u) {
  if (!u || !u.alive || !G || G.time >= (u.poisonUntil || 0)) return;
  if (!u.poisonTickAt || u.poisonTickAt > u.poisonUntil) u.poisonTickAt = G.time + 0.5;
  if (u.poisonTickAt < G.time - 0.5) u.poisonTickAt = G.time;   // 落後只補一跳，不追趕爆發
  var guard = 0;
  while (u.alive && G.time >= u.poisonTickAt && u.poisonTickAt <= u.poisonUntil && guard++ < 6) {
    u.poisonTickAt += 0.5;
    damage(u, (u.poisonDps || 0) * 0.5, u.poisonSource || null,
      { dmgType: "magic", isDot: true, poison: true });
  }
}
/* 任務五十三紅 Buff 灼燒：普攻命中附帶 2 秒真實傷害（每 0.5s 一跳，刷新不疊層） */
function updateRedBurn(u) {
  if (!u || !u.alive || !G || G.time >= (u.redBurnUntil || 0)) return;
  if (!u.redBurnTickAt || u.redBurnTickAt > u.redBurnUntil) u.redBurnTickAt = G.time + 0.5;
  if (u.redBurnTickAt < G.time - 0.5) u.redBurnTickAt = G.time;
  var guard = 0;
  while (u.alive && G.time >= u.redBurnTickAt && u.redBurnTickAt <= u.redBurnUntil && guard++ < 6) {
    u.redBurnTickAt += 0.5;
    damage(u, (u.redBurnDps || 0) * 0.5, u.redBurnSource || null,
      { dmgType: "true", isDot: true, itemProc: true });
    if (u.alive) addParticles(u.x, u.y - 10, 3, "#f97316", 90, 0.25, 3.2);
  }
}
function healHero(h, amt, source, opts) {
  if (!h.alive || amt <= 0) return 0;
  if (G.time < (h.fountainHealCutUntil || 0)) return 0;   // 任務二十：泉水禁療期間治療無效
  var mul = 1;
  if (G.time < h.healCutUntil) mul *= 0.6;   // 重傷：回復 -40%
  var healed = Math.min(h.maxHp - h.hp, amt * mul);
  if (healed > 0) {
    h.hp += healed;
    // 任務十七：opts.silent 跳過綠色治療跳字（劍士被動用）；泉水/坦克/吸血維持
    if (!(opts && opts.silent) && h.isPlayer && healed >= 18)
      addText(h.x, h.y, "+" + Math.round(healed) + " 💚", "#4ade80");
  }
  return healed;
}
function addShield(h, amt, dur, source) {
  h.shield = Math.max(h.shield, amt);
  h.shieldUntil = G.time + dur;
}
/* ---------- 特效 / 浮字 / 音效 ---------- */
var HERO_ACCENT_COLORS = {
  ranged: "#38bdf8", melee: "#60a5fa", mage: "#c084fc", tank: "#fde047",
  assassin: "#8b5cf6", kong: "#f59e0b", peach: "#f472b6", samus: "#38bdf8",
  fox: "#fb923c", sheik: "#a855f7"
};
function heroAccentColor(h) {
  if (!h) return "#e2e8f0";
  return HERO_ACCENT_COLORS[h.archetype] || (TEAM[h.team] ? TEAM[h.team].main : "#e2e8f0");
}
function spawnDashAfterimage(h, x, y, angle) {
  if (!h || !G || !G.aoes || G.aoes.length >= 90) return;
  G.aoes.push({
    kind: "heroAfterimage", x: x, y: y,
    angle: (typeof angle === "number" && isFinite(angle)) ? angle : h.facing,
    team: h.team, source: h, archetype: h.archetype, color: heroAccentColor(h), t: 0, dur: 0.26
  });
}
function spawnBlinkAfterimages(h, x0, y0, x1, y1, angle) {
  if (!h || !G || !G.aoes) return;
  [0, 0.35, 0.70].forEach(function (f) {
    spawnDashAfterimage(h, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, angle);
  });
}
function addParticles(x, y, n, color, speed, life, size, shape) {
  var cap = LOW_FX ? PARTICLE_CAP_PHONE : PARTICLE_CAP_DESKTOP;
  var count = LOW_FX ? Math.max(2, Math.ceil(n * 0.65)) : n;
  for (var i = 0; i < count; i++) {
    while (G.particles.length >= cap) G.particles.shift();
    var a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.9);
    G.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
      life: life * (0.6 + Math.random() * 0.7), maxLife: life, color: color,
      size: size * (0.6 + Math.random() * 0.8), shape: shape || "circle", rot: Math.random() * Math.PI * 2 });
  }
}
function addText(x, y, str, color, big) {
  if (G.texts.length > 60) G.texts.shift();
  G.texts.push({ x: x + (Math.random() * 24 - 12), y: y - 34, str: str, color: color || "#fff",
    life: 0.95, big: !!big });
}
/* ===== 任務二十四底部三鍵：回城／恢復／瞬移 =====
   冷卻受訓練 cdMul（玩家）、不受裝備 CDR；utilCds 死亡不重置、開局重置。
   回城中斷：移動（updatePlayer/updateAI）、普攻、施放技能、瞬移、蓄力、
   暈眩/擊退、任何敵方 damage amount>0（含小兵/英雄/塔/主堡/野怪/泉水）。
   恢復中斷：受敵方英雄/塔/主堡/泉水傷（damage 內判定），小兵/野怪不中斷。
   恢復本身不中斷回城（規格僅列技能與瞬移）。 */
function utilCdMul(h) { return (h && h.isPlayer && G && G.training) ? G.train.cdMul : 1; }
function interruptRecall(h) {
  if (!h || !h.recallActive) return false;
  h.recallActive = false; h.recallTimer = 0;
  // AI 回城被打斷後 4 秒內不重吟，先走路撤退（避免遠程消耗下原地反覆吟唱）
  if (!h.isPlayer && h.ai && G) h.ai.recallRetryAt = G.time + 4;
  if (h.isPlayer) addText(h.x, h.y, "🌀 回城中斷", "#a5f3fc", true);
  return true;
}
function castRecall(h) {
  if (!h || !h.alive || !G || G.mode !== "playing" || h.recallActive) return false;
  if (isStunned(h) || isSleeping(h) || kongLocked(h) || h.kongChargingQ || h.peachChannelR || h.samusBeam || h.samusChargingQ || h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0) return false;
  // 任務二十六：泉水內也可回城（移除 dist<=FOUNTAIN_R 阻擋）——照常 3s
  // 吟唱法陣讀條、可被中斷，完成傳送 FOUNTAIN_POS 並清速度（updateHeroCommon）；
  // AI 仍由 updateAI 的 >650 條件把關，不在泉水原地重複按
  h.recallActive = true; h.recallTimer = 0; h.recallDur = RECALL_DUR;
  h.dashTime = 0; h.moving = false;
  if (typeof clearAtkChase === "function") clearAtkChase(h);
  addParticles(h.x, h.y + 14, 18, "#67e8f9", 130, 0.55, 4);
  if (h.isPlayer) { sfx("cast"); addText(h.x, h.y, "🌀 回城中…", "#a5f3fc", true); }
  return true;
}
function castRecovery(h) {
  if (!h || !h.alive || !G || G.mode !== "playing") return false;
  if (h.brickHookActive) return false;
  if (!h.utilCds) h.utilCds = { heal: 0, flicker: 0 };
  if (h.utilCds.heal > 0) return false;
  if (!h.utilCdTotals) h.utilCdTotals = { heal: RECOVERY_CD, flicker: FLICKER_CD };
  h.utilCdTotals.heal = RECOVERY_CD * utilCdMul(h);
  h.utilCds.heal = h.utilCdTotals.heal;
  h.recoveryUntil = G.time + RECOVERY_DUR;
  h.recoveryRate = h.maxHp * RECOVERY_RATIO / RECOVERY_DUR;   // 任務六十七：5 秒共 15% 最大生命＋15% 最大魔力
  h.recoveryMpRate = h.maxMp * (typeof RECOVERY_MP_RATIO === "number" ? RECOVERY_MP_RATIO : 0.15) / RECOVERY_DUR;
  h.recoveryFxAt = G.time + 1;
  addParticles(h.x, h.y - 10, 20, "#4ade80", 150, 0.55, 4.5);
  if (h.isPlayer) sfx("cast");
  return true;
}
/* 任務二十五：瞬移落點共用計算（指示器預覽與 castFlicker 實際落點同一函式，
   誤差 0）。raw = 起點 + 方向*dist（預設 FLICKER_DIST 96）；再套與原
   castFlicker 完全一致的 WORLD 夾制（x 46..w-46、y 60..h-60）與建築
   （塔/主堡）碰撞推開（3 次迭代投影、min=st.r+h.r-6、中心重合朝反方向推）。
   clamped = 修正距離 > 1.5（撞邊界/建築），供指示器琥珀橘＋淡紅虛線提示。 */
function computeFlickerTarget(h, angle, dist) {
  var d = (typeof dist === "number" && isFinite(dist)) ? dist : FLICKER_DIST;
  var rawX = h.x + Math.cos(angle) * d, rawY = h.y + Math.sin(angle) * d;
  var x = clamp(rawX, 46, WORLD.w - 46), y = clamp(rawY, 60, WORLD.h - 60);
  if (typeof resolveWallPoint === "function") {
    var wr = resolveWallPoint(x, y, h.r || 24);
    x = wr.x; y = wr.y;
  }
  return { rawX: rawX, rawY: rawY, x: x, y: y,
           clamped: Math.sqrt((x - rawX) * (x - rawX) + (y - rawY) * (y - rawY)) > 1.5 };
}
function castFlicker(h, dirAngle) {
  if (!h || !h.alive || !G || G.mode !== "playing") return false;
  if (!h.utilCds) h.utilCds = { heal: 0, flicker: 0 };
  if (h.utilCds.flicker > 0) return false;
  if (isStunned(h) || isSleeping(h) || isKongFlying(h) || h.brickHookActive) return false;   // 暈眩/睡眠/猩猩飛行/出鉤中不可放
  var angle = (typeof dirAngle === "number" && isFinite(dirAngle)) ? dirAngle : null;
  if (angle === null && h.isPlayer && typeof input !== "undefined" && input) {
    // 方向優先搖桿/鍵盤移動向量，靜止取 facing
    var vx = input.joyX || 0, vy = input.joyY || 0;
    if (input.keys) {
      if (input.keys["KeyA"] || input.keys["ArrowLeft"]) vx -= 1;
      if (input.keys["KeyD"] || input.keys["ArrowRight"]) vx += 1;
      if (input.keys["KeyW"] || input.keys["ArrowUp"]) vy -= 1;
      if (input.keys["KeyS"] || input.keys["ArrowDown"]) vy += 1;
    }
    if (Math.sqrt(vx * vx + vy * vy) > 0.16) angle = Math.atan2(vy, vx);
  }
  if (angle === null) angle = h.facing;
  interruptRecall(h);
  interruptPeachChannel(h);   // 任務二十六：瞬移中斷碧姬 R 吟唱
  interruptSamusBeam(h);      // 任務二十八：瞬移中斷薩姆斯 R 雷射
  interruptBrickR(h);         // 任務六十七：瞬移中斷布里克 R 漩渦
  h.peachDash = null;         // 瞬移取消碧姬 W 衝刺（不引爆）
  h.foxDash = null;           // 任務三十二：瞬移取消火狐 W 幻影突進
  h.sheikDash = null;         // 任務三十三：瞬移取消希克 W/R 突進移動（R 斬擊計時保留）
  h.attackLockUntil = 0; h.attackLockDur = 0;   // v1.1-j：瞬移可取消普攻後搖
  clearAtkChase(h);
  if (!h.utilCdTotals) h.utilCdTotals = { heal: RECOVERY_CD, flicker: FLICKER_CD };
  h.utilCdTotals.flicker = FLICKER_CD * utilCdMul(h);
  h.utilCds.flicker = h.utilCdTotals.flicker;
  addParticles(h.x, h.y - 8, 22, "#fde68a", 210, 0.45, 5);
  addParticles(h.x, h.y - 8, 12, "#ffffff", 150, 0.35, 4);
  // 任務二十五：落點走 computeFlickerTarget（與指示器預覽完全一致）
  var oldFx = h.x, oldFy = h.y;
  var ft = computeFlickerTarget(h, angle, FLICKER_DIST);
  h.x = ft.x; h.y = ft.y;
  h._prevX = h.x; h._prevY = h.y;
  h.facing = angle; h.dashTime = 0;
  spawnBlinkAfterimages(h, oldFx, oldFy, h.x, h.y, angle);
  addParticles(h.x, h.y - 8, 22, "#fde68a", 210, 0.45, 5);
  addParticles(h.x, h.y - 8, 12, "#ffffff", 150, 0.35, 4);
  G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: 44, t: 0, dur: 0.35, team: h.team, source: h, selfBuff: true });
  if (h.isPlayer) sfx("dash");
  return true;
}
function damage(target, amount, source, opts) {
  opts = opts || {};
  if (!target || !target.alive || G.mode === "ended") return 0;
  if (target.isPlayer && trainOn("invincible")) {
    if (Math.random() < 0.35) addText(target.x, target.y, "🛡️ 無敵", "#86efac");
    return 0;
  }
  if ((target.kind === "tower" || target.kind === "nexus") && structureInvulnerable(target)) {
    if (source && source.isPlayer) addText(target.x, target.y, "🛡️ 無敵", "#bfe6ff");
    return 0;
  }
  if (itemInvincible(target)) return 0;   // 任務三十六死神無敵/涅槃停滯免疫傷害
  var type = opts.dmgType || "phys";
  var dealt = amount;
  var preHp = target.hp;
  // 任務三十六鋼鐵長槍：物理傷害命中敵方英雄疊破甲（附傷/持續傷不重複疊）
  if (type === "phys" && target.kind === "hero" && source && source.kind === "hero" &&
      source.team !== target.team && hasItem(source, "steel_spear") &&
      !opts.onHit && !opts.isDot && amount > 0) {
    if (G.time >= (target.steelUntil || 0)) target.steelStacks = 0;
    target.steelStacks = Math.min(5, (target.steelStacks || 0) + 1);
    target.steelUntil = G.time + 3.0;
  }
  // 任務八一：建築（tower/nexus，本專案 kind 無 "structure"）免疫爆擊——
  // 爆擊倍率 1.55（任務四十五基礎暴傷）已在 basicAttack 烘進 amount，故在此除回並清除跳字旗標；
  // 強化普攻（1.30）與拆塔加成（1.15/1.25）等技能/狀態倍率保留。
  // 任務八二/五十九：無兵硬拆減傷——英雄打建築時，建築中心射程+30（塔 340 / 主堡 325）內
  // 無存活己方小兵 → 最終傷害 x0.10（有兵時的 1/10）；有至少 1 隻 → x1.0。小兵/塔自身傷害不受影響。
  if (target.kind === "tower" || target.kind === "nexus") {
    if (opts.crit) {
      dealt /= (source && source.kind === "hero") ? heroStats(source).critDmg : 1.55;
      opts.crit = false;
    }
    if (source && source.kind === "hero") {
      var hasAllyMinion = G.minions.some(function (m) {
        // 任務十二：坦塔半徑依建築射程（塔 340 / 主堡 325），與 AI hasMinionTank 一致
        return m.alive && m.team === source.team && dist(m, target) <= structureRange(target) + 30;
      });
      if (!hasAllyMinion) dealt *= TOWER_NO_MINION_MUL;
      var hasEpicSiege = G.time < (source.epicBuffUntil || 0);
      if (hasEpicSiege) dealt *= 1.25;
      // 任務四十六/四十七/五十九：英雄對建築單次總傷害上限（TOWER_HERO_HIT_CAP = 外塔 1/8，主傷害+附傷同時間點合併計，無兵線時同步 x0.10；巨龍之力同步 x1.25）
      var capBase = (hasAllyMinion ? TOWER_HERO_HIT_CAP : TOWER_HERO_HIT_CAP * TOWER_NO_MINION_MUL) * (hasEpicSiege ? 1.25 : 1);
      if (source._structCapAt !== G.time || source._structCapTarget !== target) {
        source._structCapAt = G.time;
        source._structCapTarget = target;
        source._structCapUsed = 0;
      }
      var capRemain = Math.max(0, capBase - source._structCapUsed);
      if (dealt > capRemain) dealt = capRemain;
      source._structCapUsed += dealt;
    }
  }
  if (target.kind === "hero") {
    if (target.archetype === "kong" && !opts.fountain) {   // 任務十二：泉水真傷無視被動/蓄力減傷
      // 任務十一猩猩被動鋼鐵蠻力：missingRatio 夾 0~0.8，物理傷害 x(1-missing*0.20)，最高 -16%（任務四十四 24%->16%）
      if (type === "phys") {
        var missingRatio = clamp(1 - target.hp / Math.max(1, target.maxHp), 0, 0.8);
        dealt *= 1 - missingRatio * 0.20;
      }
      // 任務十一 Q 蓄力減傷：蓄力中所有傷害 x0.65（-35%），放開立即失效；與被動乘算
      if (target.kongChargingQ) dealt *= 0.65;
    }
    // 任務四十五王者之劍：對 <50% 血敵人 +12%（建築於上方分支不套用）
    if (source && source.kind === "hero" && source.team !== target.team &&
        hasItem(source, "king_sword") && target.maxHp > 0 && preHp / target.maxHp < 0.50)
      dealt *= 1.12;
    // 任務三十六神聖法典：每 100 法強 +0.5% 造成傷（上限 3.5%）
    if (source && source.kind === "hero" && hasItem(source, "holy_codex"))
      dealt *= 1 + Math.min(0.035, heroStats(source).ap / 100 * 0.005);
    // 物防鞋：物理普攻傷害 -10%（任務三十七）
    if (type === "phys" && opts.basic && hasItem(target, "armor_boots")) dealt *= 0.90;
    // 任務三十六穿透順序：先百分比、後固定（effectiveReduction）
    dealt *= 1 - effectiveReduction(target, source, type);
    // 任務三十四希克煙霧隱匿：煙霧內減傷 12%（真實傷害/泉水雷射除外）
    if (type !== "true" && !opts.fountain && sheikInSmoke(target)) dealt *= 0.88;
    // 任務三十六神聖法典：每 100 法強 +0.5% 減傷（上限 3.5%）
    if (hasItem(target, "holy_codex"))
      dealt *= 1 - Math.min(0.035, heroStats(target).ap / 100 * 0.005);
  } else if ((target.kind === "minion" || target.kind === "monster") &&
      source && source.kind === "hero" && source.team !== target.team &&
      hasItem(source, "king_sword") && target.maxHp > 0 && preHp / target.maxHp < 0.50) {
    dealt *= 1.12;   // 任務四十五王者之劍對小兵/野怪亦生效（僅建築除外）
    if (target.kind === "monster") dealt *= 1 - (type === "magic" ? 0.05 : 0.12);
  } else if (target.kind === "monster") {
    dealt *= 1 - (type === "magic" ? 0.05 : 0.12);
  }
  // 任務二十六：護盾吸收泛化至小兵/野怪（碧姬 E 群盾）；泉水雷射穿護盾不變。
  // 先捕捉奇諾比奧盾狀態供中毒反傷判定（護盾全吸收仍算命中）
  var toadShieldActive = (target.shield || 0) > 0 && G.time < (target.toadShieldUntil || 0);
  var mageBacklashActive = target.kind === "hero" && target.archetype === "mage" &&
    G.time < (target.mageEShieldUntil || 0) && (target.shield || 0) > 0;
  var dealtBeforeShield = dealt;
  // 任務三十六魔法護盾（御魔斬/仙靈吊綴）僅吸收魔法傷害，先於通用護盾
  if (!opts.pierceShield && type === "magic" && target.kind === "hero" &&
      target.magicShield > 0 && G.time < (target.magicShieldUntil || 0)) {
    var mAbsorbed = Math.min(target.magicShield, dealt);
    target.magicShield -= mAbsorbed; dealt -= mAbsorbed;
  }
  if (!opts.pierceShield && target.shield > 0 && G.time < target.shieldUntil) {
    var absorbed = Math.min(target.shield, dealt);
    target.shield -= absorbed; dealt -= absorbed;
  }
  // 任務三十六致命保命：死神鐮刀優先（1s 無敵保底 1HP、冷卻 120s），
  // 其次涅槃（2s 復活吟唱含 1s 停滯、45% 血復活、冷卻 150s、整局限 2 次）；
  // 泉水雷射致命不觸發（保留泉水防區致命性）
  if (target.kind === "hero" && !opts.fountain && dealt > 0 && target.hp - dealt <= 0) {
    if (hasItem(target, "death_scythe") && G.time >= (target.deathScytheCdUntil || 0)) {
      dealt = Math.max(0, target.hp - 1);
      target.deathScytheCdUntil = G.time + 120;
      target.itemInvincibleUntil = G.time + 1.0;
      clearDotEffects(target);
      grantItemSpeed(target, 0.15, 1.0);
      addParticles(target.x, target.y - 12, 30, "#c084fc", 240, 0.6, 5);
      addText(target.x, target.y, "💀 死神保命", "#d8b4fe", true);
    } else if (hasItem(target, "nirvana") && G.time >= (target.nirvanaCdUntil || 0) &&
        (target.reviveCount || 0) < 2) {
      dealt = Math.max(0, target.hp - 1);
      target.reviveCount = (target.reviveCount || 0) + 1;   // 跨死亡保留不清零
      target.nirvanaCdUntil = G.time + 150;
      target.nirvanaUntil = G.time + 2.0;
      target.nirvanaStasisUntil = G.time + 1.0;
      target.stunUntil = 0; target.stunDur = 0; target.stunLabel = ""; target.slowUntil = 0; target.sleepUntil = 0; target.sleepDur = 0;
      clearDotEffects(target); target.healCutUntil = 0;
      interruptRecall(target); interruptPeachChannel(target); interruptSamusBeam(target);
      if (target.kongChargingQ) { target.kongChargingQ = false; kongStartCooldown(target); }
      if (target.samusChargingQ) interruptSamusCharge(target);
      addParticles(target.x, target.y - 12, 34, "#f9a8d4", 220, 0.8, 5);
      addText(target.x, target.y, "🪷 涅槃復活中", "#fbcfe8", true);
    }
  }
  target.hp -= dealt;
  // 任務三十六脫戰計時：敵方傷害進出皆刷新 lastCombatAt（仙靈/長生判定）
  if (amount > 0 && source && source.team && target.team && source.team !== target.team) {
    if (source.kind === "hero") source.lastCombatAt = G.time;
    if (target.kind === "hero") target.lastCombatAt = G.time;
  }
  target.flash = 0.085;
  target.flashCrit = !!opts.crit;
  if (dealt > 0 && !opts.isDot && !opts.onHit && source && source.kind === "hero") {
    if (opts.crit) {
      addParticles(target.x, target.y - 10, 7, "#fbbf24", 195, 0.34, 4.2, "spark");
      addParticles(target.x, target.y - 10, 3, "#fff7ed", 145, 0.26, 3.2, "square");
      if (source.isPlayer && target.kind === "hero" && !reducedMotion)
        G.cam.shake = Math.max(G.cam.shake, 2.4);
    } else if (opts.skill) {
      addParticles(target.x, target.y - 10, 5, heroAccentColor(source), 165, 0.32, 3.8, "square");
    }
    if (opts.isUlt && target.kind === "hero" && !reducedMotion && dist(target, G.player) < 760)
      G.cam.shake = Math.max(G.cam.shake, 4.5);
  }
  // 任務二十六睡眠驚醒：受下一次 dealt>0（護盾全吸收 dealt=0 不醒）立即醒
  if (dealt > 0 && isSleeping(target)) {
    target.sleepUntil = 0; target.sleepDur = 0;
    addText(target.x, target.y, "😴 驚醒", "#a5b4fc", true);
  }
  /* 任務二十六中毒反傷：目標奇諾比奧盾存續（shield>0 且未到期）受敵方
     英雄/小兵/野怪傷害（非塔/主堡/泉水、非毒傷自身 isDot，避免遞迴）時，
     攻擊者中毒 2s（dps=toadDps、source=盾主，刷新不疊層、tick 排程延續） */
  if (toadShieldActive && amount > 0 && !opts.isDot && source && source !== target &&
      (source.kind === "hero" || source.kind === "minion" || source.kind === "monster") &&
      source.team !== target.team && source.alive) {
    var wasPoisoned = G.time < (source.poisonUntil || 0);
    source.poisonUntil = G.time + 2.0;
    source.poisonDps = target.toadDps || 0;
    source.poisonSource = target.toadOwner || null;
    if (!wasPoisoned || !source.poisonTickAt || source.poisonTickAt <= G.time)
      source.poisonTickAt = G.time + 0.5;
    addParticles(source.x, source.y - 14, 8, "#a3e635", 110, 0.4, 4);
  }
  // 任務二十四：任何敵方來源 damage amount>0 中斷回城（含小兵/英雄/塔/主堡/
  // 野怪/泉水，護盾全吸收亦算命中）；恢復僅受敵方英雄/塔/主堡/泉水傷中斷，
  // 小兵與野怪不中斷。amount 以進 damage 的原始值判定（dealt 可能被護盾吸收至 0）。
  if (target.kind === "hero" && amount > 0 && source && source.team &&
      source.team !== target.team) {
    interruptRecall(target);
    if (source.kind === "hero" || source.kind === "tower" ||
        source.kind === "nexus" || source.kind === "fountain") {
      target.recoveryUntil = 0; target.recoveryMpRate = 0;
    }
  }
  // 任務二十四：任何敵方來源 damage amount>0 中斷回城（含小兵/英雄/塔/主堡/
  // 野怪/泉水，護盾全吸收亦算命中）；恢復僅受敵方英雄/塔/主堡/泉水傷中斷，
  // 小兵與野怪不中斷。amount 以進 damage 的原始值判定（dealt 可能被護盾吸收至 0）。
  if (target.kind === "hero" && amount > 0 && source && source.team &&
      source.team !== target.team) {
    interruptRecall(target);
    if (source.kind === "hero" || source.kind === "tower" ||
        source.kind === "nexus" || source.kind === "fountain") {
      target.recoveryUntil = 0; target.recoveryMpRate = 0;
    }
  }
  if (target.kind === "hero") {
    target.lastDamagedAt = G.time;
    if (source && source.kind === "hero" && source.team !== target.team && (amount > 0 || dealt > 0)) {
      target.lastHeroDamagedAt = G.time;
      target.lastDamageHero = source;
      target.lastDamageHeroId = source.heroId || (source.team + ":" + source.archetype);
      target.lastDamageTeam = source.team;
      target.lastDamageAt = G.time;
    }
  }
  if (target.kind === "monster" && source && source.kind === "hero") { target.aggro = source; target.leashOutTimer = 0; }
  if (source && source.kind === "hero") {
    source.dmgDealt += dealt;
    // 任務二十：泉水禁療期間吸血/法吸無效（fountainHealCutUntil）
    if (opts.lifesteal && source.lifesteal > 0 && source.alive &&
        G.time >= (source.fountainHealCutUntil || 0))
      source.hp = Math.min(source.maxHp, source.hp + dealt * source.lifesteal);
    if (opts.skill && source.spellVamp > 0 && source.alive && target.kind !== "tower" && target.kind !== "nexus" &&
        G.time >= (source.fountainHealCutUntil || 0))
      source.hp = Math.min(source.maxHp, source.hp + dealt * source.spellVamp);
  }
  // 任務六十八莉安格被動秘法蓄積：技能命中敵方英雄永久 +2 AP（同發技能同目標最多 1 次）
  if (opts.skill && !opts.isDot && !opts.onHit && source && source.kind === "hero" &&
      source.archetype === "mage" && target.kind === "hero" && source.team !== target.team) {
    if (!source._mageCreditedCasts) source._mageCreditedCasts = {};
    var mCid = opts.castId || (G.tick || Math.round(G.time * 30));
    var mKey = mCid + ":" + sheikUidOf(target);
    if (!source._mageCreditedCasts[mKey]) {
      source._mageCreditedCasts[mKey] = true;
      lianggeGrantAp(source, 2);
    }
  }
  // 布里克被動能量力場（任務六十七）：生命 <30% 時（冷卻 35s）自動獲得 100 + 18% maxHp 護盾（3.5s）
  if (target.kind === "hero" && target.alive && target.archetype === "tank" &&
      target.hp > 0 && target.hp / Math.max(1, target.maxHp) < 0.30 &&
      G.time >= (target.tankPassiveCdUntil || 0)) {
    target.tankPassiveCdUntil = G.time + 35;
    addShield(target, Math.round(100 + target.maxHp * 0.18), 3.5, target);
    addParticles(target.x, target.y - 12, 18, "#38bdf8", 180, 0.5, 4.5);
    addText(target.x, target.y, "⚡ 能量力場", "#7dd3fc", true);
  }
  // 塔仇恨：英雄在塔下打敵方英雄，塔轉火
  // v1.1-d：僅在「技能實際命中敵方單位／造成傷害」時觸發草叢暴露（普攻、空放技能、自身強化、蓄力與未命中位移皆不暴露）
  if (source && source.kind === "hero" && opts && (opts.skill || opts.isUlt) && !opts.isDot && !opts.basic && target && target.team !== source.team) {
    if (typeof markActionReveal === "function") markActionReveal(source, typeof BUSH_REVEAL_DUR === "number" ? BUSH_REVEAL_DUR : 1.5);
  }
  if (source && source.kind === "hero" && target.kind === "hero" && source.team !== target.team) {
    G.structures.forEach(function (s) {
      // 任務十二：主堡同塔仇恨——在主堡下打其隊友，主堡轉火（射程+30 內）
      if (s.alive && s.team === target.team &&
          dist(s, source) <= structureRange(s) + 30) {   // 任務二十一：統一射程+30（塔 340 / 主堡 325）
        s.aggroHero = source; s.aggroUntil = G.time + 3;
      }
    });
    // 附近小兵保護自家英雄（需可見才建立仇恨）
    G.minions.forEach(function (m) {
      if (m.alive && m.team === target.team && dist(m, source) < 320 &&
          (typeof canTeamSee !== "function" || canTeamSee(m.team, source))) {
        m.aggroTarget = source; m.aggroUntil = G.time + 2.2;
      }
    });
  }
  // 任務二十四：小兵打英雄（我方與敵方皆）不跳傷害數字，畫面保持乾淨；
  // 玩家打小兵、英雄互打、塔/主堡/野怪/泉水打英雄維持顯示
  var hideMinionDmgText = source && source.kind === "minion" && target.kind === "hero";
  var shownDmg = dealtBeforeShield > 0 ? Math.max(1, Math.round(dealtBeforeShield)) : 0;
  if (shownDmg > 0 && !opts.isDot && !hideMinionDmgText && (!G.training || G.train.showDmg) &&
      ((source && source.isPlayer) || target.isPlayer || opts.fountain || target.kind === "tower" || target.kind === "nexus" || target.kind === "monster")) {
    var dmgCol = type === "phys"
      ? (opts.crit ? "#ff4d4f" : (target.isPlayer ? "#ff6b7a" : "#f87171"))
      : (type === "magic"
          ? (opts.crit ? "#38bdf8" : (target.isPlayer ? "#7dd3fc" : "#60a5fa"))
          : "#ffffff");
    addText(target.x, target.y, (opts.crit ? "暴擊 " : "") + shownDmg,
      dmgCol, opts.skill || opts.crit || type === "true");
  }
  if (opts.towerStacks >= 2 && target.isPlayer)
    addText(target.x, target.y - 26, "被塔鎖定", "#ff465e", true);   // 任務十七：無倍率數字
  // 任務三十二火狐被動：普攻（含 Q 三連每一發）命中敵方單位觸發光速連攜
  // （護盾全吸收亦算命中；onHit 附傷不重複觸發，內建冷卻/視窗在 helper 把關）
  if (opts.basic && !opts.onHit) foxBasicHitPassive(source, target);
  // 任務三十三希克被動：普攻命中帶印記敵方單位引爆（建築無印記自動跳過；
  // 主傷害擊殺目標時印記已由 killUnit 清除，不引爆）
  if (opts.basic && !opts.onHit && source && source.kind === "hero" &&
      source.archetype === "sheik" && target.alive && target.team !== source.team)
    sheikDetonate(source, target, { consume: 1, mul: 1.0, fullBonus: false });
  /* 任務二十八薩姆斯強化普攻：命中敵方單位（英雄/小兵/野怪/建築）消耗，
     附加 20+0.25ap 魔法傷害（onHit 防遞迴）；非建築目標縮短 Q 冷卻 0.8s，
     建築不減。主傷害已結算（護盾全吸收亦算命中），目標被主傷害擊殺仍消耗。 */
  if (opts.basic && !opts.onHit && source && source.kind === "hero" &&
      source.archetype === "samus" && source.samusEmpoweredAtk &&
      G.time < (source.samusEmpoweredUntil || 0) &&
      target.team !== source.team) {
    source.samusEmpoweredAtk = false; source.samusEmpoweredUntil = 0;
    var isBuilding = target.kind === "tower" || target.kind === "nexus";
    if (!isBuilding) source.cds.q = Math.max(0, source.cds.q - 0.8);
    addParticles(target.x, target.y - 14, 12, "#38bdf8", 190, 0.4, 4.5);
    if (target.alive)
      damage(target, 20 + 0.25 * heroStats(source).ap, source,
        { dmgType: "magic", onHit: true });
  }
  /* ===== 任務三十六裝備命中被動（附傷 onHit/持續傷 isDot 不重複觸發） ===== */
  if (source && source.kind === "hero" && source.alive && target.team !== source.team &&
      amount > 0 && !opts.onHit && !opts.isDot) {
    var srcStats = heroStats(source);
    // 拘魂刀/拘魂錄重傷：普攻或技能命中敵方英雄 -40% 回復 3s（共用刷新不疊）
    if (target.kind === "hero" && (opts.basic || opts.skill) &&
        (hasItem(source, "soul_blade") || hasItem(source, "soul_record")))
      target.healCutUntil = G.time + 3;
    if (opts.skill) {
      // 寒心：技能命中英雄 20% 減速 1.5s、小兵/野怪減半（任務三十七）（刷新不疊、取較強緩速）
      if (hasItem(source, "frostheart") && target.kind !== "tower" && target.kind !== "nexus")
        applySlow(target, target.kind === "hero" ? 0.20 : 0.10, 1.5);
      // 惡魔的微笑（任務四十三）：技能命中英雄 3s 灼燒（每秒 10+0.045AP、刷新不疊）
      if (hasItem(source, "demon_smile") && target.kind === "hero" && target.alive) {
        var wasBurning = G.time < (target.demonBurnUntil || 0);
        target.demonBurnUntil = G.time + 3.0;
        target.demonBurnDps = 10 + 0.045 * srcStats.ap;
        target.demonBurnSource = source;
        if (!wasBurning || !target.demonBurnTickAt || target.demonBurnTickAt <= G.time)
          target.demonBurnTickAt = G.time + 0.5;
        addParticles(target.x, target.y - 14, 8, "#f97316", 130, 0.4, 4);
      }
      // 爆裂法杖：技能命中敵方單位於目標周圍 85 爆炸（內建 5s，含目標本身）
      if (hasItem(source, "burst_staff") && target.kind !== "tower" && target.kind !== "nexus" &&
          G.time >= (source.burstCdUntil || 0)) {
        source.burstCdUntil = G.time + 5.0;
        var burstX = target.x, burstY = target.y;
        var burstDmg = 35 + 0.18 * srcStats.ap;   // 任務四十三爆裂法杖下修
        G.aoes.push({ kind: "ring", x: burstX, y: burstY, r: 85, t: 0, dur: 0.35, team: source.team });
        addParticles(burstX, burstY - 10, 18, "#fb923c", 240, 0.45, 5);
        enemyUnitsOf(source.team).forEach(function (u) {
          if (u.alive && distXY(burstX, burstY, u.x, u.y) <= 85 + u.r * 0.5)
            damage(u, burstDmg, source, { dmgType: "magic", onHit: true, itemProc: true });
        });
      }
    }
    if (opts.basic) {
      // 炎怒之錘：普攻命中疊攻速（5 層 +30%、2s 刷新）
      if (hasItem(source, "fury_hammer")) {
        if (G.time >= (source.furyUntil || 0)) source.furyStacks = 0;
        source.furyStacks = Math.min(5, (source.furyStacks || 0) + 1);
        source.furyUntil = G.time + 2.0;
      }
      // 聖劍暴擊加速 +12%/1.2s；颶風雙刀暴擊韌性 25%/2s
      if (opts.crit && hasItem(source, "holy_sword")) grantItemSpeed(source, 0.12, 1.2);
      if (opts.crit && hasItem(source, "hurricane")) source.tenacityUntil = G.time + 2.0;
      // 任務五十三紅 Buff：普攻命中附帶 20% 緩速（1.5 秒）＋ 2 秒真實傷害灼燒
      if (G.time < (source.redBuffUntil || 0) && target.alive &&
          target.kind !== "tower" && target.kind !== "nexus" && !opts.onHit && !opts.isDot) {
        applySlow(target, 0.20, 1.5);
        target.redBurnUntil = G.time + 2.0;
        target.redBurnDps = 12 + (source.level || 1) * 2.2;
        target.redBurnSource = source;
        if (!target.redBurnTickAt || target.redBurnTickAt < G.time) target.redBurnTickAt = G.time + 0.5;
      }
      if (target.alive && target.kind !== "tower" && target.kind !== "nexus") {
        // 龍骨劍：普攻附當前生命 2.5% 物理（任務四十五）（內建 0.3s、小兵/野怪上限 80）
        if (hasItem(source, "dragon_sword") && G.time >= (source.dragonCdUntil || 0)) {
          source.dragonCdUntil = G.time + 0.3;
          var dragonDmg = preHp * 0.025;
          if (target.kind === "minion" || target.kind === "monster")
            dragonDmg = Math.min(80, dragonDmg);
          damage(target, dragonDmg, source, { dmgType: "phys", onHit: true, itemProc: true });
        }
        // 全能武器：放技後下次普攻額外 0.36AD 物理（任務四十五）（內建 1.5s）
        if (target.alive && hasItem(source, "omni_weapon") && source.omniArmed) {
          source.omniArmed = false;
          source.omniCdUntil = G.time + 1.5;
          addParticles(target.x, target.y - 14, 12, "#67e8f9", 200, 0.4, 4.5);
          damage(target, 0.36 * srcStats.ad, source, { dmgType: "phys", onHit: true, itemProc: true });
        }
        // 晨星之弓：僅遠程（baseRange>=150）普攻附 12 物理（任務四十五 18->12）
        if (target.alive && hasItem(source, "morning_bow") &&
            ARCHETYPES[source.archetype] && ARCHETYPES[source.archetype].range >= 150)
          damage(target, 12, source, { dmgType: "phys", onHit: true, itemProc: true });
      }
    }
  }
  // 護衛軍戰盾：受普攻物理傷使攻擊者攻速 -25%/2s（英雄/小兵/野怪皆套用）
  if (target.kind === "hero" && hasItem(target, "guard_shield") && opts.basic &&
      type === "phys" && amount > 0 && source && source.alive &&
      source.team !== target.team && !opts.onHit)
    source.atkSpdDownUntil = G.time + 2.0;
  // 反甲：受物理傷 4% 真傷反彈（任務三十七），僅攻擊者為英雄（reflect 旗標防遞迴）
  if (target.kind === "hero" && hasItem(target, "thornmail") && type === "phys" &&
      dealtBeforeShield > 0 && source && source.kind === "hero" && source.alive &&
      source.team !== target.team && !opts.reflect)
    damage(source, dealtBeforeShield * 0.04, target,
      { dmgType: "true", onHit: true, reflect: true });
  // 任務六十五火狐 E 反射罩：開啟期間受到傷害反彈 6%~10% 魔法傷害給攻擊者（任務六十七：不反傷防禦塔與主堡）
  if (target.kind === "hero" && target.archetype === "fox" && G.time < (target.foxShieldUntil || 0) &&
      (target.foxReflectPct || 0) > 0 && dealtBeforeShield > 0 && source && source.alive &&
      source.kind !== "tower" && source.kind !== "nexus" &&
      source.team !== target.team && !opts.reflect && !opts.fountain) {
    damage(source, dealtBeforeShield * target.foxReflectPct, target,
      { dmgType: "magic", onHit: true, reflect: true });
    addParticles(source.x, source.y - 10, 5, "#38bdf8", 130, 0.3, 3.5);
  }
  // 御魔斬：生命低於 40% 獲魔法盾 160+0.70AD/3s（任務三十七）（冷卻 75s）
  if (target.kind === "hero" && target.alive && hasItem(target, "demon_slash") &&
      target.hp > 0 && target.hp < target.maxHp * 0.40 &&
      G.time >= (target.demonSlashCdUntil || 0)) {
    target.demonSlashCdUntil = G.time + 75;
    addMagicShield(target, 160 + 0.70 * heroStats(target).ad, 3.0);
    addParticles(target.x, target.y - 12, 20, "#a78bfa", 190, 0.5, 4.5);
    addText(target.x, target.y, "🛡️ 御魔護盾", "#c4b5fd", true);
  }
  // 任務六十六影刃 E 靈魂解放：記錄對敵方英雄造成的傷害
  if (dealt > 0 && target.kind === "hero" && source && source.kind === "hero" &&
      source.archetype === "assassin" && source.yoneE && source.team !== target.team &&
      !opts.yoneEPop && !opts.reflect) {
    var yuid = sheikUidOf(target);
    if (!source.yoneE.marks[yuid]) source.yoneE.marks[yuid] = { target: target, stored: 0 };
    source.yoneE.marks[yuid].target = target;
    source.yoneE.marks[yuid].stored += dealt;
  }
  if (mageBacklashActive && (target.shield || 0) <= 0.01 && !opts.mageBacklash) {
    target.mageEShieldUntil = 0;
    var blDmg = target.mageEBacklashDmg || 0;
    if (blDmg > 0) {
      enemyUnitsOf(target.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        if (dist(target, u) <= 155 + u.r * 0.5) {
          damage(u, blDmg, target, { skill: true, dmgType: "magic", mageBacklash: true, castId: target.mageECastId });
          if (u.alive) applySlow(u, 0.20, 1.2);
          addParticles(u.x, u.y - 10, 10, "#e879f9", 180, 0.4, 4);
        }
      });
      G.aoes.push({ kind: "ring", x: target.x, y: target.y, r: 155, t: 0, dur: 0.42, team: target.team });
      addParticles(target.x, target.y - 8, 26, "#e879f9", 240, 0.5, 5);
      sfx("boom");
      if (target.isPlayer) addText(target.x, target.y - 14, "💥 秘能反噬", "#f0abfc", true);
    }
  }
  if (target.hp <= 0 && target.alive) killUnit(target, source, opts);
  return dealt;
}
function killUnit(target, source, opts) {
  if (!target.alive) return;
  target.hp = 0; target.alive = false;
  // 任務三十三：目標死亡清除其身上的影針印記（雙方希克皆清）
  if (target._sheikUid) G.heroes.forEach(function (hh) {
    if (hh.sheikMarks) delete hh.sheikMarks[target._sheikUid];
  });
  if (target.kind === "minion" || target.kind === "monster") {
    target.sleepUntil = 0; target.sleepDur = 0; target.stunDur = 0; target.stunLabel = ""; target.revealUntil = 0; target.poisonUntil = 0; target.poisonDps = 0;
    target.shield = 0; target.toadShieldUntil = 0; target.toadOwner = null; target.toadDps = 0;
  }
  var col = TEAM[target.team].main;
  addParticles(target.x, target.y, target.kind === "hero" ? 42 : 18, col, 210, 0.8, 5);

  if (target.kind === "monster") {
    if (target.isEpic && typeof onEpicMonsterKilled === "function") {
      onEpicMonsterKilled(target, source);
    } else {
      target.aggro = null;
      target.respawns++;
      target.respawnAt = G.time + (target.respawnDur || BUFF_RESPAWN);
      var pCol = target.campType === "red" ? "#ef4444" : (target.campType === "small" ? "#4ade80" : "#60a5fa");
      var pCol2 = target.campType === "red" ? "#fed7aa" : (target.campType === "small" ? "#bbf7d0" : "#dbeafe");
      addParticles(target.x, target.y, target.campType === "small" ? 28 : 55, pCol, 280, 0.9, 5.5);
      addParticles(target.x, target.y, target.campType === "small" ? 14 : 28, pCol2, 190, 0.75, 4.5);
      if (source && source.kind === "hero") {
        gainGold(source, target.goldValue || 130, target);
        gainXp(source, target.xpValue || 145);
        var localTeamM = (G.player && G.player.team) ? G.player.team : "blue";
        var srcVisM = source.isPlayer || typeof canTeamSee !== "function" || canTeamSee(localTeamM, source);
        if (target.buffType === "blue") {
          source.blueBuffUntil = G.time + BUFF_DURATION;
          if (srcVisM) addText(source.x, source.y, "🔵 藍 buff", "#7dd3fc", true);
          if (source.isPlayer) {
            feed("你獲得藍 buff（" + BUFF_DURATION + " 秒）");
            sfx("level");
          }
        } else if (target.buffType === "red") {
          source.redBuffUntil = G.time + BUFF_DURATION;
          if (srcVisM) addText(source.x, source.y, "🔴 紅 buff", "#fca5a5", true);
          if (source.isPlayer) {
            feed("你獲得紅 buff（" + BUFF_DURATION + " 秒）");
            sfx("level");
          }
        }
        var flatHeal = target.healFlat || 0;
        if (flatHeal > 0 && source.alive) {
          var healed = healHero(source, flatHeal, source, { silent: true });
          if (healed > 0 && srcVisM) addText(source.x, source.y - 18, "💚 +" + Math.round(healed), "#86efac");
          if (srcVisM) addParticles(source.x, source.y - 10, 14, "#4ade80", 140, 0.45, 4);
        }
      }
    }
  } else if (target.kind === "minion") {
    // 經驗：附近敵方英雄
    G.heroes.forEach(function (h) {
      if (h.alive && h.team !== target.team && dist(h, target) < 560) gainXp(h, target.xpValue);
    });
    if (source && source.kind === "hero" && source.team !== target.team) {
      gainGold(source, target.goldValue, target);
    }
  } else if (target.kind === "hero") {
    target.deaths++;
    var killerTeam = enemyOf(target.team);
    G.kills[killerTeam]++;
    // 訓練場快速復活（約 1.5 秒）；一般對戰隨等級與 3 分鐘後時間曲線拉長
    var timeRamp = Math.max(0, (G.time - RESPAWN_TIME_RAMP_START) / 60) * RESPAWN_PER_MIN_AFTER;
    target.respawn = G.training ? 1.5
      : Math.min(RESPAWN_MAX, RESPAWN_BASE + target.level * RESPAWN_PER_LV + timeRamp);
    target.shield = 0;
    // 任務十：死亡清除森喜鋼蓄力/強化/霸體/前搖/發射器狀態（強化不跨死亡保留）
    // 任務十七：蓄力中死亡視同結束蓄力，寫入 Q 冷卻（不賦予強化普攻）
    var kongWasCharging = !!target.kongChargingQ;
    target.kongChargingQ = false; target.kongChargeTime = 0; target.kongHoldTime = 0;
    target.kongChargedAtkReady = false; target.kongChargeRatio = 0;
    target.kongSuperArmorUntil = 0; target.kongSuperArmorDur = 0; target.kongWindup = null; target.kongLaunch = null;
    target.kongFullNotified = false;
    if (kongWasCharging) kongStartCooldown(target);
    if (target.yoneE && typeof yoneEReturn === "function") yoneEReturn(target, true);
    resetPassiveState(target);   // 任務十一：死亡清被動層數/窗口/冷卻（任務二十六含碧姬被動）
    target.peachChannelR = null; target.peachDash = null;   // 任務二十六：死亡中斷碧姬吟唱/衝刺
    // 任務二十八：死亡中斷薩姆斯雷射/蓄能（蓄能中死亡視同結束蓄能、寫入 Q 冷卻，不發射）
    var samusWasCharging = !!target.samusChargingQ;
    target.samusBeam = null;
    target.samusChargingQ = false; target.samusChargeTime = 0; target.samusHoldTime = 0;
    target.samusChargeAngle = null; target.samusFullNotified = false;
    if (samusWasCharging) samusStartCooldown(target);
    if (target.ai) target.ai.samusReleaseAt = 0;   // 任務二十九：死亡清 AI 蓄能放開排程
    target.sleepUntil = 0; target.sleepDur = 0; target.stunDur = 0; target.stunLabel = ""; target.revealUntil = 0; target.poisonUntil = 0; target.poisonDps = 0;
    target.toadShieldUntil = 0; target.toadOwner = null; target.toadDps = 0;
    target.sheikArmorShredUntil = 0; target.sheikArmorShredPct = 0;
    target.meleeRWindup = null; target.yoneRWindup = null;
    target.brickEWindup = null; target.brickRChannel = null; target.brickHookActive = false;
    target.castLockTimer = 0; target.castLockTotal = 0;
    target.attackLockUntil = 0; target.attackLockDur = 0;
    clearAtkChase(target);
    target.recallActive = false; target.recallTimer = 0;   // 任務二十四：死亡清回城/恢復，utilCds 不重置
    target.recoveryUntil = 0; target.recoveryRate = 0; target.recoveryMpRate = 0;
    target.recallActive = false; target.recallTimer = 0;   // 任務二十四：死亡清回城/恢復，utilCds 不重置
    target.recoveryUntil = 0; target.recoveryRate = 0; target.recoveryMpRate = 0;
    var killer = (source && source.kind === "hero" && source.team !== target.team) ? source : null;
    var creditWin = (typeof KILL_CREDIT_WINDOW === "number") ? KILL_CREDIT_WINDOW : 7.0;
    if (!killer && target.lastDamageTeam && target.lastDamageTeam !== target.team &&
        (G.time - (target.lastDamageAt || -99)) <= creditWin) {
      var candK = target.lastDamageHero;
      if (candK && candK.kind === "hero" && candK.team === target.lastDamageTeam &&
          G.heroes && G.heroes.indexOf(candK) !== -1) {
        killer = candK;
      } else if (target.lastDamageHeroId && G.heroes) {
        for (var ki = 0; ki < G.heroes.length; ki++) {
          var kh = G.heroes[ki];
          if (kh && kh.team === target.lastDamageTeam && kh.heroId === target.lastDamageHeroId) {
            killer = kh;
            break;
          }
        }
      }
    }
    target.lastDamageHero = null;
    target.lastDamageHeroId = null;
    target.lastDamageTeam = null;
    target.lastDamageAt = -99;
    // 藍／紅 buff 規則：死亡時轉移給擊殺者（剩餘時間照算），無擊殺者則消失
    if (G.time < target.blueBuffUntil) {
      if (killer && killer.alive) {
        killer.blueBuffUntil = Math.max(killer.blueBuffUntil, target.blueBuffUntil);
        addText(killer.x, killer.y, "🔵 藍 buff 轉移！", "#7dd3fc", true);
        feed("藍 buff 從 " + target.name + " 轉移到 " + killer.name);
      }
      target.blueBuffUntil = 0;
    }
    if (G.time < (target.redBuffUntil || 0)) {
      if (killer && killer.alive) {
        killer.redBuffUntil = Math.max(killer.redBuffUntil || 0, target.redBuffUntil);
        addText(killer.x, killer.y - 18, "🔴 紅 buff 奪取！", "#fca5a5", true);
        feed("紅 buff 從 " + target.name + " 轉移到 " + killer.name);
      }
      target.redBuffUntil = 0;
    }
    clearDotEffects(target);
    target.epicBuffUntil = 0;
    if (killer) {
      killer.kills++; gainGold(killer, 280, target); gainXp(killer, 190);
      if (killer.archetype === "mage") lianggeGrantAp(killer, 5, "✨ 秘法蓄積 +5 AP");
    }
    else {
      var other = G.heroes.filter(function (h) { return h.team === killerTeam; })[0];
      if (other) { gainGold(other, 180, target); gainXp(other, 140); }
    }
    // 任務六 / v1.1-a：傳說風格擊殺播報（雙圓頭像＋橫幅＋斜向紅斬擊；kill feed 保留）
    var prevStreak = target.streak || 0;
    target.streak = 0;
    var isFirstBlood = !G.firstBlood;
    if (isFirstBlood) G.firstBlood = true;
    var vArchObj = ARCHETYPES[target.archetype];
    var vShortName = (typeof getHeroDisplayName === "function")
      ? getHeroDisplayName(target, true)
      : ((typeof shortHeroName === "function" && vArchObj) ? shortHeroName(vArchObj) : target.name);
    var localTeamKB = (G.player && G.player.team) ? G.player.team : "blue";
    if (!killer) {
      // 非英雄擊殺（防禦塔/主堡/泉水/小兵/野怪/史詩巨龍）：統一橫幅處決播報
      var execName = source ? (source.name || TEAM[source.team].name + "小兵") : "戰場";
      var execIcon = "💀";
      var execBadge = null;
      if (source) {
        if (source.kind === "tower") { execIcon = "🗼"; execBadge = "tower"; }
        else if (source.kind === "nexus") { execIcon = "🏛️"; execBadge = "nexus"; }
        else if (source.kind === "monster" && source.isEpic) { execIcon = "🐉"; execBadge = "epic"; }
        else if (source.kind === "monster") { execIcon = "🐾"; execBadge = "monster"; }
        else if (source.kind === "minion") { execIcon = "⚔️"; execBadge = "minion"; }
        else if (source.name === "泉水") { execIcon = "⛲"; execBadge = "fountain"; }
      }
      var execTeam = (source && source.team) ? source.team : "neutral";
      enqueueKillBanner({
        killerArch: null, killerBadge: execBadge,
        killerTeam: (source && source.isEpic) ? "epic" : execTeam,
        killerIcon: execIcon, killerName: execName,
        victimArch: target.archetype, victimTeam: target.team, victimName: vShortName,
        label: target.isPlayer ? "遭到處決" : "處決", tag: "遭" + execName + "擊殺",
        tone: (source && source.isEpic) ? "epic" : (execTeam === "blue" ? "blue" : (execTeam === "red" ? "red" : "neutral")),
        showSlash: true,
        durMs: 2500
      });
    } else {
      killer.streak = (killer.streak || 0) + 1;
      var kArchObj = ARCHETYPES[killer.archetype];
      var kShortName = (typeof getHeroDisplayName === "function")
        ? getHeroDisplayName(killer, true)
        : ((typeof shortHeroName === "function" && kArchObj) ? shortHeroName(kArchObj) : killer.name);
      var isBlueKiller = killer.team === "blue";
      var kbTag = "";
      if (isFirstBlood) {
        kbTag = "首殺";
      } else if (prevStreak >= 2) {
        kbTag = "終結 " + prevStreak + " 連殺";
      } else if (killer.streak >= 2) {
        kbTag = killer.streak + " 連殺";
      }
      enqueueKillBanner({
        killerArch: killer.archetype, killerTeam: killer.team, killerName: kShortName,
        victimArch: target.archetype, victimTeam: target.team, victimName: vShortName,
        label: target.isPlayer ? "遭到擊殺" : "擊殺", tag: kbTag,
        tone: isBlueKiller ? "blue" : "red",
        showSlash: true,
        durMs: 2500
      });
    }
    feed((killer ? ((typeof getHeroDisplayName === "function") ? getHeroDisplayName(killer, false) : killer.name) : TEAM[killerTeam].name + "方") + " 擊倒了 " + ((typeof getHeroDisplayName === "function") ? getHeroDisplayName(target, false) : target.name));
    sfx("death");
    if (!reducedMotion) G.cam.shake = Math.max(G.cam.shake, 4.5);
  } else if (target.kind === "tower") {
    var localTeamT = (G.player && G.player.team) ? G.player.team : "blue";
    var destroyerTeamT = enemyOf(target.team);
    var tKillerPayload;
    if (source && source.kind === "hero") {
      var tkArch = ARCHETYPES[source.archetype];
      tKillerPayload = {
        killerArch: source.archetype,
        killerBadge: null,
        killerName: (typeof getHeroDisplayName === "function") ? getHeroDisplayName(source, true) : ((typeof shortHeroName === "function" && tkArch) ? shortHeroName(tkArch) : source.name)
      };
    } else {
      tKillerPayload = {
        killerArch: null,
        killerBadge: "team_crest",
        killerName: TEAM[destroyerTeamT].name + "方"
      };
    }
    enqueueKillBanner({
      killerArch: tKillerPayload.killerArch,
      killerBadge: tKillerPayload.killerBadge,
      killerTeam: destroyerTeamT,
      killerName: tKillerPayload.killerName,
      victimArch: null,
      victimBadge: "tower",
      victimTeam: target.team,
      victimName: target.name,
      label: "防禦塔摧毀",
      tag: destroyerTeamT === localTeamT ? ("摧毀敵方" + target.name) : ("我方" + target.name + "失守"),
      tone: destroyerTeamT,
      showSlash: true,
      durMs: 2500
    });
    feed(TEAM[target.team].name + "方" + target.name + "被摧毀");
    var hero = G.heroes.filter(function (h) { return h.team !== target.team; })[0];
    if (hero) { gainGold(hero, 230, target); gainXp(hero, 130); }
    addParticles(target.x, target.y, 28, "#cbd5e1", 280, 0.9, 6.5, "square");
    addParticles(target.x, target.y, 18, col, 240, 0.85, 5.5, "spark");
    sfx("tower");
    if (!reducedMotion) G.cam.shake = Math.max(G.cam.shake, 6.5);
    if (target.order === 1)
      feed(TEAM[enemyOf(target.team)].name + "方兵線獲得攻城兵增援");
    if (G.training) {
      target.respawnAt = G.time + 10;
      feed("🎯 訓練場：" + TEAM[target.team].name + "方" + target.name + "將在 10 秒後重生");
    }
  } else if (target.kind === "nexus") {
    var localTeamN = (G.player && G.player.team) ? G.player.team : "blue";
    var destroyerTeamN = enemyOf(target.team);
    var nKillerPayload;
    if (source && source.kind === "hero") {
      var nkArch = ARCHETYPES[source.archetype];
      nKillerPayload = {
        killerArch: source.archetype,
        killerBadge: null,
        killerName: (typeof getHeroDisplayName === "function") ? getHeroDisplayName(source, true) : ((typeof shortHeroName === "function" && nkArch) ? shortHeroName(nkArch) : source.name)
      };
    } else {
      nKillerPayload = {
        killerArch: null,
        killerBadge: "team_crest",
        killerName: TEAM[destroyerTeamN].name + "方"
      };
    }
    if (G.training) {
      // 訓練場沒有勝負：主堡被推掉後重生，對局繼續
      target.respawnAt = G.time + 8;
      enqueueKillBanner({
        killerArch: nKillerPayload.killerArch,
        killerBadge: nKillerPayload.killerBadge,
        killerTeam: destroyerTeamN,
        killerName: nKillerPayload.killerName,
        victimArch: null,
        victimBadge: "nexus",
        victimTeam: target.team,
        victimName: "主堡",
        label: "主堡摧毀",
        tag: "訓練場 · 8 秒重生",
        tone: destroyerTeamN,
        showSlash: true,
        durMs: 2500
      });
      feed("🎯 訓練場：" + TEAM[target.team].name + "方主堡將在 8 秒後重生");
      addParticles(target.x, target.y, 80, col, 320, 1.1, 7);
      sfx("tower");
    } else {
      enqueueKillBanner({
        killerArch: nKillerPayload.killerArch,
        killerBadge: nKillerPayload.killerBadge,
        killerTeam: destroyerTeamN,
        killerName: nKillerPayload.killerName,
        victimArch: null,
        victimBadge: "nexus",
        victimTeam: target.team,
        victimName: "主堡",
        label: destroyerTeamN === localTeamN ? "主堡告捷" : "主堡淪陷",
        tag: destroyerTeamN === localTeamN ? "敵方主堡已摧毀" : "我方主堡已摧毀",
        tone: destroyerTeamN,
        showSlash: true,
        durMs: 2800
      });
      endGame(destroyerTeamN);
    }
  }
}

function nearestEnemyUnit(unit, maxDist, includeHero) {
  var best = null, bd = maxDist;
  G.minions.forEach(function (m) {
    if (!m.alive || m.team === unit.team) return;
    if (typeof canTeamSee === "function" && !canTeamSee(unit.team, m)) return;
    var d = dist(unit, m);
    if (d < bd) { bd = d; best = m; }
  });
  if (includeHero) G.heroes.forEach(function (h) {
    if (!h.alive || h.team === unit.team || sheikIsStealthed(h)) return;   // 任務三十四：隱匿不可鎖定
    if (typeof canTeamSee === "function" && !canTeamSee(unit.team, h)) return;
    var d = dist(unit, h);
    if (d < bd) { bd = d; best = h; }
  });
  return best;
}
function moveToward(unit, tx, ty, dt, speed) {
  if (unit.kind === "hero" && G && G.time < (unit.nirvanaUntil || 0)) {
    unit.moving = false; return 0;   // 任務三十六涅槃吟唱鎖移動
  }
  var dx = tx - unit.x, dy = ty - unit.y;
  var d = Math.sqrt(dx * dx + dy * dy);
  if (d < 4) { unit.moving = false; return d; }
  unit.facing = Math.atan2(dy, dx);
  var step = Math.min(d, speed * dt);
  unit.x += dx / d * step; unit.y += dy / d * step;
  if (typeof resolveTerrainWalls === "function") resolveTerrainWalls(unit);
  unit.moving = true; unit.walkPhase = (unit.walkPhase || 0) + dt * 9;
  return d;
}
/* ---------- 防禦塔（連續攻擊同一目標，傷害逐發增加） ---------- */
function towerStackMul(t, target) {
  if (!target || t.stackTarget !== target) return 1;
  // 任務二十：對英雄連擊每層 +50%、塔/主堡統一上限 5.0x（第 9 發封頂）；
  // 對小兵維持 +12%/層（上限 5 層），帶兵推塔節奏不動
  if (target.kind === "hero") return Math.min(5.0, 1 + 0.5 * t.stackCount);
  return 1 + 0.12 * Math.min(5, t.stackCount);
}
/* 任務十二：updateTower 納入主堡（NEXUS_RANGE 任務二十一 295、基礎傷害塔 1.10x、連擊上限任務二十 5.0x）；
   鎖定優先序同塔：打己方英雄者（aggroHero）> 小兵 > 英雄，投射物/警告照塔渲染。 */
function updateTower(t, dt) {
  if (!t.alive) return;
  t.atkCd -= dt; t.flash = Math.max(0, t.flash - dt);
  var RANGE = structureRange(t), target = null;

  if (t.aggroHero && t.aggroHero.alive && !isKongFlying(t.aggroHero) && !sheikIsStealthed(t.aggroHero) &&
      (typeof canTeamSee !== "function" || canTeamSee(t.team, t.aggroHero)) &&
      G.time < t.aggroUntil && dist(t, t.aggroHero) <= RANGE + 30) {   // 任務三十四：塔不可鎖定隱匿希克
    target = t.aggroHero;
  } else {
    t.aggroHero = null;
    var bd = RANGE;
    G.minions.forEach(function (m) {
      if (!m.alive || m.team === t.team) return;
      var d = dist(t, m);
      if (d < bd) { bd = d; target = m; }
    });
    if (!target) {
      var foeBd = RANGE + 1;
      G.heroes.forEach(function (h) {
        if (!h.alive || h.team === t.team || isKongFlying(h) || sheikIsStealthed(h)) return;
        var hd = dist(t, h);
        if (hd <= RANGE && hd < foeBd) { foeBd = hd; target = h; }
      });
    }
  }
  t.currentTarget = target;
  if (G.training && !G.train.towerDmg) return;   // 訓練場：塔傷害關閉
  // 疊層重置：沒目標超過 3.2 秒，或目標已死亡
  if ((!target && G.time - t.stackLast > 3.2) ||
      (t.stackTarget && !t.stackTarget.alive)) {
    t.stackTarget = null; t.stackCount = 0;
  }
  // 任務十七：警告文案統一純「被塔鎖定」，不顯示連擊倍率（倍率機制不動）
  if (target && target.isPlayer && t.stackTarget === target && t.stackCount >= 1 &&
      Math.random() < dt * 1.6)
    addText(t.x, t.y - 44, "被塔鎖定", "#ff8fa0");
  if (target && t.atkCd <= 0) {
    t.atkCd = 0.95;
    // 任務二十：英雄連擊 +50%/發、上限 8 層 = 5.0x（塔/主堡統一）；小兵 +12%/發上限 5 層不動
    if (t.stackTarget === target && G.time - t.stackLast < 3.2)
      t.stackCount = Math.min(target.kind === "hero" ? 8 : 5, t.stackCount + 1);
    else { t.stackTarget = target; t.stackCount = 0; }
    t.stackLast = G.time;
    var mul = towerStackMul(t, target);
    // 任務二十/五十九：對英雄基礎傷 x1.25（主堡再 x1.15）；對小兵採用 TOWER_MINION_DMG_MUL（0.56，原 1.3）。
    // 第 3 發起（stacks>=2）對英雄每發額外 round(maxHp*5%) 真傷（無視物防，updateProjectiles 結算）。
    var baseDmg = TOWER_BASE_DMG + G.time / 60 * TOWER_DMG_PER_MIN;
    var dmg = target.kind === "hero"
      ? baseDmg * 1.25 * (t.kind === "nexus" ? 1.15 : 1) * mul
      : baseDmg * (t.kind === "nexus" ? 1.10 : 1) * TOWER_MINION_DMG_MUL * mul;
    G.projectiles.push({ kind: "tower", team: t.team, source: t, target: target,
      x: t.x, y: t.y - 62, speed: 560, dmg: dmg,
      towerTrueDmg: (target.kind === "hero" && t.stackCount >= 2)
        ? Math.round(target.maxHp * 0.05) : 0,
      radius: 9, life: 2.5, color: TEAM[t.team].main, dmgType: "phys",
      towerStacks: t.stackCount });
    beep(t.team === "red" ? 240 : 320, 0.1, "square", 0.02, 160);
  }
}

/* 任務十二泉水致命防禦（獨立於主堡存活）：敵方單位進 FOUNTAIN_ATK_R(145) 內，
   每 0.25s 雷射真實傷害；任務二十上調為 max(320, maxHp*0.165)（每秒 >=66%
   最大生命、無視防禦/減傷、穿護盾）＋命中 0.6s 禁療（治療/吸血無效），
   Lv18 滿裝坦/吸血約 1.5–1.75s 必死。光束特效 + 傷害字，擊殺走處決播報。飛行中猩猩不吃。 */
function updateFountains(dt) {
  if (!G.fountainBeams) G.fountainBeams = [];
  G.fountainTimer = (G.fountainTimer == null ? 0.25 : G.fountainTimer) - dt;
  while (G.fountainTimer <= 0) {
    G.fountainTimer += 0.25;
    ["blue", "red"].forEach(function (team) {
      var f = FOUNTAIN_POS[team];
      G.heroes.concat(G.minions).forEach(function (u) {
        if (!u.alive || u.team === team || isKongFlying(u)) return;
        if (distXY(f.x, f.y, u.x, u.y) > FOUNTAIN_ATK_R) return;
        G.fountainBeams.push({ x1: f.x, y1: f.y - 34, x2: u.x, y2: u.y - 14,
          team: team, t: 0, dur: 0.18 });
        addParticles(u.x, u.y - 14, LOW_FX ? 5 : 10, TEAM[team].light, 190, 0.32, 4);
        if (u.kind === "hero") u.fountainHealCutUntil = G.time + 0.6;   // 任務二十禁療
        damage(u, Math.max(320, (u.maxHp || 0) * 0.165), f,
          { dmgType: "true", fountain: true, pierceShield: true });
      });
    });
  }
}

/* ---------- 野怪：180° 對稱 6 組野區（藍 Buff / 紅 Buff / 小野怪） ---------- */
function updateMonster(mon, dt) {
  if (!mon) return;
  if (mon.isEpic && typeof updateEpicMonster === "function") { updateEpicMonster(mon, dt); return; }
  mon.flash = Math.max(0, mon.flash - dt);
  if (!mon.alive) {
    if (G.time >= mon.respawnAt && G.mode === "playing") {
      var spec = JUNGLE_CAMP_TYPES[mon.campType] || JUNGLE_CAMP_TYPES.blue;
      mon.alive = true;
      mon.x = mon.homeX; mon.y = mon.homeY; mon.aggro = null;
      mon.maxHp = Math.round(spec.hp + mon.respawns * spec.hpPerRespawn + G.time / 60 * spec.hpPerMin);
      mon.hp = mon.maxHp;
      mon.ad = spec.ad + mon.respawns * spec.adPerRespawn;
      mon.poisonUntil = 0; mon.redBurnUntil = 0; mon.slowUntil = 0;
      mon.stunUntil = 0; mon.sleepUntil = 0; mon.leashOutTimer = 0;
      var spCol = mon.campType === "red" ? "#ef4444" : (mon.campType === "small" ? "#4ade80" : "#60a5fa");
      addParticles(mon.x, mon.y, mon.campType === "small" ? 20 : 38, spCol, 220, 0.85, 5.5);
      if (!mon.spawnedOnce) {
        mon.spawnedOnce = true;
      } else if (mon.campType !== "small") {
        feed((mon.campType === "red" ? "🔴 " : "🔵 ") + (mon.side === "blue" ? "藍側" : "紅側") + mon.name + "已重生");
      }
    }
    return;
  }
  mon.atkCd -= dt;
  updatePoison(mon);
  updateRedBurn(mon);
  if (!mon.alive) return;
  if (isStunned(mon) || isSleeping(mon)) { mon.moving = false; return; }
  var target = mon.aggro;
  var leashR = mon.leashRange || JUNGLE_LEASH_RANGE;
  var leashGrace = (typeof JUNGLE_LEASH_GRACE === "number") ? JUNGLE_LEASH_GRACE : 1.1;
  var invalidTarget = !target || !target.alive || isKongFlying(target) || sheikIsStealthed(target);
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
    if (mon.leashOutTimer >= leashGrace) {
      leashBroken = true;
      mon.leashOutTimer = 0;
    } else if (dHomeMon > 12) {
      moveToward(mon, mon.homeX, mon.homeY, dt, 120);
      return;
    }
  } else {
    mon.leashOutTimer = 0;
  }
  if (leashBroken) {
    mon.aggro = null;
    if (dHomeMon > 8) {
      moveToward(mon, mon.homeX, mon.homeY, dt, 185);
    } else mon.moving = false;
    mon.hp = Math.min(mon.maxHp, mon.hp + mon.maxHp * JUNGLE_LEASH_HEAL_RATE * dt);
    return;
  }
  var speed = (mon.speed || 110) * (G.time < mon.slowUntil ? 1 - mon.slowFactor : 1);
  var d = dist(mon, target);
  if (d <= (mon.r || 30) + 32 + target.r) {
    mon.moving = false;
    mon.facing = Math.atan2(target.y - mon.y, target.x - mon.x);
    if (mon.atkCd <= 0) {
      mon.atkCd = (mon.atkCdBase || 1.1) * (G.time < (mon.atkSpdDownUntil || 0) ? 1 / 0.75 : 1) *
        ((target.kind === "hero" && hasItem(target, "paladin_shield") &&
          dist(mon, target) <= 180) ? 1 / 0.80 : 1);
      damage(target, mon.ad, mon, { dmgType: "phys", basic: true });
      var atkCol = mon.campType === "red" ? "#fca5a5" : (mon.campType === "small" ? "#86efac" : "#93c5fd");
      addParticles(target.x, target.y - 10, mon.campType === "small" ? 5 : 9, atkCol, 160, 0.35, 4.5);
      G.aoes.push({ kind: "slash", x: mon.x, y: mon.y, r: (mon.r || 30) + 58, angle: mon.facing, arc: 1.6, t: 0, dur: 0.2, team: "neutral" });
    }
  } else {
    moveToward(mon, target.x, target.y, dt, speed);
  }
}

/* ---------- 英雄戰鬥 ---------- */
function pickAttackTarget(h, aimAngle, targetMode, extraRange) {
  var mode = (targetMode === "minion" || targetMode === "tower") ? targetMode : "auto";
  var extra = (typeof extraRange === "number" && extraRange > 0) ? extraRange : 0;
  var range = heroStats(h).range + extra;
  var foeFountain = (extra > 0 && typeof FOUNTAIN_POS !== "undefined" && FOUNTAIN_POS) ? FOUNTAIN_POS[enemyOf(h.team)] : null;
  var candidates = [];
  G.minions.forEach(function (m) {
    if (m.alive && m.team !== h.team && (typeof canTeamSee !== "function" || canTeamSee(h.team, m))) candidates.push(m);
  });
  if (mode !== "minion") {
    G.heroes.forEach(function (o) {
      if (o.alive && o.team !== h.team && !isKongFlying(o) && !sheikIsStealthed(o) &&
          (typeof canTeamSee !== "function" || canTeamSee(h.team, o))) candidates.push(o);
    });   // 飛行/隱匿/草叢不可見不吃普攻鎖定；補兵鍵不鎖英雄
  }
  (G.monsters || []).forEach(function (mon) {
    if (mon && mon.alive && (typeof canTeamSee !== "function" || canTeamSee(h.team, mon))) candidates.push(mon);
  });
  G.structures.forEach(function (s) {
    if (s.alive && s.team !== h.team && !structureInvulnerable(s)) candidates.push(s);
  });
  var best = null, bestScore = 1e9;
  candidates.forEach(function (c) {
    if (foeFountain && distXY(c.x, c.y, foeFountain.x, foeFountain.y) < FOUNTAIN_BAN_R) return;
    var d = dist(h, c) - c.r;
    var isStruct = c.kind === "tower" || c.kind === "nexus";
    if (d > range) return;
    var ang = safeAngleTo(h, c, (aimAngle !== null && aimAngle !== undefined) ? aimAngle : h.facing);   // 任務二十九：重疊沿瞄準/facing
    var score;
    if (mode === "auto") {
      if (c.kind === "hero") {
        // v1.1-g：普攻範圍內有敵方英雄時永遠優先鎖定英雄
        score = -10000 + d + ((aimAngle !== null && aimAngle !== undefined) ? Math.abs(angDiff(ang, aimAngle)) * 120 : 0);
      } else if (aimAngle !== null && aimAngle !== undefined) {
        var ad = Math.abs(angDiff(ang, aimAngle));
        if (ad > 1.15) return;
        score = ad * 320 + d * 0.55;
      } else {
        score = d - (c.hp < basicDamageOf(h) ? 45 : 0) + (c.kind === "monster" ? 90 : 0);
      }
    } else {
      score = d - (c.kind === "hero" ? 70 : 0) - (c.hp < basicDamageOf(h) ? 45 : 0) +
        (c.kind === "monster" ? 90 : 0);
      if (mode === "minion") {
        if (c.kind === "minion") score -= 10000;
        else if (c.kind === "monster") score -= 5000;
        else if (isStruct) score += 5000;
      } else if (mode === "tower") {
        if (isStruct) score -= 10000;
      }
    }
    if (score < bestScore) { bestScore = score; best = c; }
  });
  return best;
}
/* 任務十三滿蓄重拳擊退：沿指向（猩猩→目標）推 45px，夾制 WORLD 邊界、
   避開建築碰撞圓（s.r+u.r-6，與 updateHeroCommon 碰撞一致）與敵方泉水禁區
   （FOUNTAIN_BAN_R；中立野怪兩邊泉水皆避）；建築/飛行目標不擊退。
   迭代投影後最後再夾一次泉水禁區（禁區優先，杜絕推入泉水）。 */
function kongKnockback(h, u) { knockbackUnit(h, u, 45, null); }
/* 任務二十六泛化擊退：distPx 距離、angle 指定方向（碧姬 W 沿施放方向 100px；
   null 則沿 source->目標方向，森喜鋼滿蓄 45px 不變）。邊界/建築/敵泉水
   禁區保護同原 kongKnockback；建築/飛行目標不擊退；擊退中斷回城與碧姬吟唱。 */
function knockbackUnit(h, u, distPx, angle) {
  if (!u || !u.alive || u.kind === "tower" || u.kind === "nexus" || u.isEpic || isKongFlying(u)) return;
  if (itemInvincible(u)) return;   // 任務三十六死神無敵/涅槃
  if (hasSuperArmor(u)) { notifySuperArmorImmune(u); return; }   // 任務六十六霸體免疫擊退
  var dx = u.x - h.x, dy = u.y - h.y, d = Math.sqrt(dx * dx + dy * dy);
  var safeFacing = (h && typeof h.facing === "number" && isFinite(h.facing)) ? h.facing : 0;   // 任務二十九：重疊沿 facing、非有限值 (1,0)
  var ux = angle != null ? Math.cos(angle) : (d > 0.01 ? dx / d : Math.cos(safeFacing));
  var uy = angle != null ? Math.sin(angle) : (d > 0.01 ? dy / d : Math.sin(safeFacing));
  var nx = u.x + ux * distPx, ny = u.y + uy * distPx;
  var foeTeam = u.team === "blue" ? "red" : (u.team === "red" ? "blue" : null);
  var fountains = foeTeam ? [FOUNTAIN_POS[foeTeam]] : [FOUNTAIN_POS.blue, FOUNTAIN_POS.red];
  function clampFountain() {
    fountains.forEach(function (f) {
      var fx = nx - f.x, fy = ny - f.y, fd = Math.sqrt(fx * fx + fy * fy);
      if (fd < FOUNTAIN_BAN_R) {
        if (fd > 0.01) { nx = f.x + fx / fd * FOUNTAIN_BAN_R; ny = f.y + fy / fd * FOUNTAIN_BAN_R; }
        else { nx = f.x - ux * FOUNTAIN_BAN_R; ny = f.y - uy * FOUNTAIN_BAN_R; }
      }
    });
  }
  for (var i = 0; i < 3; i++) {
    nx = clamp(nx, 46, WORLD.w - 46); ny = clamp(ny, 60, WORLD.h - 60);
    clampFountain();
  }
  nx = clamp(nx, 46, WORLD.w - 46); ny = clamp(ny, 60, WORLD.h - 60);
  clampFountain();
  if (typeof resolveWallPoint === "function") {
    var kwr = resolveWallPoint(nx, ny, u.r || 22);
    nx = kwr.x; ny = kwr.y;
  }
  u.x = nx; u.y = ny;
  if (u.kind === "hero") { interruptRecall(u); interruptPeachChannel(u); interruptSamusBeam(u); interruptBrickR(u); }   // 擊退中斷回城/碧姬吟唱/薩姆斯雷射/布里克R
}
function basicAttack(h, aimAngle, targetMode, opts) {
  if (!h.alive || G.mode !== "playing" || isStunned(h) || isSleeping(h) || h.peachChannelR || h.samusBeam || h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0) return false;
  if (G.time < (h.nirvanaUntil || 0)) return false;   // 任務三十六涅槃吟唱不可普攻
  if (h.kongChargingQ || kongLocked(h) || h.samusChargingQ) return false;   // 蓄力/雷射中不可普攻   // 蓄力中可慢移但不可普攻；前搖/發射器亦不可（放開 Q 後才強化下次普攻）
  var allowEmpty = !(opts && opts.allowEmpty === false);
  var preTarget = null;
  if (!allowEmpty) {
    preTarget = pickAttackTarget(h, aimAngle, targetMode);
    if (!preTarget) return false;
  }
  interruptRecall(h);   // 任務二十四：普攻中斷回城（冷卻中按住普攻亦算出手意圖）
  if (h.atkCd > 0) return false;
  if (allowEmpty) preTarget = pickAttackTarget(h, aimAngle, targetMode);
  if (h.archetype === "sheik") sheikReveal(h);   // 任務三十四：煙內普攻現形 0.75s
  var s = heroStats(h);
  var arch = ARCHETYPES[h.archetype];
  h.atkCd = 1 / s.atkSpd;
  var atkLock = (typeof calcAttackLock === "function")
    ? calcAttackLock(s.atkSpd)
    : Math.min(0.175, (1 / Math.max(0.4, s.atkSpd || 1)) * 0.72);
  h.attackLockUntil = G.time + atkLock;
  h.attackLockDur = atkLock;
  h.atkAnim = clamp(0.26 / Math.max(0.8, s.atkSpd), 0.12, 0.28);
  var crit = nextRand() < s.crit;   // 任務七十：所有英雄普攻統一物理傷害，皆可依暴擊率暴擊
  var dmg = basicDamageOf(h) * (h.empowered ? 1.30 : 1) * (crit ? s.critDmg : 1);   // 任務四十五：刺客 W 1.35->1.30、基礎暴傷 1.55
  // 任務十三森喜鋼重拳：放開 Q 後下次普攻 1.25~2.55 倍（任務四十三，命中才消耗，揮空保留）；
  // dmg 保持未乘倍率的基礎值，近戰結算時單位乘 kongMul、建築夾 min(kongMul,2.0)，
  // 滿蓄（ratio>=0.99）命中非建築另觸發附傷/暈眩/擊退（見下方消耗處）
  var kongRatio = (h.archetype === "kong" && h.kongChargedAtkReady) ? (h.kongChargeRatio || 0) : 0;
  var kongMul = kongRatio > 0 || (h.archetype === "kong" && h.kongChargedAtkReady)
    ? kongChargeMul(kongRatio, skillRankOf(h, "q")) : 1;
  var kongFull = h.archetype === "kong" && h.kongChargedAtkReady && kongRatio >= 0.99;
  if (h.empowered) { h.empowered = false; addParticles(h.x, h.y, 10, "#c4b5fd", 130, 0.35, 4); }
  // 任務九劍士連段：E 後下一次普攻 +20%（消耗 comboBoost；Q 亦可消耗，見 castSkill）
  if (h.archetype === "melee" && G.time < (h.comboBoostUntil || 0)) {
    dmg *= 1.20; h.comboBoostUntil = 0;
    addParticles(h.x, h.y, 10, "#fda4af", 150, 0.35, 4);
  }
  // 任務九遊俠普攻核心（任務三十五收斂）：R 超載主目標 1.15x；
  // Q 連弩附傷 9+0.18ad 走投射物 onHitDmg 分開結算（不吃爆擊/破甲倍率）；
  // E 翻滾後下次普攻附帶移速 +15%/1.2s（共用 speedBuff 計時器）
  var onHitDmg = 0;
  if (h.archetype === "ranged") {
    if (G.time < (h.overloadUntil || 0)) dmg *= 1.06;   // 任務四十五：R 普攻 1.08x -> 1.06x
    if (G.time < (h.rapidUntil || 0)) onHitDmg = (6 + 0.08 * s.ad) * skillRankMul(h, "q");   // 任務四十五附傷 6+0.10ad -> 6+0.08ad
    if (G.time < (h.rollShotUntil || 0)) {
      h.rollShotUntil = 0;
      h.speedBuffFactor = 0.15; h.speedBuffUntil = G.time + 1.2;
      addParticles(h.x, h.y, 8, "#86efac", 120, 0.3, 4);
    }
  }

  if (isMeleeLike(h)) {
    // 近戰揮砍（劍士/守護者）：打前方扇形，可同時打到野怪
    var target = preTarget;
    var a = (targetMode && targetMode !== "auto" && target)
      ? safeAngleTo(h, target, h.facing)
      : ((aimAngle !== null && aimAngle !== undefined) ? aimAngle
        : (target ? safeAngleTo(h, target, h.facing) : h.facing));
    h.facing = a; h.atkAnimAngle = a;
    var reach = s.range, hitAny = false;
    var yoneSecondHit = false;
    if (h.archetype === "assassin") {
      h.yoneAtkCount = (h.yoneAtkCount || 0) + 1;
      yoneSecondHit = (h.yoneAtkCount % 2 === 0);
    }
    var nearestHitUnit = null, nearestHitDist = 1e9;   // 任務十三滿蓄附加只套最近的非建築命中目標
    enemyUnitsOf(h.team).forEach(function (u) {
      if (isKongFlying(u) || sheikIsStealthed(u)) return;   // 飛行/隱匿不吃近戰普攻扇形
      var d = dist(h, u) - u.r;
      if (d > reach) return;
      var ad = Math.abs(angDiff(safeAngleTo(h, u, a), a));
      if (ad > 1.05 && d > 12) return;
      damage(u, dmg * kongMul, h, { lifesteal: true, crit: crit, basic: true, dmgType: "phys" });
      if (yoneSecondHit && u.alive) {
        damage(u, 20 + 0.28 * s.ad, h, { dmgType: "magic", onHit: true });
        addParticles(u.x, u.y - 10, 6, "#e11d48", 160, 0.35, 4);
      }
      addParticles(u.x, u.y - 10, 7, TEAM[h.team].light, 150, 0.32, 4);
      hitAny = true;
      if (d < nearestHitDist) { nearestHitDist = d; nearestHitUnit = u; }
    });
    G.structures.forEach(function (st) {
      if (!st.alive || st.team === h.team || structureInvulnerable(st)) return;
      // 任務二十一：近戰打建築同用 range + st.r（不用 reach 的 +26）
      if (dist(h, st) <= s.range + st.r) {
        // 任務十三建築保護：強化普攻打 tower/nexus 倍率上限 min(kongMul,2.0)、不觸發滿蓄附加；
        // 防爆擊與無兵減傷仍由 damage() 中央閘門處理
        damage(st, dmg * Math.min(kongMul, 2.0) * 1.15, h, { lifesteal: true, crit: crit, basic: true, dmgType: "phys" });
        addParticles(st.x, st.y - 20, 8, "#e2e8f0", 150, 0.35, 4);
        hitAny = true;
      }
    });
    G.aoes.push({ kind: "slash", x: h.x, y: h.y, r: reach, angle: a, arc: 2.1, t: 0, dur: 0.2, team: h.team });
    // 任務十一劍士被動連斬劍意：技能後 4s 內普攻命中消耗，回復 20+0.20ad（healHero 受重傷影響）、Q 冷卻 -0.8s
    // 任務十七：被動觸發不跳字（移除專屬浮字、回血 silent），僅留粒子回饋
    if (hitAny && h.archetype === "melee" && G.time < (h.meleePassiveUntil || 0)) {
      h.meleePassiveUntil = 0;
      healHero(h, 20 + 0.20 * s.ad, h, { silent: true });
      h.cds.q = Math.max(0, h.cds.q - 0.8);
      addParticles(h.x, h.y - 10, 12, "#86efac", 160, 0.4, 4);
    }
    // 任務十：重拳命中（單位或建築）才消耗強化；揮空保留至下次普攻（不逾時）
    if (hitAny && kongMul > 1) {
      // 任務十三滿蓄專屬（ratio>=0.99 命中非建築）：附加 5% 最大生命物理傷害（任務三十七）
      // （藍紋魔像上限 180）、0.45s 暈眩（applyStun 尊重霸體）、45px 擊退（kongKnockback
      // 夾邊界/避建築與敵泉水禁區）、鏡頭震動/沉重音效/金色粒子/💥重拳! 浮字
      if (kongFull && nearestHitUnit) {
        var fu = nearestHitUnit;
        if (fu.alive) {
          var extra = Math.round(fu.maxHp * 0.06);
          if (fu.kind === "monster") extra = Math.min(extra, 220);
          damage(fu, extra, h, { dmgType: "phys" });
          if (fu.alive) applyStun(fu, 1.05, "暈眩");   // 任務六十五：移除擊退、拉長暈眩至 1.05s
        }
        if (!reducedMotion) G.cam.shake = Math.max(G.cam.shake, 10);
        if (h.isPlayer || fu.isPlayer) {
          beep(90, 0.35, "sawtooth", 0.12, 40);
          beep(55, 0.45, "sine", 0.14, 32);
        }
        addParticles(fu.x, fu.y - 10, LOW_FX ? 10 : 26, "#fbbf24", 260, 0.5, 5);
        addText(fu.x, fu.y, "💥 重拳!", "#fbbf24", true);
      }
      h.kongChargedAtkReady = false; h.kongChargeRatio = 0;
      // 任務十七：重拳命中不顯示倍率浮字，僅粒子（滿蓄另有 💥 重拳!）
      addParticles(h.x, h.y - 10, 18, "#fbbf24", 220, 0.45, 5);
    }
    if (h.isPlayer) beep(hitAny ? 520 : 380, 0.09, "triangle", 0.04, 220);
    return true;
  }

  // 任務三十二火狐 Q 武裝後下次普攻啟動三連：第一發立即射出，
  // 其餘 2 發由 updateHeroCommon 每 0.11 秒補射（0.22 秒內共 3 發）
  if (h.archetype === "fox" && (h.foxTripleShots || 0) > 0 && !h.foxTripleActive) {
    var foxTarget = preTarget;
    h.foxTripleActive = true;
    h.foxTripleTimer = 0.11;
    h.foxTripleTarget = foxTarget;
    h.foxTripleTargetMode = targetMode || "auto";
    h.foxTripleAngle = foxTarget ? safeAngleTo(h, foxTarget, h.facing)
      : ((aimAngle !== null && aimAngle !== undefined) ? aimAngle : h.facing);
    h.facing = h.foxTripleAngle; h.atkAnimAngle = h.facing; h.atkFaceAngle = h.facing; h.atkFaceTimer = 0.26;
    foxFireTripleShot(h);
    return true;
  }

  // 遠程普攻（遊俠箭矢 / 法師法術彈 / 碧姬粉紅法術彈 / 火狐橘青雷射）
  var target2 = preTarget;
  var projColor = h.archetype === "mage" ? "#c4b5fd"
    : (h.archetype === "peach" ? "#f472b6"
    : (h.archetype === "samus" ? "#38bdf8"
    : (h.archetype === "fox" ? "#ef4444" : TEAM[h.team].main)));
  var shotAng = target2
    ? safeAngleTo(h, target2, h.facing)
    : ((aimAngle !== null && aimAngle !== undefined) ? aimAngle : h.facing);
  h.facing = shotAng; h.atkAnimAngle = shotAng; h.atkFaceAngle = shotAng; h.atkFaceTimer = 0.26;
  var shotStart = (h.archetype === "fox" && typeof getFoxMuzzleWorld === "function")
    ? getFoxMuzzleWorld(h, shotAng)
    : ((h.archetype === "samus" && typeof getSamusMuzzleWorld === "function")
      ? getSamusMuzzleWorld(h, shotAng)
      : { x: h.x + Math.cos(shotAng) * 22, y: h.y - 12 + Math.sin(shotAng) * 22 });
  if (target2) {
    G.projectiles.push({ kind: "basic", team: h.team, source: h, target: target2,
      x: shotStart.x, y: shotStart.y,
      speed: h.archetype === "mage" ? 600 : (h.archetype === "fox" ? 920 : 680),
      dmg: dmg, radius: crit ? 9 : 7, life: 1.6, angle: shotAng,
      color: projColor, lifesteal: true, crit: crit, dmgType: arch.basicType,
      onHitDmg: onHitDmg, foxLaser: h.archetype === "fox" });
  } else {
    var projSpeed = h.archetype === "mage" ? 600 : (h.archetype === "fox" ? 920 : 680);
    var startDist = distXY(h.x, h.y, shotStart.x, shotStart.y);
    G.projectiles.push({ kind: "basicStraight", team: h.team, source: h, target: null,
      x: shotStart.x, y: shotStart.y,
      vx: Math.cos(shotAng) * projSpeed, vy: Math.sin(shotAng) * projSpeed,
      ox: h.x, oy: h.y, maxRange: s.range,
      dmg: dmg, radius: crit ? 9 : 7, life: Math.max(0.02, (s.range - startDist) / projSpeed), angle: shotAng, color: projColor,
      lifesteal: true, crit: crit, dmgType: arch.basicType, onHitDmg: onHitDmg,
      foxLaser: h.archetype === "fox" });
  }
  if (h.archetype === "fox") addParticles(shotStart.x, shotStart.y, 4, "#f87171", 110, 0.18, 2.8);
  if (h.isPlayer) beep(h.archetype === "mage" ? 980 : (h.archetype === "peach" ? 1040 : (h.archetype === "samus" ? 1120 : (h.archetype === "fox" ? 1240 : 880))), 0.07, "triangle", 0.025, 620);
  return true;
}

/* v1.1-k：無方向輸入普攻自動追擊（純確定性，不呼叫亂數） */
function clearAtkChase(h) {
  if (!h) return;
  h.atkChaseTarget = null;
  h.atkChaseMode = "auto";
  h.atkChaseAngle = null;
  h.atkChaseUntil = 0;
}
function canHeroStartAttack(h) {
  if (!h || !h.alive || !G || G.mode !== "playing") return false;
  if (isStunned(h) || isSleeping(h) || h.peachChannelR || h.samusBeam || h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0) return false;
  if (G.time < (h.nirvanaUntil || 0)) return false;
  if (h.kongChargingQ || kongLocked(h) || h.samusChargingQ) return false;
  return true;
}
function isAtkChaseTargetValid(h, t, maxExtra) {
  if (!h || !t || !t.alive) return false;
  if (t.kind !== "monster" && t.team === h.team) return false;
  if ((t.kind === "tower" || t.kind === "nexus") && structureInvulnerable(t)) return false;
  if (t.kind === "hero" && (isKongFlying(t) || sheikIsStealthed(t))) return false;
  if (typeof canTeamSee === "function" && (t.kind === "hero" || t.kind === "minion" || t.kind === "monster") && !canTeamSee(h.team, t)) return false;
  var foeFountain = (typeof FOUNTAIN_POS !== "undefined" && FOUNTAIN_POS) ? FOUNTAIN_POS[enemyOf(h.team)] : null;
  if (foeFountain && distXY(t.x, t.y, foeFountain.x, foeFountain.y) < FOUNTAIN_BAN_R) return false;
  var d = dist(h, t) - (t.r || 0);
  var extra = (typeof maxExtra === "number" && maxExtra > 0) ? maxExtra : 0;
  return d <= heroStats(h).range + extra;
}
function triggerHeroAttackIntent(h, aimAngle, targetMode, hasMoveInput) {
  if (!canHeroStartAttack(h)) return false;
  var mode = (targetMode === "minion" || targetMode === "tower") ? targetMode : "auto";
  if (hasMoveInput) {
    clearAtkChase(h);
    return basicAttack(h, aimAngle, mode, { allowEmpty: false });
  }
  var inRangeTarget = pickAttackTarget(h, aimAngle, mode);
  if (inRangeTarget) {
    clearAtkChase(h);
    return basicAttack(h, aimAngle, mode, { allowEmpty: true });
  }
  var chaseExtra = (typeof ATK_CHASE_EXTRA === "number") ? ATK_CHASE_EXTRA : 180;
  var chaseMaxDur = (typeof ATK_CHASE_MAX_DUR === "number") ? ATK_CHASE_MAX_DUR : 1.8;
  var chaseT = pickAttackTarget(h, aimAngle, mode, chaseExtra);
  if (chaseT) {
    h.atkChaseTarget = chaseT;
    h.atkChaseMode = mode;
    h.atkChaseAngle = (typeof aimAngle === "number" && isFinite(aimAngle)) ? aimAngle : null;
    h.atkChaseUntil = G.time + chaseMaxDur;
    return false;
  }
  clearAtkChase(h);
  return basicAttack(h, aimAngle, mode, { allowEmpty: true });
}
function stepHeroAtkChase(h, dt, keepHolding) {
  if (!h || !h.atkChaseTarget) return false;
  var leashExtra = (typeof ATK_CHASE_LEASH === "number") ? ATK_CHASE_LEASH : 270;
  if (!canHeroStartAttack(h) || G.time > (h.atkChaseUntil || 0) || !isAtkChaseTargetValid(h, h.atkChaseTarget, leashExtra)) {
    clearAtkChase(h);
    return false;
  }
  var inRange = pickAttackTarget(h, h.atkChaseAngle, h.atkChaseMode);
  if (inRange) {
    h.moving = false;
    if (h.atkCd <= 0) {
      var fired = basicAttack(h, h.atkChaseAngle, h.atkChaseMode, { allowEmpty: false });
      if (fired && !keepHolding) clearAtkChase(h);
    }
    return true;
  }
  var t = h.atkChaseTarget;
  var dx = t.x - h.x, dy = t.y - h.y;
  var d = Math.sqrt(dx * dx + dy * dy);
  if (d < 4) { h.moving = false; return true; }
  var speed = heroStats(h).speed * (G.time < h.slowUntil ? 1 - h.slowFactor : 1);
  var step = Math.min(d, speed * dt);
  var nx = h.x + dx / d * step, ny = h.y + dy / d * step;
  var foeFountain = (typeof FOUNTAIN_POS !== "undefined" && FOUNTAIN_POS) ? FOUNTAIN_POS[enemyOf(h.team)] : null;
  if (foeFountain && distXY(nx, ny, foeFountain.x, foeFountain.y) < FOUNTAIN_BAN_R) {
    clearAtkChase(h);
    h.moving = false;
    return false;
  }
  if (h.recallActive) interruptRecall(h);
  moveToward(h, t.x, t.y, dt, speed);
  if (dist(h, t) - (t.r || 0) <= heroStats(h).range && h.atkCd <= 0) {
    var firedAfter = basicAttack(h, h.atkChaseAngle, h.atkChaseMode, { allowEmpty: false });
    if (firedAfter && !keepHolding) clearAtkChase(h);
  }
  return true;
}
/* 任務六十二：智慧輕點自動瞄準（統一索敵優先級：敵方英雄 > 小兵 > 野怪 > 移動方向/朝向；
   線性彈體/延遲落點技附帶短距離速度預判；範圍落點技直接居中；純逃生位移優先朝移動方向） */
function smartSkillAim(h, key, moveInfo) {
  if (!h) return { angle: 0, x: 0, y: 0 };
  var def = skillDef(h, key);
  var archId = h.archetype;
  var fallbackAng = (moveInfo && moveInfo.moving && typeof moveInfo.angle === "number")
    ? moveInfo.angle : h.facing;

  // 純脫逃位移（遊俠 E、法師 E、薩姆斯 W）：優先朝移動方向或當前朝向施放，避免無操作時反衝向敵人
  var escapeDash = (key === "e" && (archId === "ranged" || archId === "mage")) ||
                   (key === "w" && archId === "samus");
  if (escapeDash) {
    var er = (def && def.aimLength) || (ARCHETYPES[archId] && ARCHETYPES[archId].dashDist) || 160;
    return {
      angle: fallbackAng,
      x: clamp(h.x + Math.cos(fallbackAng) * er, 46, WORLD.w - 46),
      y: clamp(h.y + Math.sin(fallbackAng) * er, 60, WORLD.h - 60)
    };
  }

  var skillReach = (def && def.castRange) || (def && def.aimLength) || (def && def.aimRadius) ||
    (ARCHETYPES[archId] && ARCHETYPES[archId].dashDist) || 260;
  if (archId === "assassin" && key === "q" && (h.yoneQStacks || 0) >= 2 && G.time < (h.yoneQStackUntil || 0))
    skillReach = 305;

  function findNearestHero(maxD) {
    var best = null, bd = maxD;
    G.heroes.forEach(function (o) {
      if (!o.alive || o.team === h.team || sheikIsStealthed(o) || isKongFlying(o)) return;
      if (typeof canTeamSee === "function" && !canTeamSee(h.team, o)) return;
      var d = dist(h, o) - (o.r || 0);
      if (d <= bd) { bd = d; best = o; }
    });
    return best;
  }
  function findNearestUnit(maxD) {
    var best = null, bd = maxD;
    G.minions.forEach(function (m) {
      if (!m.alive || m.team === h.team) return;
      if (typeof canTeamSee === "function" && !canTeamSee(h.team, m)) return;
      var d = dist(h, m) - (m.r || 0);
      if (d <= bd) { bd = d; best = m; }
    });
    if (!best) {
      bd = maxD;
      (G.monsters || []).forEach(function (mon) {
        if (!mon || !mon.alive) return;
        if (typeof canTeamSee === "function" && !canTeamSee(h.team, mon)) return;
        var d = dist(h, mon) - (mon.r || 0);
        if (d <= bd) { bd = d; best = mon; }
      });
    }
    return best;
  }

  // 5 層索敵：技能射程內英雄 > 技能射程內兵/野 > 附近敵方英雄 > 附近兵/野 > 移動方向/面向
  var target = findNearestHero(skillReach + 65) ||
               findNearestUnit(skillReach + 45) ||
               findNearestHero(Math.max(skillReach + 180, 460)) ||
               findNearestUnit(Math.max(skillReach + 100, 340));

  if (!target) {
    var defReach = (def && (def.aimLength || def.castRange || def.aimRadius)) || 300;
    return {
      angle: fallbackAng,
      x: clamp(h.x + Math.cos(fallbackAng) * defReach, 46, WORLD.w - 46),
      y: clamp(h.y + Math.sin(fallbackAng) * defReach, 60, WORLD.h - 60)
    };
  }

  var tx = target.x, ty = target.y;
  // 對移動中的敵方英雄做短距離預判（阻尼 0.72 並限制最大提前量防反轉誤射）
  if (target.kind === "hero") {
    var vx = target._velX || 0, vy = target._velY || 0;
    var vSq = vx * vx + vy * vy;
    if (vSq > 400 && vSq <= 450 * 450) {
      var projSpeedMap = {
        "ranged:w": 850, "mage:w": 640, "tank:q": 640,
        "peach:q": 780, "samus:q": 720, "samus:e": 520, "sheik:q": 950
      };
      if (archId === "assassin" && key === "q" && (h.yoneQStacks || 0) >= 2 && G.time < (h.yoneQStackUntil || 0))
        projSpeedMap["assassin:q"] = 780;
      var delayMap = { "mage:q": 0.40, "mage:r": 0.85, "fox:r": 0.25, "kong:r": 0.30, "sheik:e": 0.22, "assassin:r": 0.40, "tank:e": 0.22, "tank:r": 0.45 };
      var skTag = archId + ":" + key;
      var leadT = 0;
      if (projSpeedMap[skTag]) leadT = (dist(h, target) / projSpeedMap[skTag]) * 0.72;
      else if (delayMap[skTag]) leadT = delayMap[skTag] * 0.72;
      if (leadT > 0) {
        leadT = Math.min(0.45, leadT);
        var ox = vx * leadT, oy = vy * leadT;
        var maxOff = (skTag === "kong:r") ? 85 : 72;
        var oLen = Math.sqrt(ox * ox + oy * oy);
        if (oLen > maxOff) { ox = ox / oLen * maxOff; oy = oy / oLen * maxOff; }
        tx = clamp(tx + ox, 46, WORLD.w - 46);
        ty = clamp(ty + oy, 60, WORLD.h - 60);
      }
    }
  }
  var dx = tx - h.x, dy = ty - h.y;
  var ang = (dx * dx + dy * dy > 1) ? Math.atan2(dy, dx) : fallbackAng;
  return { angle: ang, x: tx, y: ty };
}
function smartAim(h) { return smartSkillAim(h, "q"); }
function kongEAim(h) { return smartSkillAim(h, "e"); }
/* 任務十森喜鋼 Q「重拳蓄力」按住/放開；任務十一霸體僅蓄力中＋減傷 35%；
   任務十二蓄力可慢移（heroStats 移速 x0.30）、蓄滿一次性音效/金色粒子回饋（kongFullNotified）。
   任務十三倍率曲線（任務四十三滿蓄 3.51->2.55）mul=1.25+maxAdd*pow(ratio,1.45)，
   滿蓄（ratio>=0.99）命中非建築另有附傷/暈眩/擊退，打建築倍率夾 2.0（basicAttack）。
   任務十七冷卻改放開起算（cd 6.5->6.0 補償）：按下立即扣魔 35、不設 cds.q；
   放開（手動/2.4s 自動/失焦暫停/AI 0.4s 全走 kongReleaseCharge）才統一寫冷卻；
   最長按住 KONG_MAX_HOLD=2.4s（1.4 蓄滿＋1.0 緩衝）自動放開，防無限霸體。
   放開轉強化下次普攻保留不逾時，命中才消耗；蓄力/蓄滿/放開皆無倍率浮字。 */
/* 任務二十：蓄力倍率隨 Q 等級成長（任務三十五微調）
   maxAdd=0.86+(rank-1)*0.11（Q1 滿蓄 2.11x、Q5 滿蓄 2.55x、輕點 1.25x；任務四十三） */
function kongChargeMul(ratio, rank) {
  var maxAdd = 1.15 + (Math.max(1, rank || 1) - 1) * 0.10;
  return 1.50 + maxAdd * Math.pow(clamp(ratio || 0, 0, 1), 1.45);
}
function kongStartCooldown(h) {
  var def = skillDef(h, "q"), s = heroStats(h);
  var cdMul = (h.isPlayer && G.training) ? G.train.cdMul : 1;
  h.cds.q = skillBaseCd(def, skillRankOf(h, "q"), "q") * (1 - s.cdr) * cdMul;
  if (!h.cdTotals) h.cdTotals = { q: 1, w: 1, e: 1, r: 1 };
  h.cdTotals.q = h.cds.q;
}
function kongStartCharge(h) {
  if (!h || h.archetype !== "kong" || !h.alive || G.mode !== "playing") return false;
  if (skillRankOf(h, "q") <= 0) {   // 任務二十：未學 Q 不可蓄力
    if (h.isPlayer) skillFail("q", "尚未學會，先點金色 + 升級");
    return false;
  }
  if (h.kongChargingQ) return true;
  if (h.kongWindup || h.kongLaunch) { if (h.isPlayer) skillFail("q", "施放中"); return false; }
  var def = skillDef(h, "q");
  if (G.time < (h.nirvanaUntil || 0)) return false;
  if (isStunned(h)) { if (h.isPlayer) skillFail("q", "暈眩中，無法施放"); return false; }
  if (isSleeping(h)) { if (h.isPlayer) skillFail("q", "睡眠中，無法施放"); return false; }
  if (h.cds.q > 0) { if (h.isPlayer) skillFail("q", def.name + " 冷卻中"); return false; }
  var freeMana = h.isPlayer && trainOn("infMana");
  if (!freeMana && h.mp < def.mana) { if (h.isPlayer) skillFail("q", "魔力不足"); return false; }
  if (!freeMana) h.mp -= def.mana;
  interruptRecall(h);   // 任務二十四：進入蓄力中斷回城
  clearAtkChase(h);
  // 任務十七：按下只扣魔、不進冷卻（cds.q 維持 0），放開才起算
  h.kongChargingQ = true; h.kongChargeTime = 0; h.kongHoldTime = 0; h.kongFullNotified = false;
  armOmniWeapon(h);   // 任務三十六全能武器
  h.kongSuperArmorUntil = G.time + 0.12;   // 任務十一：僅蓄力中霸體（每幀刷新），不給殘留
  h.kongSuperArmorDur = KONG_MAX_HOLD;
  addParticles(h.x, h.y - 8, 16, "#fbbf24", 150, 0.4, 4);
  if (h.isPlayer) sfx("cast");
  return true;
}
function kongReleaseCharge(h) {
  if (!h || !h.kongChargingQ) return false;
  h.kongChargingQ = false;
  h.kongSuperArmorUntil = 0; h.kongSuperArmorDur = 0;   // 任務十一：放開立即解除霸體與蓄力減傷（damage 讀 kongChargingQ）
  var ratio = clamp(h.kongChargeTime / (h.kongMaxCharge || 1.4), 0, 1);
  h.kongChargedAtkReady = true; h.kongChargeRatio = ratio;
  h.kongHoldTime = 0;
  h.castAnim = 0.24;
  kongStartCooldown(h);   // 任務十七：所有放開路徑統一在此進冷卻（吃 CDR/train cdMul）
  addParticles(h.x, h.y - 10, 20, "#fbbf24", 210, 0.45, 5);
  if (h.isPlayer) sfx("cast");   // 任務十七：放開不顯示倍率文字
  return true;
}
/* 任務二十八薩姆斯 Q「蓄能射擊」按住/放開（獨立於森喜鋼蓄力）；
   任務二十九移除自動發射：按下扣魔 35、不進冷卻（samusChargingQ），
   蓄力 1.4s 滿蓄後 ratio=1 待機、直到放開才射（無霸體/減傷、不扣魔；
   蓄力移速 0.80x、蓄滿待機 0.75x 見 heroStats），不可普攻/放其他技能。
   放開（手動/失焦/開選單經 endAim）統一進冷卻（吃 CDR 與訓練 cdMul）
   並發射能量球：速度 720、最遠 440（任務三十 520->440）、半徑 10+18*ratio、傷害
   (70+0.46ap+ratio*(150+0.78ap))*rankMul 魔法（滿蓄 220+1.24ap），
   穿透敵方小兵 60%（hitIds 防重）、命中第一個敵方英雄消失，
   命中英雄觸發被動、滿蓄命中 shake 5（尊重 reducedMotion）。
   暈眩/睡眠/死亡走 interruptSamusCharge/死亡清理：取消不發射、寫冷卻不卡。 */
function samusQAim(h) {
  return smartSkillAim(h, "q");
}
function samusStartCooldown(h) {
  var def = skillDef(h, "q"), s = heroStats(h);
  var cdMul = (h.isPlayer && G.training) ? G.train.cdMul : 1;
  h.cds.q = skillBaseCd(def, skillRankOf(h, "q"), "q") * (1 - s.cdr) * cdMul;
  if (!h.cdTotals) h.cdTotals = { q: 1, w: 1, e: 1, r: 1 };
  h.cdTotals.q = h.cds.q;
}
function samusStartCharge(h, aimAngle) {
  if (!h || h.archetype !== "samus" || !h.alive || G.mode !== "playing") return false;
  if (skillRankOf(h, "q") <= 0) {
    if (h.isPlayer) skillFail("q", "尚未學會，先點金色 + 升級");
    return false;
  }
  if (h.samusChargingQ) return true;
  if (h.samusBeam) { if (h.isPlayer) skillFail("q", "雷射發射中"); return false; }
  var def = skillDef(h, "q");
  if (G.time < (h.nirvanaUntil || 0)) return false;
  if (isStunned(h)) { if (h.isPlayer) skillFail("q", "暈眩中，無法施放"); return false; }
  if (isSleeping(h)) { if (h.isPlayer) skillFail("q", "睡眠中，無法施放"); return false; }
  if (h.cds.q > 0) { if (h.isPlayer) skillFail("q", def.name + " 冷卻中"); return false; }
  var freeMana = h.isPlayer && trainOn("infMana");
  if (!freeMana && h.mp < def.mana) { if (h.isPlayer) skillFail("q", "魔力不足"); return false; }
  if (!freeMana) h.mp -= def.mana;
  interruptRecall(h);   // 進入蓄能中斷回城
  clearAtkChase(h);
  h.samusChargingQ = true; h.samusChargeTime = 0; h.samusHoldTime = 0;
  armOmniWeapon(h);   // 任務三十六全能武器
  h.samusFullNotified = false;
  h.samusChargeAngle = (typeof aimAngle === "number" && isFinite(aimAngle))
    ? aimAngle : samusQAim(h).angle;
  h.facing = h.samusChargeAngle;
  addParticles(h.x, h.y - 8, 14, "#38bdf8", 140, 0.4, 4);
  if (h.isPlayer) sfx("cast");
  return true;
}
function samusReleaseCharge(h, aimAngle) {
  if (!h || !h.samusChargingQ) return false;
  h.samusChargingQ = false;
  var ratio = clamp(h.samusChargeTime / (h.samusMaxCharge || 1.25), 0, 1);
  var angle = (typeof aimAngle === "number" && isFinite(aimAngle)) ? aimAngle
    : (h.samusChargeAngle != null ? h.samusChargeAngle : samusQAim(h).angle);
  h.samusChargeAngle = null; h.samusHoldTime = 0; h.samusFullNotified = false;
  h.facing = angle;
  h.castAnim = 0.24;
  samusStartCooldown(h);   // 所有放開路徑統一進冷卻（吃 CDR/train cdMul）
  var s = heroStats(h), rm = skillRankMul(h, "q");
  var mz = (typeof getSamusMuzzleWorld === "function")
    ? getSamusMuzzleWorld(h, angle)
    : { x: h.x + Math.cos(angle) * 28, y: h.y - 10 + Math.sin(angle) * 28 };
  G.projectiles.push({ kind: "samusCharge", team: h.team, source: h, target: null,
    x: mz.x, y: mz.y,
    vx: Math.cos(angle) * 720, vy: Math.sin(angle) * 720, angle: angle,
    dmg: (58 + 0.38 * s.ap + ratio * (128 + 0.64 * s.ap)) * rm,   // 任務六十五（滿蓄 186+1.02ap）
    radius: 10 + 18 * ratio, ratio: ratio, fullCharge: ratio >= 0.99,
    life: 440 / 720, traveled: 0, maxDist: 440, hitIds: {},   // 任務三十 Q 最遠 440
    color: "#38bdf8", skill: true, dmgType: "magic" });
  addParticles(mz.x, mz.y,
    ratio >= 0.99 ? 26 : 14, "#38bdf8", 220, 0.45, 5);
  applyCastLock(h, (typeof SKILL_CAST_LOCKS !== "undefined" && SKILL_CAST_LOCKS["samus:q"]) || 0.15);
  if (h.isPlayer) sfx("cast");
  return true;
}
/* 任務二十九薩姆斯蓄能硬控中斷：暈眩/睡眠取消蓄能（不發射）、
   統一寫入 Q 冷卻並清 AI 放開排程，不卡狀態；死亡走 killUnit 同規則。 */
function interruptSamusCharge(h) {
  if (!h || !h.samusChargingQ) return false;
  h.samusChargingQ = false; h.samusChargeTime = 0; h.samusHoldTime = 0;
  h.samusChargeAngle = null; h.samusFullNotified = false;
  if (h.ai) h.ai.samusReleaseAt = 0;
  samusStartCooldown(h);
  addParticles(h.x, h.y - 12, 14, "#38bdf8", 150, 0.4, 4);
  if (h.isPlayer) addText(h.x, h.y, "🔵 蓄能中斷", "#7dd3fc", true);
  return true;
}
function applyCastLock(h, dur) {
  if (!h || !dur || dur <= 0) return;
  h.castLockTimer = Math.max(h.castLockTimer || 0, dur);
  h.castLockTotal = Math.max(h.castLockTotal || 0, dur);
  if (h.dashTime <= 0) h.moving = false;
}
function yoneEReturn(h, died) {
  if (!h || !h.yoneE) return false;
  var ye = h.yoneE;
  h.yoneE = null;
  var def = skillDef(h, "e");
  var cdMul = (h.isPlayer && G.training) ? G.train.cdMul : 1;
  h.cds.e = skillBaseCd(def, ye.rank || 1, "e") * (1 - heroStats(h).cdr) * cdMul;
  if (!h.cdTotals) h.cdTotals = { q: 1, w: 1, e: 1, r: 1 };
  h.cdTotals.e = h.cds.e;
  if (!died && h.alive) {
    var oldX = h.x, oldY = h.y;
    h.x = clamp(ye.ox, 46, WORLD.w - 46);
    h.y = clamp(ye.oy, 60, WORLD.h - 60);
    h._prevX = h.x; h._prevY = h.y; h.dashTime = 0;
    spawnBlinkAfterimages(h, oldX, oldY, h.x, h.y, h.facing);
    var popRatio = 0.25 + (Math.max(1, ye.rank || 1) - 1) * 0.0125;
    for (var mk in ye.marks) {
      var m = ye.marks[mk];
      if (m && m.target && m.target.alive && m.stored > 0) {
        damage(m.target, m.stored * popRatio, h, { skill: true, dmgType: "true", yoneEPop: true });
        addParticles(m.target.x, m.target.y - 10, 18, "#e11d48", 220, 0.45, 4.5);
        addParticles(m.target.x, m.target.y - 10, 10, "#a855f7", 170, 0.4, 4);
        addText(m.target.x, m.target.y - 14, "👻 靈魂引爆", "#fda4af", true);
      }
    }
    addParticles(h.x, h.y - 8, 18, "#a855f7", 180, 0.4, 4);
    if (h.isPlayer) sfx("dash");
  }
  return true;
}
function castSkill(h, key, aim) {
  if (!h.alive || G.mode !== "playing") return false;
  if (G.time < (h.nirvanaUntil || 0)) return false;   // 任務三十六涅槃吟唱不可施放
  if (key === "e" && h.archetype === "assassin" && h.yoneE) {
    if (isStunned(h) || isSleeping(h)) return false;
    return yoneEReturn(h, false);
  }
  // 任務十：森喜鋼 Q 以 castSkill 切換蓄力開始/放開（AI 與除錯介面走此路；
  // 玩家按住/放開由 startAim/endAim 直接呼叫 kongStartCharge/kongReleaseCharge）
  if (key === "q" && h.archetype === "kong" && h.kongChargingQ)
    return kongReleaseCharge(h);
  // 任務二十八：薩姆斯 Q 以 castSkill 切換蓄能開始/放開（AI 與除錯介面走此路；
  // 玩家按住/放開由 startAim/endAim 直接呼叫 samusStartCharge/samusReleaseCharge）
  if (key === "q" && h.archetype === "samus" && h.samusChargingQ)
    return samusReleaseCharge(h, aim ? aim.angle : null);
  // 任務二十：未學技能（rank 0）阻擋施放（含 AI 與猩猩蓄力入口）
  if (skillRankOf(h, key) <= 0) {
    if (h.isPlayer) skillFail(key, key === "r" && h.level < 6
      ? "大招需 Lv6 才能學" : "尚未學會，先點金色 + 升級");
    return false;
  }
  if (key === "q" && h.archetype === "kong") return kongStartCharge(h);
  if (key === "q" && h.archetype === "samus")
    return samusStartCharge(h, aim ? aim.angle : null);
  if (h.kongWindup || h.kongLaunch) { if (h.isPlayer) skillFail(key, "施放中"); return false; }
  if (h.kongChargingQ) { if (h.isPlayer) skillFail(key, "蓄力中"); return false; }
  if (h.samusChargingQ) { if (h.isPlayer) skillFail(key, "蓄能中"); return false; }
  if (h.samusBeam) { if (h.isPlayer) skillFail(key, "雷射發射中"); return false; }
  if (h.meleeRWindup || h.yoneRWindup || h.brickEWindup || h.brickRChannel || h.brickHookActive || (h.castLockTimer || 0) > 0) { if (h.isPlayer) skillFail(key, "施放中"); return false; }
  var def = skillDef(h, key), s = heroStats(h);
  if (isStunned(h)) { if (h.isPlayer) skillFail(key, "暈眩中，無法施放"); return false; }
  if (isSleeping(h)) { if (h.isPlayer) skillFail(key, "睡眠中，無法施放"); return false; }
  if (h.peachChannelR) { if (h.isPlayer) skillFail(key, "吟唱中"); return false; }
  if (h.cds[key] > 0) { if (h.isPlayer) skillFail(key, def.name + " 冷卻中"); return false; }
  var freeMana = h.isPlayer && trainOn("infMana");
  if (!freeMana && h.mp < def.mana) { if (h.isPlayer) skillFail(key, "魔力不足"); return false; }
  interruptRecall(h);   // 任務二十四：施放技能中斷回城（冷卻/魔力檢查通過、確定施放才中斷）
  h.attackLockUntil = 0; h.attackLockDur = 0;   // v1.1-j：施放技能取消普攻後搖（走 A / 技能取消）
  clearAtkChase(h);
  if (!freeMana) h.mp -= def.mana;
  var cdMul = (h.isPlayer && G.training) ? G.train.cdMul : 1;
  var arch = h.archetype;
  if (!(key === "e" && arch === "assassin")) {
    h.cds[key] = skillBaseCd(def, skillRankOf(h, key), key) * (1 - s.cdr) * cdMul;
    if (!h.cdTotals) h.cdTotals = { q: 1, w: 1, e: 1, r: 1 };
    h.cdTotals[key] = h.cds[key];
  }
  var skipCastLock = false;
  h._skillCastSeq = (h._skillCastSeq || 0) + 1;
  var castId = h._skillCastSeq;
  var rm = skillRankMul(h, key);   // 任務二十：本招傷害/護盾/附傷等級倍率
  aim = aim || smartSkillAim(h, key);   // 薩姆斯 Q 已於上方蓄能入口處理
  if (arch === "sheik") sheikReveal(h);   // 任務三十四：煙內放技現形 0.75s，之後仍在煙內再隱匿
  h.castAnim = 0.24;

  if (key === "q" && arch === "fox") {
    // 雷射三連（任務三十二）：武裝下次普攻 0.22 秒內 3 發（basicAttack 啟動、
    // updateHeroCommon 補射）；等級倍率於施放時鎖定，傷害逐發結算
    h.foxTripleShots = 3; h.foxTripleTimer = 0; h.foxTripleActive = false;
    h.foxTripleTarget = null; h.foxTripleAngle = null; h.foxTripleRankMul = rm;
    h.foxTripleRank = skillRankOf(h, "q");
    addParticles(h.x, h.y - 8, 22, "#fb923c", 200, 0.45, 5);
    addParticles(h.x, h.y - 8, 12, "#38bdf8", 150, 0.4, 4);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: 54, t: 0, dur: 0.4, team: h.team, source: h, selfBuff: true });
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "sheik") {
    // 飛針連射（任務三十三）：立即射第 1 針，其餘 2 針每 0.06s 補射
    // （updateHeroCommon）；微扇角 -0.045/0/+0.045，可移動接技不卡動作；
    // castCounts 三針共用把關單次 Q 同目標最多疊 2 層印記
    h.facing = aim.angle;
    h.sheikQAngle = aim.angle; h.sheikQRm = rm; h.sheikQAd = s.ad;
    h.sheikQCounts = {};
    h.sheikQShots = 2; h.sheikQTimer = 0.06;
    sheikFireNeedle(h, aim.angle - 0.045, rm, s.ad, h.sheikQCounts);
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "ranged") {
    // 疾射連弩（任務九；三十五收斂）：3.5s 攻速隨 Q 等級 +13%~+33%（heroStats 讀 rapidUntil）、普攻附傷
    h.rapidUntil = G.time + 3.5;
    addParticles(h.x, h.y - 8, 26, "#fbbf24", 210, 0.45, 5);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius, t: 0, dur: 0.4, team: h.team, source: h, selfBuff: true });
    if (h.isPlayer) sfx("cast");
  } else if (key === "w" && arch === "ranged") {
    // 破甲箭矢（任務九；三十五收斂）：340 直線箭 55+0.55ad，命中標記 3s 受遊俠普攻 +15%（updateProjectiles 套用）
    h.facing = aim.angle;
    G.projectiles.push({ kind: "q", team: h.team, source: h, target: null,
      x: h.x + Math.cos(aim.angle) * 24, y: h.y - 12 + Math.sin(aim.angle) * 24,
      vx: Math.cos(aim.angle) * 850, vy: Math.sin(aim.angle) * 850,
      dmg: (55 + 0.55 * s.ad) * rm, radius: 13, life: 0.4,   // 850*0.4=340，與 aimLength 340 同步
      color: TEAM[h.team].light, hitSet: [], markArmorBreak: true,
      skill: true, dmgType: "phys" });
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "mage") {
    // 星芒衝擊（任務六十八/六十九莉安格）：指定圓形 280 / 半徑 75，0.40s 預警後造成 (90 + 0.72 AP)*rm
    var qx = clamp(aim.x, 40, WORLD.w - 40), qy = clamp(aim.y, 40, WORLD.h - 40);
    var qdd = distXY(h.x, h.y, qx, qy);
    var qMax = def.castRange || 280;
    if (qdd > qMax) { qx = h.x + (qx - h.x) / qdd * qMax; qy = h.y + (qy - h.y) / qdd * qMax; }
    h.facing = (qdd > 1) ? Math.atan2(qy - h.y, qx - h.x) : h.facing;
    G.aoes.push({ kind: "lianggeQ", x: qx, y: qy, r: def.aimRadius || 75, t: 0, dur: 0.40,
      team: h.team, source: h, dmg: (90 + 0.72 * s.ap) * rm, castId: castId, fired: false });
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "assassin") {
    // 任務六十六/六十七鋼鐵風暴（類犽凝 Q）：0/1 層直線刺擊 150；滿 2 層突進 175 並揮出旋風（最遠 265）擊飛 0.6s
    h.facing = aim.angle;
    var qCos = Math.cos(aim.angle), qSin = Math.sin(aim.angle);
    if ((h.yoneQStacks || 0) >= 2 && G.time < (h.yoneQStackUntil || 0)) {
      h.yoneQStacks = 0; h.yoneQStackUntil = 0;
      skipCastLock = true;
      h.dashTime = 0.14; h.dashVx = qCos * (175 / 0.14); h.dashVy = qSin * (175 / 0.14);
      h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
      spawnDashAfterimage(h, h.x, h.y, aim.angle); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.05;
      G.projectiles.push({ kind: "yoneTornado", team: h.team, source: h, target: null,
        x: h.x + qCos * 20, y: h.y - 8 + qSin * 20,
        vx: qCos * 780, vy: qSin * 780, angle: aim.angle,
        dmg: (75 + 0.90 * s.ad) * rm, radius: 44, life: 285 / 780,
        hitSet: [], color: "#e0f2fe", skill: true, dmgType: "phys" });
      addParticles(h.x, h.y - 8, 22, "#e0f2fe", 220, 0.45, 4.5);
      if (h.isPlayer) sfx("dash");
    } else {
      h.atkAnim = 0.24; h.atkAnimAngle = aim.angle;
      var q1Dmg = (55 + 0.78 * s.ad) * rm;
      var q1Len = (def && def.aimLength) || 194;
      var q1HalfW = ((def && def.aimWidth) || 64) / 2;
      var q1Hit = false;
      enemyUnitsOf(h.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        var qdx = u.x - h.x, qdy = u.y - h.y;
        var proj = qdx * qCos + qdy * qSin;
        var perp = Math.abs(-qdx * qSin + qdy * qCos);
        if (proj >= -16 && proj <= q1Len + u.r * 0.85 && perp <= q1HalfW + u.r * 0.75) {
          q1Hit = true;
          damage(u, q1Dmg, h, { skill: true, dmgType: "phys" });
          addParticles(u.x, u.y - 10, 9, "#e2e8f0", 180, 0.35, 4);
        }
      });
      if (q1Hit) {
        h.yoneQStacks = Math.min(2, (h.yoneQStacks || 0) + 1);
        h.yoneQStackUntil = G.time + 6.0;
        if (h.yoneQStacks >= 2 && h.isPlayer) addText(h.x, h.y - 14, "🌪️ 旋風就緒", "#7dd3fc", true);
      }
      G.aoes.push({ kind: "yoneThrust", x: h.x, y: h.y, angle: aim.angle, len: q1Len, halfW: q1HalfW, t: 0, dur: 0.18, team: h.team, source: h });
      if (h.isPlayer) sfx("cast");
    }
  } else if (key === "q" && arch === "peach") {
    // 白蘿蔔（任務六十六：加大彈體半徑 14->22、調高 AP 係數、命中敵方英雄附帶範圍濺射）
    h.facing = aim.angle;
    G.projectiles.push({ kind: "peachTurnip", team: h.team, source: h, target: null,
      x: h.x + Math.cos(aim.angle) * 24, y: h.y - 12 + Math.sin(aim.angle) * 24,
      vx: Math.cos(aim.angle) * 780, vy: Math.sin(aim.angle) * 780,
      angle: aim.angle, radius: 22, life: 420 / 780,
      dmg: (52 + 0.48 * s.ap) * rm, heal: (54 + 0.42 * s.ap) * rm,
      pierceMinions: true, hitIds: {}, passiveTriggered: false,
      color: "#ffffff", skill: true, dmgType: "magic" });
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "melee") {
    // 斷空斬（任務九）：75+0.78ad；E 連段強化 +20%（消耗）；帶標記目標額外定身 0.5s
    h.facing = aim.angle; h.atkAnim = 0.3; h.atkAnimAngle = aim.angle;
    var qDmg = (68 + 0.68 * s.ad) * rm;   // 任務四十五劍士 Q 上調並附目標最大生命 3.5%
    if (G.time < (h.comboBoostUntil || 0)) { qDmg *= 1.20; h.comboBoostUntil = 0; }
    enemyUnitsOf(h.team).forEach(function (u) {
      if (dist(h, u) - u.r > 140) return;   // 瞄準 aimRadius 150，實際判定小 10（沿用既有慣例）
      var ad = Math.abs(angDiff(Math.atan2(u.y - h.y, u.x - h.x), aim.angle));
      if (ad > 1.0) return;
      var qMaxHpExtra = (u.maxHp || 0) * 0.035;
      if (u.kind === "minion" || u.kind === "monster") qMaxHpExtra = Math.min(120, qMaxHpExtra);
      damage(u, qDmg + qMaxHpExtra, h, { skill: true, dmgType: "phys" });
      if (u.alive && G.time < (u.swordMarkUntil || 0)) {
        applyStun(u, 0.5, "定身");
      }
      addParticles(u.x, u.y - 10, 9, TEAM[h.team].light, 180, 0.35, 4);
    });
    G.aoes.push({ kind: "slash", x: h.x, y: h.y, r: 160, angle: aim.angle, arc: 2.0, t: 0, dur: 0.26, team: h.team });
    if (h.isPlayer) sfx("cast");
  } else if (key === "q" && arch === "tank") {
    // 重力鐵鉤（任務六十七/六十八/七十布里克）：射程 312、速度 640，出鉤至收回期間鎖移動，命中拉回身前＋暈眩 0.45s
    h.facing = aim.angle; h.moving = false;
    h.brickHookActive = true;
    var hCos = Math.cos(aim.angle), hSin = Math.sin(aim.angle);
    G.projectiles.push({ kind: "brickHook", team: h.team, source: h, target: null,
      x: h.x + hCos * 22, y: h.y - 8 + hSin * 22,
      vx: hCos * 640, vy: hSin * 640, angle: aim.angle,
      ox: h.x, oy: h.y, maxDist: def.aimLength || 312, traveled: 0,
      radius: 18, life: (def.aimLength || 312) / 640 + 0.05,
      dmg: (64 + 0.50 * s.ad + 0.42 * s.ap) * rm, state: "out", hooked: null,
      pullSpeed: 1050, color: "#facc15", skill: true, dmgType: "magic" });
    addParticles(h.x + hCos * 22, h.y - 8 + hSin * 22, 10, "#fde047", 150, 0.3, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "w" && arch === "mage") {
    // 曜光法球（任務六十八/七十/七十一莉安格）：直線射程 340、速度 640，命中或到終點爆開半徑 60 造成 (75 + 0.55 AP)*rm＋暈眩 0.90s
    h.facing = aim.angle;
    var wCos = Math.cos(aim.angle), wSin = Math.sin(aim.angle);
    G.projectiles.push({ kind: "lianggeOrb", team: h.team, source: h, target: null,
      x: h.x + wCos * 22, y: h.y - 8 + wSin * 22,
      vx: wCos * 640, vy: wSin * 640, angle: aim.angle,
      traveled: 0, maxDist: def.aimLength || 340, radius: 18, blastR: def.aimRadius || 60,
      life: (def.aimLength || 340) / 640 + 0.05, dmg: (75 + 0.55 * s.ap) * rm,
      castId: castId, color: "#f5d0fe", skill: true, dmgType: "magic" });
    addParticles(h.x + wCos * 22, h.y - 8 + wSin * 22, 10, "#e879f9", 150, 0.35, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "w" && arch === "tank") {
    // 超頻推進（任務六十七布里克）：無硬直、移速 +10%、護盾 (80 + 8% maxHp)*rm，持續 2.5s
    h.speedBuffFactor = Math.max(
      G.time < (h.speedBuffUntil || 0) ? (h.speedBuffFactor || 0) : 0, 0.10);
    h.speedBuffUntil = G.time + 2.5;
    addShield(h, Math.round((80 + h.maxHp * 0.08) * rm), 2.5, h);
    addParticles(h.x, h.y - 8, 22, "#38bdf8", 200, 0.5, 4.5);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius || 110, t: 0, dur: 0.38, team: h.team, source: h, selfBuff: true });
    if (h.isPlayer) sfx("cast");
  } else if (key === "w" && arch === "assassin") {
    // 任務六十六靈魂之斬（類犽凝 W）：大扇形物魔雙傷＋命中獲盾
    h.facing = aim.angle; h.atkAnim = 0.28; h.atkAnimAngle = aim.angle;
    var wPhys = (42 + 0.45 * s.ad) * rm;
    var wPct = 0.04 + (Math.max(1, skillRankOf(h, "w")) - 1) * 0.005;
    var wHitAny = false, wHitHero = false;
    enemyUnitsOf(h.team).forEach(function (u) {
      if (isKongFlying(u) || dist(h, u) - u.r > 175) return;
      var ad = Math.abs(angDiff(safeAngleTo(h, u, aim.angle), aim.angle));
      if (ad > 1.15) return;
      wHitAny = true;
      if (u.kind === "hero") wHitHero = true;
      damage(u, wPhys, h, { skill: true, dmgType: "phys" });
      if (u.alive) {
        var maxHpDmg = (u.maxHp || 0) * wPct;
        if (u.kind !== "hero") maxHpDmg = Math.min(150, maxHpDmg);
        damage(u, maxHpDmg, h, { skill: true, dmgType: "magic" });
      }
      addParticles(u.x, u.y - 10, 10, "#e11d48", 200, 0.38, 4);
    });
    if (wHitAny) {
      var wShield = wHitHero ? (85 + 0.55 * s.ad) * rm : (48 + 0.35 * s.ad) * rm;
      addShield(h, wShield, 2.0, h);
    }
    G.aoes.push({ kind: "yoneWSlash", x: h.x, y: h.y, r: 175, angle: aim.angle, arc: 2.3, t: 0, dur: 0.28, team: h.team, source: h });
    if (h.isPlayer) sfx("cast");
  } else if (key === "w" && arch === "kong") {
    // 翻滾衝撞（任務十；任務十一減速縮距）：翻滾 108（450*0.24，速度 -40% 更厚重），
    // 路徑/終點半徑 95 敵人 35+0.35ad 物理（每單位一次，updateHeroCommon 以 dashHitSet 去重結算）
    var ka = aim.angle;
    h.facing = ka;
    h.dashTime = 0.24; h.dashVx = Math.cos(ka) * 450; h.dashVy = Math.sin(ka) * 450;
    h.dashHitSet = []; h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
    spawnDashAfterimage(h, h.x, h.y, ka); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.06;
    addParticles(h.x, h.y, 16, "#d6a05a", 160, 0.4, 4);
    if (h.isPlayer) sfx("dash");
  } else if (key === "w" && arch === "peach") {
    // 碧姬撞撞（任務二十六；二十七擊退 100 沿施放方向）：衝刺 165（750*0.22），
    // 撞敵英雄/終點/建築/邊界引爆半徑 90；衝刺狀態寫入施放方向單位向量
    h.facing = aim.angle;
    h.dashTime = 0.22; h.dashVx = Math.cos(aim.angle) * 750; h.dashVy = Math.sin(aim.angle) * 750;
    h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
    spawnDashAfterimage(h, h.x, h.y, aim.angle); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.055;
    h.peachDash = { angle: aim.angle, dirX: Math.cos(aim.angle), dirY: Math.sin(aim.angle),
                    rm: rm, ap: s.ap };
    addParticles(h.x, h.y, 18, "#f9a8d4", 180, 0.4, 4);
    if (h.isPlayer) sfx("dash");
  } else if (key === "w" && arch === "samus") {
    // 變形球炸彈（任務二十八）：翻滾 175（795*0.22，夾 WORLD/建築碰撞由
    // updateHeroCommon 處理），起點留定時炸彈（引信 0.50s 任務三十、半徑 95，
    // updateAoes 結算爆炸＋25% 緩速 1.2s、命中英雄觸發被動）
    h.facing = aim.angle;
    G.aoes.push({ kind: "samusBomb", x: h.x, y: h.y, r: 95, t: 0, dur: 0.50,   // 任務三十引信 0.75->0.50
      team: h.team, source: h, dmg: (82 + 0.46 * s.ap) * rm, fired: false });   // 任務四十三薩姆斯 W 下修
    h.dashTime = 0.22; h.dashVx = Math.cos(aim.angle) * (175 / 0.22);
    h.dashVy = Math.sin(aim.angle) * (175 / 0.22);
    h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
    spawnDashAfterimage(h, h.x, h.y, aim.angle); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.055;
    addParticles(h.x, h.y, 18, "#f97316", 180, 0.4, 4);
    addParticles(h.x, h.y, 10, "#38bdf8", 130, 0.4, 3.5);
    if (h.isPlayer) sfx("dash");
  } else if (key === "w" && arch === "fox") {
    // 火狐幻影（任務三十二）：185px / 0.09 秒極速突進，updateHeroCommon
    // 以小步進結算路徑傷害（每敵一次）、建築阻擋與淡藍殘影
    h.facing = aim.angle;
    h.dashTime = 0.09;
    h.dashVx = Math.cos(aim.angle) * (185 / 0.09);
    h.dashVy = Math.sin(aim.angle) * (185 / 0.09);
    h.dashHitSet = []; h.dashHitDone = false;
    h.foxDash = { angle: aim.angle, rm: rm, ad: s.ad, traveled: 0, afterimages: 0 };
    G.aoes.push({ kind: "foxAfterimage", x: h.x, y: h.y, angle: aim.angle,
                  t: 0, dur: 0.30, team: h.team });
    h.foxDash.afterimages = 1;
    addParticles(h.x, h.y, 18, "#38bdf8", 190, 0.4, 4);
    addParticles(h.x, h.y, 10, "#fb923c", 140, 0.35, 3.5);
    if (h.isPlayer) sfx("dash");
  } else if (key === "w" && arch === "sheik") {
    // 瞬身踢（任務三十四；三十五 235->255）：255px / 0.11 秒突進，updateHeroCommon 小步進
    // 結算路徑傷害＋引爆基礎印記（每敵一次）、建築阻擋與紫青殘影
    h.facing = aim.angle;
    h.dashTime = 0.11;
    h.dashVx = Math.cos(aim.angle) * (255 / 0.11);
    h.dashVy = Math.sin(aim.angle) * (255 / 0.11);
    h.dashHitSet = []; h.dashHitDone = false;
    h.sheikDash = { kind: "w", angle: aim.angle, rm: rm, ad: s.ad,
                    traveled: 0, afterimages: 1 };
    G.aoes.push({ kind: "sheikAfterimage", x: h.x, y: h.y, angle: aim.angle,
                  t: 0, dur: 0.28, team: h.team });
    addParticles(h.x, h.y, 16, "#a855f7", 180, 0.4, 4);
    addParticles(h.x, h.y, 10, "#2dd4bf", 130, 0.35, 3.5);
    if (h.isPlayer) sfx("dash");
  } else if (key === "w" && arch === "melee") {
    // 震地裂斬（任務九）：70+0.70ad、40% 緩速 1.5s + 標記、自身護盾 45+0.35ad 1.8s
    var R = def.aimRadius;   // 145，讀 ARCHETYPES 與指示器同步
    var dmgW = (60 + 0.56 * s.ad) * rm;   // 任務四十五劍士 W 上調
    addShield(h, (45 + 0.35 * s.ad) * rm, 1.8, h);
    enemyUnitsOf(h.team).forEach(function (u) {
      if (dist(h, u) <= R + u.r) {
        damage(u, dmgW, h, { skill: true, dmgType: "phys" });
        applySlow(u, 0.40, 1.5);
        u.swordMarkUntil = G.time + 2.0;   // 標記 2s 供 Q 定身銜接（規格未定時長，取連段窗口）
      }
    });
    addParticles(h.x, h.y, 34, TEAM[h.team].main, 300, 0.5, 5);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: R, t: 0, dur: 0.38, team: h.team });
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "mage") {
    // 秘能反噬（任務六十八莉安格）：0s 硬直獲得護盾 (85+0.55AP)*rm 3s，破盾於周圍 155 爆發 (95+0.68AP)*rm＋20% 緩速 1.2s
    addShield(h, Math.round((85 + 0.55 * s.ap) * rm), 3.0, h);
    h.mageEShieldUntil = G.time + 3.0;
    h.mageEBacklashDmg = (95 + 0.68 * s.ap) * rm;
    h.mageECastId = castId;
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius || 155, t: 0, dur: 0.35, team: h.team, source: h, selfBuff: true });
    addParticles(h.x, h.y - 8, 22, "#e879f9", 190, 0.45, 4.5);
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "assassin") {
    // 任務六十六靈魂解放（類犽凝 E）：留下錨點並突進 165，期間記錄對敵方英雄傷害，再按 E 或到期瞬回引爆 25%-30% 真傷
    var ea = aim.angle;
    h.facing = ea;
    h.yoneE = { ox: h.x, oy: h.y, t: 0, dur: 4.5, marks: {}, rank: skillRankOf(h, "e") };
    h.dashTime = 0.12; h.dashVx = Math.cos(ea) * (165 / 0.12); h.dashVy = Math.sin(ea) * (165 / 0.12);
    h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
    spawnDashAfterimage(h, h.x, h.y, ea); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.04;
    addParticles(h.x, h.y - 8, 20, "#a855f7", 190, 0.45, 4.5);
    if (h.isPlayer) sfx("dash");
  } else if (key === "e" && arch === "kong") {
    // 轟天槌擊（任務十三指定方向矩形）：0.35s 前搖站定鎖移動鎖朝向（kongLocked＋
    // updateHeroCommon 每幀校正 facing），鎖定原點/角度/長寬讀 def（任務二十四
    // aimLength 136、aimWidth 112、halfW 56），結束以 OBB 判定前方矩形
    // 100+0.95ad＋暈眩 0.95s（updateHeroCommon 結算，後方容錯不變）
    h.facing = aim.angle; h.moving = false; h.dashTime = 0;
    h.kongWindup = { active: true, t: 0, dur: 0.35, ox: h.x, oy: h.y,
                     angle: aim.angle, len: def.aimLength || 136,
                     halfW: (def.aimWidth || 112) / 2 };
    h.kongSuperArmorUntil = Math.max(h.kongSuperArmorUntil || 0, G.time + 0.4);
    h.kongSuperArmorDur = 0.4;
    addParticles(h.x, h.y - 14, 14, "#d6a05a", 140, 0.35, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "peach") {
    // 奇諾比奧防禦（任務二十六）：自身+190 內友英雄/小兵護盾 3s＋中毒反傷標記
    var toadShield = (72 + 0.52 * s.ap) * rm;   // 任務六十六碧姬 AP 強化
    var toadDps = (16 + 0.22 * s.ap) * rm;
    var toadTargets = [h].concat(G.heroes.filter(function (o) {
      return o !== h && o.alive && o.team === h.team && dist(h, o) <= 190;
    })).concat(G.minions.filter(function (m) {
      return m.alive && m.team === h.team && dist(h, m) <= 190;
    }));
    toadTargets.forEach(function (u) {
      addShield(u, toadShield, 3.0, h);
      u.toadShieldUntil = G.time + 3.0;
      u.toadOwner = h;
      u.toadDps = toadDps;
      addParticles(u.x, u.y - 12, 10, "#86efac", 130, 0.45, 4);
    });
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius, t: 0, dur: 0.45, team: h.team, source: h, selfBuff: true });
    peachTriggerPassive(h);   // 施放觸發被動（治療/護盾友方）
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "samus") {
    // 追蹤導彈（任務二十八；二十九側弧二段加速強追蹤）：出膛 ±0.45rad
    // （約 26°，依 h.samusMissileSide 左右交替）先斜衝再彎回；初速 300
    // 於前 0.55s 線性加速至 720，0.08s 後以 10.5 rad/s 追蹤 400 內最近
    // 敵方英雄（無則小兵/野怪），最長 460/存活 1.8s（任務三十縮短），命中半徑 65 爆炸
    // （updateProjectiles 結算、命中英雄觸發被動）；trail 記最近 10 點尾煙
    h.facing = aim.angle;
    var missileSide = (h.samusMissileSide === -1) ? -1 : 1;
    h.samusMissileSide = -missileSide;   // 下一發換邊交替
    var launchAngle = aim.angle + missileSide * 0.45;
    var mmz = (typeof getSamusMuzzleWorld === "function")
      ? getSamusMuzzleWorld(h, aim.angle)
      : { x: h.x + Math.cos(aim.angle) * 28, y: h.y - 14 + Math.sin(aim.angle) * 28 };
    var missileX = mmz.x, missileY = mmz.y;
    G.projectiles.push({ kind: "samusMissile", team: h.team, source: h, target: null,
      lockTarget: null, side: missileSide, aimAngle: aim.angle, launchAngle: launchAngle,
      x: missileX, y: missileY,
      vx: Math.cos(launchAngle) * 300, vy: Math.sin(launchAngle) * 300,
      angle: launchAngle, speed: 300, age: 0, dmg: (80 + 0.42 * s.ap) * rm,   // 任務四十三薩姆斯 E 下修
      radius: 10, life: 1.8, traveled: 0, maxDist: 460, trail: [{ x: missileX, y: missileY }],
      color: "#fb923c", skill: true, dmgType: "magic" });   // 任務二十九 E 傷害上調
    addParticles(missileX, missileY, 14, "#fb923c", 170, 0.4, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "fox") {
    // 反射罩（任務四十二；任務六十五：開啟期間反彈 6%~10% 魔法傷害給攻擊者）
    h.foxShieldUntil = G.time + 2.5;
    h.foxReflectPct = 0.06 + (Math.max(1, skillRankOf(h, "e")) - 1) * 0.01;
    addShield(h, (60 + 0.58 * s.ad) * rm, 2.5, h);
    addParticles(h.x, h.y - 8, 30, "#38bdf8", 220, 0.55, 5);
    addParticles(h.x, h.y - 8, 14, "#fb923c", 160, 0.45, 4);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius, t: 0, dur: 0.45, team: h.team, source: h, selfBuff: true });
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "sheik") {
    // 炸裂丸（任務六十五重做）：朝指定落點投擲炸裂彈（最遠 360），落地半徑 115 物理爆炸＋22% 緩速(1.5s)＋18% 減物防(3.0s)
    var btx = clamp(aim.x, 40, WORLD.w - 40), bty = clamp(aim.y, 40, WORLD.h - 40);
    var bdd = distXY(h.x, h.y, btx, bty);
    if (bdd > def.castRange) { btx = h.x + (btx - h.x) / bdd * def.castRange; bty = h.y + (bty - h.y) / bdd * def.castRange; bdd = def.castRange; }
    var bAng = (bdd > 1) ? Math.atan2(bty - h.y, btx - h.x) : h.facing;
    h.facing = bAng;
    var flyDur = Math.max(0.14, bdd / 920);
    G.projectiles.push({ kind: "sheikBomb", team: h.team, source: h, target: null,
      x: h.x, y: h.y - 10, sx: h.x, sy: h.y - 10, tx: btx, ty: bty,
      t: 0, dur: flyDur, life: flyDur + 0.1, rBlast: def.aimRadius || 115,
      dmg: (70 + 0.55 * s.ad) * rm, color: "#a855f7", skill: true, dmgType: "phys" });
    addParticles(h.x, h.y - 10, 12, "#a855f7", 150, 0.35, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "e" && arch === "tank") {
    // 震地重擊（任務六十八布里克）：固定自身前方 55 處、半徑 90 近身範圍，0.22s 蓄力預警後重擊暈眩 0.85s
    h.facing = aim.angle;
    var etx = clamp(h.x + Math.cos(aim.angle) * (def.aimLength || 55), 40, WORLD.w - 40);
    var ety = clamp(h.y + Math.sin(aim.angle) * (def.aimLength || 55), 40, WORLD.h - 40);
    h.moving = false; h.dashTime = 0;
    h.brickEWindup = { t: 0, dur: 0.22, x: etx, y: ety, r: def.aimRadius || 90, rm: rm, ad: s.ad };
    addParticles(etx, ety, 10, "#fde047", 140, 0.3, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "e") {
    // 位移距離（任務九）：遊俠翻滾 135（900*0.15）/ 劍士影襲 155（861*0.18），與 dashDist 同步
    var a = aim.angle;
    h.facing = a;
    if (arch === "melee") {
      h.dashTime = 0.18; h.dashVx = Math.cos(a) * 861; h.dashVy = Math.sin(a) * 861;
      h.dashHitSet = [];   // 路徑命中去重（updateHeroCommon 套緩速+標記）
      h.comboBoostUntil = G.time + 3.0;   // 下一次 Q 或普攻 +20%
    }
    else {
      h.dashTime = 0.15; h.dashVx = Math.cos(a) * 900; h.dashVy = Math.sin(a) * 900;
      h.rollShotUntil = G.time + 2.5;   // 2.5s 內下次普攻附帶移速 +15%/1.2s
    }
    h.dashHitDone = false; h.dashAfterimageT = 0; h.dashAfterimageCount = 0;
    spawnDashAfterimage(h, h.x, h.y, a); h.dashAfterimageCount = 1; h.dashAfterimageT = 0.05;
    addParticles(h.x, h.y, 16, "#c4b5fd", 160, 0.4, 4);
    if (h.isPlayer) sfx("dash");
  } else if (key === "r" && arch === "ranged") {
    // 狂熱齊射（任務三十七收斂）：5s 攻速+38%（heroStats）、射程+35、普攻 1.15x（basicAttack）
    h.overloadUntil = G.time + 5.0;
    addParticles(h.x, h.y - 8, 44, "#fb923c", 300, 0.6, 6);
    G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: def.aimRadius, t: 0, dur: 0.5, team: h.team, source: h, selfBuff: true });
    sfx("boom");
  } else if (key === "r" && arch === "mage") {
    // 終焉天罰（任務六十八/六十九莉安格）：距離 420、半徑 155、0.85s 擴散圓環預警後轟炸 (220 + 1.15 AP)*rm
    var tx2 = clamp(aim.x, 40, WORLD.w - 40), ty2 = clamp(aim.y, 40, WORLD.h - 40);
    var d2 = distXY(h.x, h.y, tx2, ty2);
    if (d2 > def.castRange) { tx2 = h.x + (tx2 - h.x) / d2 * def.castRange; ty2 = h.y + (ty2 - h.y) / d2 * def.castRange; }
    h.facing = Math.atan2(ty2 - h.y, tx2 - h.x);
    G.aoes.push({ kind: "meteor", x: tx2, y: ty2, r: def.aimRadius || 155, t: 0, dur: 0.85, team: h.team,
      source: h, dmg: (220 + 1.15 * s.ap) * rm, castId: castId, fired: false,
      dmgType: "magic", icon: "💥" });
    if (h.isPlayer) sfx("cast");
  } else if (key === "r" && arch === "melee") {
    // 千刃連擊（任務六十五）：0.40s 起手前搖＋地面預警提示後再斬擊
    h.meleeRWindup = { t: 0, dur: 0.40, rm: rm, ad: s.ad, radius: def.aimRadius };
    h.moving = false;
    addParticles(h.x, h.y, 14, TEAM[h.team].light, 160, 0.35, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "r" && arch === "tank") {
    // 磁力漩渦（任務六十七/六十八/六十九布里克）：0.45s 起手前搖預警 + 1.8s 吟唱（60° 扇形、半徑 175），每 0.3s 法傷＋壓制＋牽引
    h.facing = aim.angle; h.moving = false; h.dashTime = 0;
    addShield(h, Math.round((100 + h.maxHp * 0.08) * rm), 2.85, h);
    h.brickRChannel = { t: 0, windupDur: 0.45, dur: 2.25, tickT: 0, ticks: 0, angle: aim.angle,
      r: def.aimRadius || 175, halfArc: Math.PI / 6, rm: rm, ap: s.ap, ad: s.ad };
    addParticles(h.x, h.y - 8, 24, "#38bdf8", 240, 0.55, 5);
    sfx("boom");
  } else if (key === "r" && arch === "assassin") {
    // 任務六十六命運封殺（類犽凝 R）：0.40s 前搖長條預警，隨後貫穿 420 拉近擊飛暈眩 0.7s
    h.facing = aim.angle; h.moving = false; h.dashTime = 0;
    h.yoneRWindup = { t: 0, dur: 0.40, ox: h.x, oy: h.y, angle: aim.angle,
                      len: def.aimLength || 420, halfW: (def.aimWidth || 104) / 2, rm: rm, ad: s.ad };
    addParticles(h.x, h.y - 8, 18, "#e11d48", 180, 0.4, 4.5);
    if (h.isPlayer) sfx("cast");
  } else if (key === "r" && arch === "kong") {
    // 發射器空降（任務十；任務十一 castRange 1400->2600 全場支援）：落點夾制 castRange 與 WORLD 邊界；
    // cast 0.75s 吟唱霸體（+0.85s）→ fly 0.45s 插值飛行（不吃碰撞/普攻鎖定）
    // → 落地半徑 170 造成 180+1.20ad + 35% 緩速 1.5s（updateHeroCommon 結算）
    var ltx = clamp(aim.x, 46, WORLD.w - 46), lty = clamp(aim.y, 60, WORLD.h - 60);
    var ld = distXY(h.x, h.y, ltx, lty);
    if (ld > def.castRange) { ltx = h.x + (ltx - h.x) / ld * def.castRange; lty = h.y + (lty - h.y) / ld * def.castRange; }
    ltx = clamp(ltx, 46, WORLD.w - 46); lty = clamp(lty, 60, WORLD.h - 60);
    h.facing = Math.atan2(lty - h.y, ltx - h.x); h.moving = false;
    h.kongLaunch = { phase: "cast", t: 0, castDur: 0.75, flyDur: 0.45,
                     startX: h.x, startY: h.y, targetX: ltx, targetY: lty };
    h.kongSuperArmorUntil = Math.max(h.kongSuperArmorUntil || 0, G.time + 0.85);
    h.kongSuperArmorDur = 1.2;
    addParticles(h.x, h.y - 8, 30, "#fb923c", 220, 0.55, 5);
    if (h.isPlayer) sfx("cast");
  } else if (key === "r" && arch === "peach") {
    // 碧姬綻放（任務二十六）：吟唱 1s 鎖移動（updateHeroCommon 結算完成；
    // 暈眩/擊退/睡眠/死亡/瞬移中斷，普通傷害不中斷），完成睡眠+3 桃
    h.moving = false; h.dashTime = 0; h.peachDash = null;
    h.peachChannelR = { t: 0, dur: 1.0, rm: rm, ap: s.ap };
    addParticles(h.x, h.y - 10, 30, "#f9a8d4", 200, 0.6, 5);
    addParticles(h.x, h.y - 10, 16, "#fde047", 140, 0.55, 4);
    if (h.isPlayer) sfx("cast");
  } else if (key === "r" && arch === "samus") {
    // 零式雷射光線（任務二十八；二十九縮短加寬）：原地 2.6s 鎖移動，
    // 每 0.2s 共 13 跳矩形 440x80 OBB 結算（updateHeroCommon）；
    // targetAngle 由玩家按住 R 拖曳（ui）或 AI 追蹤更新，實際 angle 以
    // SAMUS_BEAM_TURN_RATE (0.70 rad/s) 上限轉向；暈眩/擊退/睡眠/死亡/瞬移中斷，普通傷害不中斷
    h.facing = aim.angle; h.moving = false; h.dashTime = 0;
    h.samusBeam = { active: true, t: 0, dur: 2.6, tickT: 0, ticks: 0,
      angle: aim.angle, targetAngle: aim.angle, len: 440, halfW: 40,
      turnRate: SAMUS_BEAM_TURN_RATE,
      rm: rm, ap: s.ap };
    addShield(h, Math.round((90 + 0.10 * h.maxHp + 0.45 * s.ap) * rm), 3.2, h);
    addParticles(h.x, h.y - 10, 30, "#38bdf8", 240, 0.55, 5);
    addParticles(h.x, h.y - 10, 16, "#ffffff", 160, 0.45, 4);
    sfx("boom");
  } else if (key === "r" && arch === "fox") {
    // 阿爾溫號五段三輪轟炸（任務三十五，移除戰機）：施放點固定
    // 460x120 矩形切 5 段（重疊 8），每輪 0/.16/.32/.48/.64s 由近
    // 到遠推進、輪間隔 1s，共 3 輪 15 段（updateHeroCommon 結算）；
    // 期間不鎖移動/普攻/技能
    h.facing = aim.angle;
    h.foxSquadron = { t: 0, dur: 3.0, waves: 0,
      waveTimes: [0, 0.16, 0.32, 0.48, 0.64,
                  1, 1.16, 1.32, 1.48, 1.64,
                  2, 2.16, 2.32, 2.48, 2.64],
      segments: [[0, 100], [92, 192], [184, 284], [276, 376], [368, 460],
                 [0, 100], [92, 192], [184, 284], [276, 376], [368, 460],
                 [0, 100], [92, 192], [184, 284], [276, 376], [368, 460]],
      ox: h.x, oy: h.y, angle: aim.angle, len: 460, halfW: 60,
      rm: rm, ad: s.ad };
    addParticles(h.x, h.y - 10, 34, "#fb923c", 260, 0.6, 5);
    addParticles(h.x, h.y - 10, 18, "#38bdf8", 190, 0.5, 4);
    sfx("boom");
  } else if (key === "r" && arch === "sheik") {
    // 影舞瞬殺（任務三十四）：朝方向突刺最遠 290，優先範圍內敵方英雄
    // （投影 -20..290、垂直距 <=95 取最近投影；隱匿英雄不作指向目標），
    // 其次其他敵方單位；無目標突刺滿 290。0.32 秒內 3 斬，最後一斬
    // 1.22 倍引爆印記；突進移動受建築阻擋（sheikDash 小步進）
    h.facing = aim.angle;
    var rCos = Math.cos(aim.angle), rSin = Math.sin(aim.angle);
    var rushTarget = null, rushProj = 1e9;
    [true, false].forEach(function (heroOnly) {
      if (rushTarget) return;
      enemyUnitsOf(h.team).forEach(function (u) {
        if (isKongFlying(u) || sheikIsStealthed(u)) return;
        if (heroOnly !== (u.kind === "hero")) return;
        var udx = u.x - h.x, udy = u.y - h.y;
        var proj = udx * rCos + udy * rSin;
        var perp = Math.abs(-udx * rSin + udy * rCos);
        if (proj >= -20 && proj <= 290 && perp <= 95 && proj < rushProj) {
          rushProj = proj; rushTarget = u;
        }
      });
    });
    var rushDist = rushTarget ? clamp(rushProj - 26, 30, 290) : 290;
    h.dashTime = Math.max(0.07, rushDist / 1750);
    h.dashVx = rCos * (rushDist / h.dashTime);
    h.dashVy = rSin * (rushDist / h.dashTime);
    h.dashHitSet = []; h.dashHitDone = false;
    h.sheikDash = { kind: "r", angle: aim.angle, rm: rm, ad: s.ad,
                    traveled: 0, afterimages: 1 };
    h.sheikRush = { t: 0, dur: 0.32, slashes: 0, angle: aim.angle,
                    target: rushTarget, rm: rm, ad: s.ad };
    G.aoes.push({ kind: "sheikAfterimage", x: h.x, y: h.y, angle: aim.angle,
                  t: 0, dur: 0.28, team: h.team });
    addParticles(h.x, h.y - 10, 30, "#a855f7", 260, 0.55, 5);
    addParticles(h.x, h.y - 10, 16, "#2dd4bf", 190, 0.5, 4);
    sfx("boom");
  }
  // 任務十一劍士被動連斬劍意：施放任意技能成功後，4s 內下次普攻命中觸發（basicAttack 消耗）
  if (arch === "melee") h.meleePassiveUntil = G.time + 4;
  // 任務三十二火狐被動：任一主動技能施放成功開啟 3 秒連攜窗
  if (arch === "fox") foxOpenCombo(h);
  armOmniWeapon(h);   // 任務三十六全能武器：放技武裝下次普攻
  if (!skipCastLock && typeof SKILL_CAST_LOCKS !== "undefined") {
    var cLock = SKILL_CAST_LOCKS[arch + ":" + key] || 0;
    if (cLock > 0) applyCastLock(h, cLock);
  }
  return true;
}
/* 任務二十六碧姬 W 爆炸（二十七擊退 50->100）：半徑 90 非建築/非飛行
   敵單位魔法傷＋統一沿施放衝刺 angle 擊退 100（不再放射；knockbackUnit
   邊界/建築/泉水禁區保護）＋0.65s 暈眩（applyStun 尊重霸體）；
   命中任一敵人觸發被動（同次技能 1 次）。 */
function peachExplodeW(h) {
  if (!h || !h.peachDash) return;
  var dash = h.peachDash;
  h.peachDash = null; h.dashTime = 0;
  var dmg = (64 + 0.56 * dash.ap) * dash.rm;   // 任務六十六碧姬 AP 強化
  var hitAny = false;
  enemyUnitsOf(h.team).forEach(function (u) {
    if (isKongFlying(u)) return;
    if (dist(h, u) > 90 + u.r * 0.5) return;
    hitAny = true;
    damage(u, dmg, h, { skill: true, dmgType: "magic" });
    if (u.alive) {
      knockbackUnit(h, u, 100, dash.angle);   // 任務二十七：沿施放方向統一擊退 100
      applyStun(u, 0.65, "暈眩");
    }
    addParticles(u.x, u.y - 10, 12, "#f9a8d4", 200, 0.4, 4);
  });
  G.aoes.push({ kind: "peachBump", x: h.x, y: h.y, r: 90, angle: dash.angle, t: 0, dur: 0.42, team: h.team });
  addParticles(h.x, h.y - 8, 30, "#f472b6", 260, 0.55, 5);
  addParticles(h.x, h.y - 8, 16, "#fde047", 180, 0.5, 4);
  if (hitAny) peachTriggerPassive(h);
  sfx("boom");
  if (!reducedMotion && dist(h, G.player) < 700) G.cam.shake = Math.max(G.cam.shake, 6);
}
/* 任務二十六大桃子落點：周圍半徑 85–155、間隔 120 度；夾 WORLD、避建築
   碰撞與敵方泉水禁區，角度/半徑多組嘗試找合法點，找不到用推開後夾制點 */
function peachPickupPos(h, angle) {
  var foeFountain = FOUNTAIN_POS[enemyOf(h.team)];
  var radii = [118, 96, 146, 86, 154];
  var offsets = [0, 0.52, -0.52, 1.05, -1.05, 1.57, -1.57, 2.09, -2.09, 2.62, -2.62, 3.14];
  for (var i = 0; i < offsets.length; i++) {
    for (var j = 0; j < radii.length; j++) {
      var x = h.x + Math.cos(angle + offsets[i]) * radii[j];
      var y = h.y + Math.sin(angle + offsets[i]) * radii[j];
      if (x < 46 || x > WORLD.w - 46 || y < 60 || y > WORLD.h - 60) continue;
      if (distXY(x, y, foeFountain.x, foeFountain.y) < FOUNTAIN_BAN_R) continue;
      var blocked = G.structures.some(function (st) {
        return st.alive && distXY(x, y, st.x, st.y) < st.r + 26;
      });
      if (!blocked) return { x: x, y: y };
    }
  }
  var fx = clamp(h.x + Math.cos(angle) * 118, 46, WORLD.w - 46);
  var fy = clamp(h.y + Math.sin(angle) * 118, 60, WORLD.h - 60);
  var fd = distXY(fx, fy, foeFountain.x, foeFountain.y);
  if (fd < FOUNTAIN_BAN_R && fd > 0.01) {
    fx = clamp(foeFountain.x + (fx - foeFountain.x) / fd * FOUNTAIN_BAN_R, 46, WORLD.w - 46);
    fy = clamp(foeFountain.y + (fy - foeFountain.y) / fd * FOUNTAIN_BAN_R, 60, WORLD.h - 60);
  }
  return { x: fx, y: fy };
}
/* 任務二十六碧姬 R 吟唱完成：260 內敵單位（排飛行）睡眠 2s（尊重霸體）＋
   周圍生成 3 顆大桃子（G.pickups，存活 8s）＋觸發被動 */
function peachCompleteR(h, channel) {
  var slept = false;
  var rDmg = (50 + 0.45 * channel.ap) * channel.rm;
  enemyUnitsOf(h.team).forEach(function (u) {
    if (isKongFlying(u)) return;
    if (dist(h, u) > 260 + u.r * 0.5) return;
    damage(u, rDmg, h, { skill: true, isUlt: true, dmgType: "magic" });
    if (u.alive && applySleep(u, 2.0)) {
      slept = true;
    }
  });
  if (!G.pickups) G.pickups = [];
  var baseAngle = h.facing + Math.PI / 2;
  for (var i = 0; i < 3; i++) {
    var pos = peachPickupPos(h, baseAngle + i * Math.PI * 2 / 3);
    G.pickups.push({ kind: "peachPickup", team: h.team, x: pos.x, y: pos.y, r: 26,
      heal: (155 + 0.85 * channel.ap) * channel.rm, source: h,   // 任務六十六碧姬 AP 強化
      born: G.time, expires: G.time + 8.0, alive: true });
    addParticles(pos.x, pos.y - 10, 14, "#f9a8d4", 150, 0.5, 4);
  }
  G.aoes.push({ kind: "peachBloom", x: h.x, y: h.y, r: 260, t: 0, dur: 0.7, team: h.team });
  addParticles(h.x, h.y - 10, 46, "#f472b6", 320, 0.8, 6);
  addParticles(h.x, h.y - 10, 26, "#fde047", 220, 0.7, 5);
  peachTriggerPassive(h);
  sfx("boom");
  return slept;
}
/* 任務二十六大桃子拾取更新：8s 到期消失；友方英雄優先於小兵，
   dist<=26+u.r 拾取並 healHero（受重傷/泉水禁療影響） */
function updatePickups(dt) {
  if (!G.pickups) G.pickups = [];
  for (var i = G.pickups.length - 1; i >= 0; i--) {
    var pk = G.pickups[i];
    if (!pk.alive || G.time >= pk.expires) { G.pickups.splice(i, 1); continue; }
    var picker = null;
    G.heroes.forEach(function (u) {
      if (!picker && u.alive && u.team === pk.team && dist(pk, u) <= 26 + u.r) picker = u;
    });
    if (!picker) G.minions.forEach(function (u) {
      if (!picker && u.alive && u.team === pk.team && dist(pk, u) <= 26 + u.r) picker = u;
    });
    if (picker) {
      healHero(picker, pk.heal, pk.source);
      addParticles(pk.x, pk.y - 12, 22, "#f9a8d4", 190, 0.55, 5);
      addParticles(pk.x, pk.y - 12, 12, "#86efac", 130, 0.5, 4);
      if (picker.isPlayer) sfx("cast");
      G.pickups.splice(i, 1);
    }
  }
}
function updateProjectiles(dt) {
  var trailCap = LOW_FX ? 4 : 6;
  for (var i = G.projectiles.length - 1; i >= 0; i--) {
    var p = G.projectiles[i];
    p.life -= dt;
    var dead = p.life <= 0;
    if (p.kind !== "samusMissile") {
      if (!p.trail) p.trail = [];
      p.trail.push({ x: p.x, y: p.y });
      while (p.trail.length > trailCap) p.trail.shift();
    }
    if (p.target) {
      if (!p.target.alive) dead = true;
      else {
        var tx = p.target.x, ty = p.target.y - (p.target.kind === "tower" ? 40 : 10);
        var d = distXY(p.x, p.y, tx, ty);
        var step = p.speed * dt;
        if (d <= step + p.target.r * 0.55) {
          var hitDmg = p.dmg;
          if (p.source && p.source.kind === "hero" && p.kind === "basic" &&
              (p.target.kind === "tower" || p.target.kind === "nexus"))
            hitDmg *= p.foxTriple ? 0.65 : 1.25;   // 任務三十二：火狐三連打建築 0.65 倍，不吃普攻拆塔加成
          // 任務九破甲標記（任務三十五 +18%->+15%）：目標帶遊俠 W 標記時普攻主傷害 +15%
          if (p.kind === "basic" && p.target.armorBreakBy === p.source &&
              G.time < (p.target.armorBreakUntil || 0)) hitDmg *= 1.15;
          damage(p.target, hitDmg, p.source, { lifesteal: p.lifesteal, skill: p.skill, crit: p.crit,
            basic: p.kind === "basic", dmgType: p.dmgType || "phys", towerStacks: p.towerStacks });
          // 任務二十：塔連擊第 3 發起的 5% 最大生命真傷（無視物防；護盾可吸收）
          if (p.towerTrueDmg > 0 && p.target.alive)
            damage(p.target, p.towerTrueDmg, p.source, { dmgType: "true" });
          if (p.kind === "basic") rangedStackOnHit(p.source);   // 任務十一遊俠被動疊專注
          // 任務九連弩附傷：分開結算（onHit 防附傷遞迴；建築走 damage() 防爆擊/無兵減傷閘門）
          if (p.onHitDmg > 0 && p.target.alive)
            damage(p.target, p.onHitDmg, p.source, { dmgType: "phys", onHit: true });
          addParticles(tx, ty, p.kind === "tower" ? 10 : 6, p.color, 140, 0.35, 4);
          dead = true;
        } else {
          p.angle = Math.atan2(ty - p.y, tx - p.x);   // 任務三十三：記錄飛行方向供短光束旋轉
          p.x += (tx - p.x) / d * step; p.y += (ty - p.y) / d * step;
        }
      }
    } else if (p.kind === "sheikNeedle") {
      // 任務三十五希克飛針穿透：穿敵我小兵與野怪不消失（敵方小兵/野怪
      // 50% 傷、不疊印記；友方小兵不受傷，hitIds 防同一單位重複結算）；
      // 命中第一個敵方英雄 100% 傷＋疊 1 層印記（單次 Q 最多 2 層由
      // castCounts 把關）並消失。同幀多單位重疊時依沿飛針方向投影由近
      // 到遠結算，確保英雄前方的小兵先被穿透、英雄後方單位不被波及。
      // 不打建築，飛滿 340 消失。
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!p.hitIds) p.hitIds = {};
      var needleCos = Math.cos(p.angle || 0), needleSin = Math.sin(p.angle || 0);
      var needleHits = [];
      var needleUnits = G.heroes.concat(G.minions);
      (G.monsters || []).forEach(function (mon) { if (mon && mon.alive) needleUnits.push(mon); });
      needleUnits.forEach(function (nu) {
        if (!nu.alive || nu === p.source || isKongFlying(nu)) return;
        if (nu.kind === "hero" && nu.team === p.team) return;   // 友方英雄不擋針
        if (distXY(p.x, p.y, nu.x, nu.y - 8) > p.radius + nu.r) return;
        if (p.hitIds[sheikUidOf(nu)]) return;
        needleHits.push({ u: nu, proj: nu.x * needleCos + nu.y * needleSin });
      });
      needleHits.sort(function (a, b) { return a.proj - b.proj; });
      for (var nj = 0; nj < needleHits.length; nj++) {
        var nu = needleHits[nj].u;
        p.hitIds[sheikUidOf(nu)] = true;
        if (nu.kind === "hero") {
          damage(nu, p.dmg, p.source, { skill: true, dmgType: "phys" });
          if (nu.alive) sheikAddMark(p.source, nu, p.castCounts);
          addParticles(nu.x, nu.y - 10, 9, "#a855f7", 170, 0.35, 4);
          addParticles(nu.x, nu.y - 10, 5, "#2dd4bf", 120, 0.3, 3.5);
          dead = true; break;
        }
        if (nu.team !== p.team) {   // 敵方小兵/中立野怪：50% 傷、任務六十五改回可疊印記、不消失
          damage(nu, p.dmg * 0.5, p.source, { skill: true, dmgType: "phys" });
          if (nu.alive) sheikAddMark(p.source, nu, p.castCounts);
          addParticles(nu.x, nu.y - 10, 6, "#a855f7", 140, 0.3, 3.5);
          addParticles(nu.x, nu.y - 10, 4, "#2dd4bf", 100, 0.28, 3);
        }
        // 友方小兵：直接穿透、不受傷、不疊印記
      }
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    } else if (p.kind === "peachTurnip") {
      // 任務二十七白蘿蔔穿透小兵：敵我小兵吃 50% 效果不消失（hitIds 防
      // 重複、淡粒子繼續飛）；命中第一個敵方英雄（或中立野怪）100% 消失，
      // 友方英雄全額治療消失（排自身/飛行）；passiveTriggered 整發被動 1 次
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!p.hitIds) p.hitIds = {};
      var turnipUnits = G.heroes.concat(G.minions);
      (G.monsters || []).forEach(function (mon) { if (mon && mon.alive) turnipUnits.push(mon); });
      for (var tj = 0; tj < turnipUnits.length; tj++) {
        var tu = turnipUnits[tj];
        if (!tu.alive || tu === p.source || isKongFlying(tu)) continue;
        if (distXY(p.x, p.y, tu.x, tu.y - 8) > p.radius + tu.r) continue;
        var isMinion = tu.kind === "minion";
        if (isMinion) {
          if (!tu._turnipUid) tu._turnipUid = ++peachTurnipUidSeq;
          if (p.hitIds[tu._turnipUid]) continue;
          p.hitIds[tu._turnipUid] = true;
        }
        if (tu.team !== p.team) {
          damage(tu, isMinion ? p.dmg * 0.5 : p.dmg, p.source, { skill: true, dmgType: "magic" });
          if (tu.alive) applySlow(tu, isMinion ? 0.15 : 0.30, 1.8);
          addParticles(tu.x, tu.y - 10, isMinion ? 6 : 12, "#ffffff", 150, 0.35, 3.5);
          addParticles(tu.x, tu.y - 10, isMinion ? 4 : 8, "#86efac", 115, 0.35, 3.5);
          if (!isMinion) {
            enemyUnitsOf(p.team).forEach(function (su) {
              if (su === tu || isKongFlying(su)) return;
              if (distXY(p.x, p.y, su.x, su.y) <= 68 + su.r * 0.5) {
                damage(su, p.dmg * 0.75, p.source, { skill: true, dmgType: "magic" });
                if (su.alive) applySlow(su, 0.22, 1.5);
              }
            });
            G.aoes.push({ kind: "ring", x: p.x, y: p.y, r: 68, t: 0, dur: 0.32, team: p.team });
          }
        } else {
          healHero(tu, isMinion ? p.heal * 0.5 : p.heal, p.source);
          var spdFactor = isMinion ? 0.11 : 0.22;
          var curSpd = G.time < (tu.speedBuffUntil || 0) ? (tu.speedBuffFactor || 0) : 0;
          if (spdFactor >= curSpd) {
            tu.speedBuffFactor = spdFactor;
            tu.speedBuffUntil = G.time + 2.0;
          }
          addParticles(tu.x, tu.y - 12, isMinion ? 7 : 14, "#86efac", 135, 0.45, 3.5);
        }
        if (!p.passiveTriggered) {
          p.passiveTriggered = true;
          peachTriggerPassive(p.source);
        }
        if (!isMinion) { dead = true; break; }
      }
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    } else if (p.kind === "samusCharge") {
      // 任務二十八蓄能能量球：穿透敵方小兵 60% 傷害不消失（hitIds 防重），
      // 命中第一個敵方英雄（或野怪）全額消失＋觸發被動；飛滿 440 消失
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.traveled = (p.traveled || 0) + 720 * dt;
      if (!p.hitIds) p.hitIds = {};
      var chargeUnits = G.minions.concat(G.heroes);
      (G.monsters || []).forEach(function (mon) { if (mon && mon.alive) chargeUnits.push(mon); });
      for (var cj = 0; cj < chargeUnits.length; cj++) {
        var cu = chargeUnits[cj];
        if (!cu.alive || cu.team === p.team || isKongFlying(cu)) continue;
        if (distXY(p.x, p.y, cu.x, cu.y - 8) > p.radius + cu.r) continue;
        if (cu.kind === "minion") {
          if (!cu._samusUid) cu._samusUid = ++samusUidSeq;
          if (p.hitIds[cu._samusUid]) continue;
          p.hitIds[cu._samusUid] = true;
          damage(cu, p.dmg * 0.6, p.source, { skill: true, dmgType: "magic" });
          addParticles(cu.x, cu.y - 10, 7, "#38bdf8", 150, 0.35, 4);
        } else {
          damage(cu, p.dmg, p.source, { skill: true, dmgType: "magic" });
          if (cu.alive && p.fullCharge) applySlow(cu, 0.05, 1.5);   // 任務六十五：蓄滿命中附加 5% 緩速 1.5s
          if (cu.kind === "hero") samusTriggerPassive(p.source);
          addParticles(cu.x, cu.y - 10, p.fullCharge ? 26 : 14, "#38bdf8", 240, 0.5, 5);
          addParticles(cu.x, cu.y - 10, 10, "#ffffff", 170, 0.4, 4);
          if (p.fullCharge && !reducedMotion)
            G.cam.shake = Math.max(G.cam.shake, 5);
          dead = true; break;
        }
      }
      if (p.traveled >= (p.maxDist || 440)) dead = true;
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    } else if (p.kind === "samusMissile") {
      // 任務二十九側弧追蹤導彈：age 累積、速度前 0.55s 由 300 線性加速
      // 至 720；0.08s 後啟用 10.5 rad/s 強追蹤，鎖定 400 內最近敵方
      // 英雄（無則小兵/野怪）；trail 保留最近 10 點供漸細彎尾煙繪製；
      // 命中（或飛滿 460/存活 1.8s）半徑 65 爆炸（任務三十縮短）
      p.age = (p.age || 0) + dt;
      p.speed = p.age >= 0.55 ? 720 : 300 + (720 - 300) * (p.age / 0.55);
      var lock = null, lockD = 400;   // 任務三十 E 鎖定 460->400
      G.heroes.forEach(function (o) {
        if (!o.alive || o.team === p.team || isKongFlying(o) || sheikIsStealthed(o)) return;   // 任務三十四：導彈不鎖隱匿（爆炸 AOE 仍可波及）
        var d0 = distXY(p.x, p.y, o.x, o.y);
        if (d0 < lockD) { lockD = d0; lock = o; }
      });
      if (!lock) {
        lockD = 400;
        G.minions.forEach(function (m) {
          if (!m.alive || m.team === p.team) return;
          var d1 = distXY(p.x, p.y, m.x, m.y);
          if (d1 < lockD) { lockD = d1; lock = m; }
        });
        (G.monsters || []).forEach(function (mon) {
          if (!mon || !mon.alive) return;
          var d2 = distXY(p.x, p.y, mon.x, mon.y);
          if (d2 < lockD) { lockD = d2; lock = mon; }
        });
      }
      p.lockTarget = lock;
      if (lock && p.age >= 0.08) {
        var wantAng = safeAngleTo(p, { x: lock.x, y: lock.y - 8 }, p.angle);
        var turn = clamp(angDiff(wantAng, p.angle), -10.5 * dt, 10.5 * dt);
        p.angle += turn;
      }
      p.vx = Math.cos(p.angle) * p.speed;
      p.vy = Math.sin(p.angle) * p.speed;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.traveled = (p.traveled || 0) + p.speed * dt;
      if (!p.trail) p.trail = [];
      p.trail.push({ x: p.x, y: p.y });
      while (p.trail.length > 10) p.trail.shift();
      if (Math.random() < dt * 30)
        addParticles(p.x - Math.cos(p.angle) * 14, p.y - Math.sin(p.angle) * 14,
          1, "#fb923c", 40, 0.3, 3.5);
      var missileHit = enemyUnitsOf(p.team).some(function (u) {
        return !isKongFlying(u) && distXY(p.x, p.y, u.x, u.y - 8) <= p.radius + u.r;
      });
      if (missileHit || p.traveled >= (p.maxDist || 460) || p.life <= 0) {
        var hitHero = false;
        enemyUnitsOf(p.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          if (distXY(p.x, p.y, u.x, u.y) > 65 + u.r * 0.5) return;
          if (u.kind === "hero") hitHero = true;
          damage(u, p.dmg, p.source, { skill: true, dmgType: "magic" });
          addParticles(u.x, u.y - 10, 10, "#fb923c", 200, 0.4, 4.5);
        });
        if (hitHero) samusTriggerPassive(p.source);
        G.aoes.push({ kind: "ring", x: p.x, y: p.y, r: 65, t: 0, dur: 0.4, team: p.team });
        addParticles(p.x, p.y, 30, "#fb923c", 280, 0.55, 5);
        addParticles(p.x, p.y, 16, "#38bdf8", 200, 0.45, 4);
        sfx("boom");
        dead = true;
      }
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    } else if (p.kind === "brickHook") {
      if (!p.source || !p.source.alive) { dead = true; }
      else if (p.state === "out") {
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.traveled = (p.traveled || 0) + 640 * dt;
        var hookUnits = enemyUnitsOf(p.team);
        var hitU = null, hitD = 1e9;
        for (var hi = 0; hi < hookUnits.length; hi++) {
          var hu = hookUnits[hi];
          if (isKongFlying(hu)) continue;
          var hd = distXY(p.x, p.y, hu.x, hu.y - 8);
          if (hd <= p.radius + hu.r && hd < hitD) { hitD = hd; hitU = hu; }
        }
        if (hitU) {
          damage(hitU, p.dmg, p.source, { skill: true, dmgType: "magic" });
          if (hitU.alive && !hitU.isEpic && !hasSuperArmor(hitU) && !itemInvincible(hitU)) {
            p.state = "pull";
            p.hooked = hitU;
            p.life = 0.65;
            applyStun(hitU, 0.45, "暈眩");
            if (hitU.kind === "hero") {
              interruptRecall(hitU); interruptPeachChannel(hitU); interruptSamusBeam(hitU); interruptSamusCharge(hitU); interruptBrickR(hitU);
              addText(hitU.x, hitU.y - 16, "🪝 勾中!", "#fde047", true);
            }
            addParticles(hitU.x, hitU.y - 10, 14, "#fde047", 200, 0.45, 4.5);
            sfx("boom");
          } else {
            if (hitU.alive && hasSuperArmor(hitU)) notifySuperArmorImmune(hitU);
            p.state = "retract"; p.life = 0.25;
          }
        } else if (p.traveled >= (p.maxDist || 312)) {
          p.state = "retract"; p.life = 0.25;
        }
      } else if (p.state === "pull") {
        var tgt = p.hooked;
        if (!tgt || !tgt.alive || hasSuperArmor(tgt) || itemInvincible(tgt)) { dead = true; }
        else {
          var destX = clamp(p.source.x + Math.cos(p.angle) * 46, 46, WORLD.w - 46);
          var destY = clamp(p.source.y + Math.sin(p.angle) * 46, 60, WORLD.h - 60);
          var pdx = destX - tgt.x, pdy = destY - tgt.y;
          var pd = Math.sqrt(pdx * pdx + pdy * pdy);
          var stepP = (p.pullSpeed || 1050) * dt;
          if (pd <= stepP + 12) {
            tgt.x = destX; tgt.y = destY;
            p.x = tgt.x; p.y = tgt.y - 8;
            dead = true;
          } else {
            tgt.x = clamp(tgt.x + (pdx / pd) * stepP, 46, WORLD.w - 46);
            tgt.y = clamp(tgt.y + (pdy / pd) * stepP, 60, WORLD.h - 60);
            p.x = tgt.x; p.y = tgt.y - 8;
          }
        }
      } else {
        var rdx = p.source.x - p.x, rdy = (p.source.y - 8) - p.y;
        var rd = Math.sqrt(rdx * rdx + rdy * rdy);
        var stepR = 1250 * dt;
        if (rd <= stepR + 12) dead = true;
        else { p.x += (rdx / rd) * stepR; p.y += (rdy / rd) * stepR; }
      }
    } else if (p.kind === "yoneTornado") {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!p.hitSet) p.hitSet = [];
      enemyUnitsOf(p.team).forEach(function (u) {
        if (isKongFlying(u) || p.hitSet.indexOf(u) >= 0) return;
        if (distXY(p.x, p.y, u.x, u.y - 8) <= p.radius + u.r) {
          p.hitSet.push(u);
          damage(u, p.dmg, p.source, { skill: true, dmgType: "phys" });
          if (u.alive) {
            applyStun(u, 0.60, "擊飛");
          }
          addParticles(u.x, u.y - 10, 12, "#e0f2fe", 200, 0.45, 4);
        }
      });
      if (p.x < -40 || p.x > WORLD.w + 40 || p.y < -40 || p.y > WORLD.h + 40) dead = true;
    } else if (p.kind === "sheikBomb") {
      p.t = (p.t || 0) + dt;
      var bp = clamp(p.t / Math.max(0.01, p.dur), 0, 1);
      p.x = p.sx + (p.tx - p.sx) * bp;
      p.y = p.sy + (p.ty - p.sy) * bp - Math.sin(bp * Math.PI) * 34;
      if (bp >= 1) {
        var bRad = p.rBlast || 115;
        enemyUnitsOf(p.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          if (distXY(p.tx, p.ty, u.x, u.y) <= bRad + u.r * 0.5) {
            damage(u, p.dmg, p.source, { skill: true, dmgType: "phys" });
            if (u.alive) {
              applySlow(u, 0.22, 1.5);
              if (u.kind === "hero") {
                u.sheikArmorShredUntil = G.time + 3.0;
                u.sheikArmorShredPct = 0.18;
                addText(u.x, u.y - 16, "💣 破防", "#e879f9", true);
              }
            }
            addParticles(u.x, u.y - 10, 10, "#a855f7", 190, 0.4, 4);
          }
        });
        G.aoes.push({ kind: "sheikBlast", x: p.tx, y: p.ty, r: bRad, t: 0, dur: 0.42, team: p.team });
        addParticles(p.tx, p.ty, 28, "#a855f7", 260, 0.5, 5);
        addParticles(p.tx, p.ty, 14, "#2dd4bf", 190, 0.45, 4);
        sfx("boom");
        dead = true;
      }
    } else if (p.kind === "lianggeOrb") {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.traveled = (p.traveled || 0) + 640 * dt;
      var orbHit = enemyUnitsOf(p.team).some(function (u) {
        return !isKongFlying(u) && distXY(p.x, p.y, u.x, u.y - 8) <= p.radius + u.r;
      });
      if (orbHit || p.traveled >= (p.maxDist || 340) || p.life <= 0) {
        var orbR = p.blastR || 60;
        enemyUnitsOf(p.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          if (distXY(p.x, p.y, u.x, u.y) <= orbR + u.r * 0.5) {
            damage(u, p.dmg, p.source, { skill: true, dmgType: "magic", castId: p.castId });
            if (u.alive) {
              applyStun(u, 0.90, "暈眩");
            }
            addParticles(u.x, u.y - 10, 10, "#e879f9", 180, 0.4, 4);
          }
        });
        G.aoes.push({ kind: "ring", x: p.x, y: p.y, r: orbR, t: 0, dur: 0.36, team: p.team });
        addParticles(p.x, p.y, 18, "#e879f9", 185, 0.40, 4.5);
        addParticles(p.x, p.y, 9, "#fde047", 135, 0.35, 3.6);
        sfx("boom");
        dead = true;
      }
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    } else {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === "basicStraight" && p.maxRange != null && p.ox != null && p.oy != null) {
        var dFromO = distXY(p.ox, p.oy, p.x, p.y);
        if (dFromO >= p.maxRange) {
          if (dFromO > 0.01) {
            p.x = p.ox + (p.x - p.ox) / dFromO * p.maxRange;
            p.y = p.oy + (p.y - p.oy) / dFromO * p.maxRange;
          }
          dead = true;
        }
      }
      var units = enemyUnitsOf(p.team);
      for (var j = 0; j < units.length; j++) {
        var u = units[j];
        if (p.hitSet && p.hitSet.indexOf(u) >= 0) continue;
        if (p.kind === "basicStraight" && isKongFlying(u)) continue;   // 任務十：飛行中不吃普攻
        if (p.kind === "basicStraight" && p.maxRange != null && p.ox != null &&
            distXY(p.ox, p.oy, u.x, u.y) - u.r > p.maxRange) continue;
        if (distXY(p.x, p.y, u.x, u.y - 8) <= p.radius + u.r) {
          var straightDmg = p.dmg;
          if (p.kind === "basicStraight" && u.armorBreakBy === p.source &&
              G.time < (u.armorBreakUntil || 0)) straightDmg *= 1.15;   // 任務三十五破甲標記 +15%
          damage(u, straightDmg, p.source, { lifesteal: p.lifesteal, skill: p.skill, crit: p.crit,
            basic: p.kind === "basicStraight", dmgType: p.dmgType || "phys" });
          if (p.kind === "basicStraight") rangedStackOnHit(p.source);   // 任務十一遊俠被動疊專注
          if (p.onHitDmg > 0 && u.alive)
            damage(u, p.onHitDmg, p.source, { dmgType: "phys", onHit: true });
          if (p.markArmorBreak && u.alive) {   // 任務九破甲箭矢命中標記 3s
            u.armorBreakUntil = G.time + 3.0; u.armorBreakBy = p.source;
            addText(u.x, u.y, "🏹 破甲", "#fda4af", true);
          }
          if (p.slowFactor && u.alive) applySlow(u, p.slowFactor, p.slowDur || 1.2);
          addParticles(u.x, u.y - 10, 8, p.color, 150, 0.35, 4);
          if (p.pierce) { p.hitSet.push(u); }
          else { dead = true; break; }
        }
      }
      if (!dead && p.kind === "basicStraight") {
        for (var k = 0; k < G.structures.length; k++) {
          var st = G.structures[k];
          if (!st.alive || st.team === p.team) continue;
          // 任務二十一：直射普攻打建築須出手時中心距 <= range + st.r，
          // 杜絕選目標外直射靠投射物飛行距離（range+約123）塔外偷點；
          // 對單位命中判定不變
          if (p.maxRange != null &&
              distXY(p.ox, p.oy, st.x, st.y) > p.maxRange + st.r) continue;
          if (distXY(p.x, p.y, st.x, st.y) <= p.radius + st.r) {
            damage(st, p.dmg * (p.foxTriple ? 0.65 : 1), p.source,
              { lifesteal: p.lifesteal, crit: p.crit, basic: true, dmgType: p.dmgType || "phys" });   // 任務三十二三連打建築 0.65 倍
            rangedStackOnHit(p.source);   // 任務十一遊俠被動：普攻打建築亦疊專注
            if (p.onHitDmg > 0 && st.alive)
              damage(st, p.onHitDmg, p.source, { dmgType: "phys", onHit: true });
            dead = true; break;
          }
        }
      }
      if (p.x < -30 || p.x > WORLD.w + 30 || p.y < -30 || p.y > WORLD.h + 30) dead = true;
    }
    if (dead) {
      if (p.kind === "brickHook" && p.source) p.source.brickHookActive = false;
      G.projectiles.splice(i, 1);
    }
  }
}
function updateAoes(dt) {
  for (var i = G.aoes.length - 1; i >= 0; i--) {
    var a = G.aoes[i];
    a.t += dt;
    if (a.kind === "meteor" && !a.fired && a.t >= a.dur) {
      a.fired = true;
      enemyUnitsOf(a.team).forEach(function (u) {
        if (distXY(a.x, a.y, u.x, u.y) <= a.r + u.r * 0.5)
          damage(u, a.dmg, a.source, { skill: true, isUlt: true, dmgType: a.dmgType || "phys", castId: a.castId });
      });
      addParticles(a.x, a.y, 32, "#ffb35c", 340, 0.8, 6, "spark");
      addParticles(a.x, a.y, 18, "#ff7d5c", 240, 0.65, 5.5, "square");
      G.aoes.push({ kind: "ring", x: a.x, y: a.y, r: a.r, t: 0, dur: 0.45, team: a.team });
      sfx("boom");
    } else if (a.kind === "lianggeQ" && !a.fired && a.t >= a.dur) {
      a.fired = true;
      enemyUnitsOf(a.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        if (distXY(a.x, a.y, u.x, u.y) <= a.r + u.r * 0.5)
          damage(u, a.dmg, a.source, { skill: true, dmgType: "magic", castId: a.castId });
      });
      addParticles(a.x, a.y, 24, "#c084fc", 240, 0.55, 5, "spark");
      addParticles(a.x, a.y, 12, "#fde047", 170, 0.45, 4);
      G.aoes.push({ kind: "ring", x: a.x, y: a.y, r: a.r, t: 0, dur: 0.36, team: a.team });
      sfx("boom");
      if (!reducedMotion && distXY(a.x, a.y, G.player.x, G.player.y) < 700)
        G.cam.shake = Math.max(G.cam.shake, 5.5);
    }
    if (a.kind === "samusBomb" && !a.fired && a.t >= a.dur) {
      // 任務二十八變形球炸彈：引信 0.50s（任務三十）到期半徑 95 爆炸＋25% 緩速 1.2s
      // （排飛行中），命中敵方英雄觸發被動
      a.fired = true;
      var bombHitHero = false;
      enemyUnitsOf(a.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        if (distXY(a.x, a.y, u.x, u.y) > 95 + u.r * 0.5) return;
        if (u.kind === "hero") bombHitHero = true;
        damage(u, a.dmg, a.source, { skill: true, dmgType: "magic" });
        if (u.alive) applySlow(u, 0.25, 1.2);
        addParticles(u.x, u.y - 10, 10, "#f97316", 200, 0.4, 4.5);
      });
      if (bombHitHero) samusTriggerPassive(a.source);
      G.aoes.push({ kind: "ring", x: a.x, y: a.y, r: 95, t: 0, dur: 0.45, team: a.team });
      addParticles(a.x, a.y, 40, "#f97316", 320, 0.6, 6);
      addParticles(a.x, a.y, 20, "#38bdf8", 220, 0.5, 5);
      sfx("boom");
      if (!reducedMotion && distXY(a.x, a.y, G.player.x, G.player.y) < 700)
        G.cam.shake = Math.max(G.cam.shake, 5);
    }
    if (a.t >= a.dur + ((a.kind === "meteor" || a.kind === "samusBomb") ? 0.25 : 0)) G.aoes.splice(i, 1);
  }
}

/* ---------- 英雄通用更新 ---------- */
function updateHeroCommon(h, dt) {
  h.flash = Math.max(0, h.flash - dt);
  h.atkCd -= dt;
  h.atkAnim = Math.max(0, (h.atkAnim || 0) - dt);
  h.atkFaceTimer = Math.max(0, (h.atkFaceTimer || 0) - dt);
  h.castAnim = Math.max(0, (h.castAnim || 0) - dt);
  h.castLockTimer = Math.max(0, (h.castLockTimer || 0) - dt);
  if (h.archetype === "assassin" && (h.yoneQStacks || 0) > 0 && G.time >= (h.yoneQStackUntil || 0))
    h.yoneQStacks = 0;
  if (h.yoneE) {
    h.yoneE.t += dt;
    if (h.yoneE.t >= h.yoneE.dur) yoneEReturn(h, false);
  }
  if (h.brickEWindup) {
    if (isStunned(h) || isSleeping(h)) {
      h.brickEWindup = null;
    } else {
      h.moving = false;
      h.brickEWindup.t += dt;
      if (h.brickEWindup.t >= h.brickEWindup.dur) {
        var ew = h.brickEWindup;
        h.brickEWindup = null;
        var eDmgB = (54 + 0.50 * ew.ad) * ew.rm;
        enemyUnitsOf(h.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          if (distXY(ew.x, ew.y, u.x, u.y) <= ew.r + u.r * 0.5) {
            damage(u, eDmgB, h, { skill: true, dmgType: "phys" });
            if (u.alive) {
              applyStun(u, 0.85, "暈眩");
            }
            addParticles(u.x, u.y - 10, 10, "#fde047", 190, 0.4, 4);
          }
        });
        G.aoes.push({ kind: "ring", x: ew.x, y: ew.y, r: ew.r, t: 0, dur: 0.35, team: h.team });
        addParticles(ew.x, ew.y, 22, "#facc15", 240, 0.45, 4.5);
        sfx("boom");
        if (!reducedMotion && dist(h, G.player) < 700) G.cam.shake = Math.max(G.cam.shake, 4.5);
      }
    }
  }
  if (h.brickHookActive) {
    var hasHookProj = G.projectiles && G.projectiles.some(function (pr) {
      return pr.kind === "brickHook" && pr.source === h;
    });
    if (!hasHookProj) h.brickHookActive = false;
    else h.moving = false;
  }
  if (h.brickRChannel) {
    if (isStunned(h) || isSleeping(h)) {
      interruptBrickR(h);
    } else {
      var ch = h.brickRChannel;
      h.moving = false;
      ch.t += dt;
      if (ch.t >= (ch.windupDur || 0)) {
        ch.tickT -= dt;
        while (ch.tickT <= 0 && ch.ticks < 6) {
          ch.tickT += 0.30;
          ch.ticks++;
          var rTickDmg = (26 + 0.18 * ch.ap + 0.12 * ch.ad) * ch.rm;
          enemyUnitsOf(h.team).forEach(function (u) {
            if (isKongFlying(u)) return;
            var du = dist(h, u);
            if (du > ch.r + u.r * 0.5) return;
            var ad = Math.abs(angDiff(safeAngleTo(h, u, ch.angle), ch.angle));
            if (ad > ch.halfArc) return;
            damage(u, rTickDmg, h, { skill: true, isUlt: ch.ticks === 1, dmgType: "magic" });
            if (u.alive) {
              applyStun(u, 0.36, "壓制");
              if (!hasSuperArmor(u) && !itemInvincible(u) && du > 48) {
                var pa = safeAngleTo(u, h, ch.angle + Math.PI);
                var pullStep = Math.min(28, du - 44);
                u.x = clamp(u.x + Math.cos(pa) * pullStep, 46, WORLD.w - 46);
                u.y = clamp(u.y + Math.sin(pa) * pullStep, 60, WORLD.h - 60);
              }
            }
            addParticles(u.x, u.y - 10, 6, "#38bdf8", 140, 0.3, 3.5);
          });
        }
      }
      if (ch.t >= ch.dur) h.brickRChannel = null;
    }
  }
  if (h.yoneRWindup) {
    if (isStunned(h) || isSleeping(h)) {
      h.yoneRWindup = null;
    } else {
      h.moving = false;
      h.yoneRWindup.t += dt;
      if (h.yoneRWindup.t >= h.yoneRWindup.dur) {
        var rw = h.yoneRWindup;
        h.yoneRWindup = null;
        var rCos = Math.cos(rw.angle), rSin = Math.sin(rw.angle);
        var rPhys = (105 + 0.65 * rw.ad) * rw.rm, rMag = (105 + 0.65 * rw.ad) * rw.rm;
        var farthestHero = null, maxProj = -1;
        enemyUnitsOf(h.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          var rdx = u.x - rw.ox, rdy = u.y - rw.oy;
          var proj = rdx * rCos + rdy * rSin;
          var perp = Math.abs(-rdx * rSin + rdy * rCos);
          if (proj >= -20 && proj <= rw.len + u.r * 0.5 && perp <= rw.halfW + u.r * 0.5) {
            if (u.kind === "hero" && proj > maxProj) { maxProj = proj; farthestHero = u; }
            damage(u, rPhys, h, { skill: true, isUlt: true, dmgType: "phys" });
            if (u.alive) damage(u, rMag, h, { skill: true, isUlt: true, dmgType: "magic" });
            if (u.alive) {
              if (!hasSuperArmor(u) && !itemInvincible(u)) {
                var cx = rw.ox + rCos * clamp(proj, 20, rw.len);
                var cy = rw.oy + rSin * clamp(proj, 20, rw.len);
                u.x = clamp(u.x + (cx - u.x) * 0.60, 46, WORLD.w - 46);
                u.y = clamp(u.y + (cy - u.y) * 0.60, 60, WORLD.h - 60);
              }
              applyStun(u, 0.70, "擊飛");
            }
            addParticles(u.x, u.y - 10, 14, "#e11d48", 230, 0.45, 4.5);
          }
        });
        var endDist = farthestHero ? Math.min(rw.len + 30, maxProj + 42) : rw.len;
        var oldRx = h.x, oldRy = h.y;
        h.x = clamp(rw.ox + rCos * endDist, 46, WORLD.w - 46);
        h.y = clamp(rw.oy + rSin * endDist, 60, WORLD.h - 60);
        h._prevX = h.x; h._prevY = h.y;
        spawnBlinkAfterimages(h, oldRx, oldRy, h.x, h.y, rw.angle);
        G.aoes.push({ kind: "yoneRSlash", x: rw.ox, y: rw.oy, angle: rw.angle, len: endDist, halfW: rw.halfW, t: 0, dur: 0.48, team: h.team });
        applyCastLock(h, 0.16);
        addParticles(h.x, h.y - 8, 28, "#e11d48", 320, 0.65, 5.5, "spark");
        sfx("boom");
        if (!reducedMotion && dist(h, G.player) < 700) G.cam.shake = Math.max(G.cam.shake, 6.5);
      }
    }
  }
  ["q", "w", "e", "r"].forEach(function (k) { h.cds[k] = Math.max(0, h.cds[k] - dt); });
  h.peachPassiveCd = Math.max(0, (h.peachPassiveCd || 0) - dt);   // 任務二十六/二十七碧姬被動冷卻 4.5s
  h.samusPassiveCd = Math.max(0, (h.samusPassiveCd || 0) - dt);   // 任務二十八薩姆斯被動冷卻 3.5s
  h.foxPassiveCd = Math.max(0, (h.foxPassiveCd || 0) - dt);   // 任務三十二火狐被動內建冷卻 2s
  if (h.samusEmpoweredAtk && G.time >= (h.samusEmpoweredUntil || 0)) {
    h.samusEmpoweredAtk = false; h.samusEmpoweredUntil = 0;   // 強化普攻 4s 到期失效
  }
  if (h.utilCds) {   // 任務二十四：三鍵冷卻照常遞減（死亡亦遞減、不重置）
    h.utilCds.heal = Math.max(0, h.utilCds.heal - dt);
    h.utilCds.flicker = Math.max(0, h.utilCds.flicker - dt);
  }
  // 任務六十：陣亡期間持續被動跳錢，每滿 1.0 秒以整數入帳（保留小數餘數至下一秒，7.5/s -> 7、8 交替，確保 Lockstep 雙端完全確定）
  if (G.mode === "playing" && !(G.training && !h.isPlayer && G.train.aiMode === "off")) {
    h.passiveGoldTimer = (h.passiveGoldTimer || 0) + dt;
    while (h.passiveGoldTimer >= 1 - 1e-9) {
      h.passiveGoldTimer = Math.max(0, h.passiveGoldTimer - 1);
      var goldRate = PASSIVE_GOLD_PER_SEC * ((h.isPlayer || (G && G.online)) ? 1 : G.diff.goldMul);
      var goldAcc = (h.passiveGoldCarry || 0) + goldRate;
      var goldGrant = Math.floor(goldAcc + 1e-9);
      h.passiveGoldCarry = Math.round((goldAcc - goldGrant) * 1000) / 1000;
      if (goldGrant > 0) {
        h.gold += goldGrant;
        h.goldEarned += goldGrant;
      }
    }
  }
  // 任務三十六涅槃：2s 吟唱完成以 45% 生命原地復活（期間 damage/控制/移動/普攻/施放皆免疫或鎖定）
  if (h.alive && h.nirvanaUntil && G.time >= h.nirvanaUntil) {
    h.nirvanaUntil = 0; h.nirvanaStasisUntil = 0;
    h.hp = Math.max(h.hp, h.maxHp * 0.45);
    clearDotEffects(h); h.healCutUntil = 0;
    h.stunUntil = 0; h.stunDur = 0; h.stunLabel = ""; h.slowUntil = 0; h.sleepUntil = 0; h.sleepDur = 0;
    addParticles(h.x, h.y - 12, 40, "#f9a8d4", 260, 0.8, 5);
    addParticles(h.x, h.y - 12, 20, "#fde047", 180, 0.6, 4.5);
    addText(h.x, h.y, "🪷 涅槃復活", "#fbcfe8", true);
    if (h.isPlayer) sfx("level");
  }
  if (!h.alive) {
    if (G.training && !h.isPlayer && G.train.aiMode === "off") return;   // AI 關閉：不復活
    h.respawn -= dt;
    if (h.respawn <= 0) {
      var nexus = nexusOf(h.team);
      h.alive = true;
      if (G.training && !h.isPlayer && G.train.aiMode === "dummy") {
        var midP = lanePoint(LANE.midS, 0);   // 任務十四：木樁回兵線中點站好
        h.x = midP.x; h.y = midP.y; h.facing = LANE.angle + Math.PI;
      } else {
        // 復活在自家出生點（多英雄自訂局使用非重疊 spawnX/spawnY）；facing 沿主軸朝敵方
        h.x = (typeof h.spawnX === "number" && isFinite(h.spawnX)) ? h.spawnX : FOUNTAIN_POS[h.team].x;
        h.y = (typeof h.spawnY === "number" && isFinite(h.spawnY)) ? h.spawnY : FOUNTAIN_POS[h.team].y;
        h.facing = h.team === "blue" ? LANE.angle : LANE.angle + Math.PI;
      }
      h.atkFaceTimer = 0; h.atkFaceAngle = h.facing;
      h.hp = h.maxHp; h.mp = h.maxMp; h.shield = 0;
      h.magicShield = 0; h.magicShieldUntil = 0; h.lastCombatAt = G.time;   // 任務三十六復活清魔盾/脫戰計時
      h.lastDamageHero = null; h.lastDamageHeroId = null; h.lastDamageTeam = null; h.lastDamageAt = -99;
      h.stunUntil = 0; h.stunDur = 0; h.stunLabel = ""; h.slowUntil = 0; h.healCutUntil = 0; h.blueBuffUntil = 0; h.redBuffUntil = 0; h.epicBuffUntil = 0; clearDotEffects(h);
      h.fountainHealCutUntil = 0;   // 任務二十：復活清泉水禁療（技能等級/點數不重置）
      // 任務九：復活清 BUFF/標記/連段狀態，避免殘留
      h.rapidUntil = 0; h.overloadUntil = 0; h.rollShotUntil = 0;
      h.armorBreakUntil = 0; h.armorBreakBy = null;
      h.comboBoostUntil = 0; h.swordMarkUntil = 0; h.empowered = false;
      h.speedBuffUntil = 0; h.speedBuffFactor = 0; h.dashHitSet = [];
      // 任務十：復活清森喜鋼蓄力/強化/霸體/前搖/發射器狀態
      h.kongChargingQ = false; h.kongChargeTime = 0; h.kongHoldTime = 0;
      h.kongChargedAtkReady = false; h.kongChargeRatio = 0;
      h.kongSuperArmorUntil = 0; h.kongSuperArmorDur = 0; h.kongWindup = null; h.kongLaunch = null;
      h.kongFullNotified = false;
      resetPassiveState(h);   // 任務十一：復活清被動層數/窗口/冷卻（任務二十六含碧姬）
      h.peachChannelR = null; h.peachDash = null;
      h.samusBeam = null; h.samusChargingQ = false; h.samusChargeTime = 0;
      h.samusHoldTime = 0; h.samusChargeAngle = null; h.samusFullNotified = false;
      h.sleepUntil = 0; h.sleepDur = 0; h.revealUntil = 0; h.poisonUntil = 0; h.poisonDps = 0;
      h.toadShieldUntil = 0; h.toadOwner = null; h.toadDps = 0;
      h.recallActive = false; h.recallTimer = 0;   // 任務二十四：復活清回城/恢復，utilCds 保留
      h.recoveryUntil = 0; h.recoveryRate = 0; h.recoveryMpRate = 0;
      h.brickEWindup = null; h.brickRChannel = null; h.brickHookActive = false;
      addParticles(h.x, h.y, 30, TEAM[h.team].main, 180, 0.7, 5);
      feed(h.name + " 已復活");
    }
    return;
  }
  // 回復：基礎 + 泉水快速回復（任務六 30% maxHp/s、35% maxMp/s，殘血約 3.3 秒回滿；
  // 剛被敵方英雄打過 3 秒內減半為 15%/17.5%；任務十二判定改泉水中心半徑 FOUNTAIN_R=105）
  var atFountain = distXY(h.x, h.y, FOUNTAIN_POS[h.team].x, FOUNTAIN_POS[h.team].y) <= FOUNTAIN_R;
  var fountainMul = (G.time - h.lastHeroDamagedAt < 3) ? 0.5 : 1;
  var healCut = G.time < (h.fountainHealCutUntil || 0);   // 任務二十泉水禁療：回復亦停（魔力照常）
  if (atFountain) {
    if (!healCut) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.30 * fountainMul * dt);
    h.mp = Math.min(h.maxMp, h.mp + h.maxMp * 0.35 * fountainMul * dt);
    if ((h.hp < h.maxHp || h.mp < h.maxMp) && Math.random() < dt * 9)
      addParticles(h.x + (Math.random() * 44 - 22), h.y + 14, 2, "#4ade80", 36, 0.65, 4.5);
  } else {
    if (!healCut) h.hp = Math.min(h.maxHp, h.hp + 1.6 * dt);
    var buffRegen = G.time < h.blueBuffUntil ? Math.max(15, h.maxMp * 0.05) : 0;
    h.mp = Math.min(h.maxMp, h.mp + (3.4 + buffRegen) * dt);
  }
  if (h.isPlayer && trainOn("infMana")) h.mp = h.maxMp;
  /* 任務二十四恢復：5 秒每秒回 2% 最大生命（healHero silent 不跳字，
     受重傷 -40% 與泉水禁療影響）；每秒綠粒子＋淡綠光環（render drawHero） */
  if (G.time < (h.recoveryUntil || 0) && h.recoveryRate > 0) {
    healHero(h, h.recoveryRate * dt, "recovery", { silent: true });
    if ((h.recoveryMpRate || 0) > 0)
      h.mp = Math.min(h.maxMp, h.mp + h.recoveryMpRate * dt);
    if (G.time >= (h.recoveryFxAt || 0)) {
      h.recoveryFxAt = G.time + 1;
      addParticles(h.x, h.y - 12, LOW_FX ? 4 : 8, "#4ade80", 110, 0.5, 4);
      addParticles(h.x, h.y - 12, LOW_FX ? 2 : 4, "#38bdf8", 90, 0.45, 3.5);
    }
  }
  updatePoison(h);   // 任務二十六：中毒每 0.5s 結算（可能致死，下方流程以 alive 把關）
  updateRedBurn(h);  // 任務五十三：紅 Buff 真傷灼燒每 0.5s 結算
  if (!h.alive) return;
  /* 任務三十六裝備每幀結算：惡魔灼燒（0.5s 跳）、炎魔光環（0.5s）、
     仙靈吊綴脫戰魔盾、長生脫戰 3.2%/戰鬥 0.8% 回復（受重傷/泉水禁療經 healHero） */
  if (G.time < (h.demonBurnUntil || 0)) {
    if (!h.demonBurnTickAt || h.demonBurnTickAt > h.demonBurnUntil)
      h.demonBurnTickAt = G.time + 0.5;
    if (h.demonBurnTickAt < G.time - 0.5) h.demonBurnTickAt = G.time;   // 落後只補一跳
    var burnGuard = 0;
    while (h.alive && G.time >= h.demonBurnTickAt &&
           h.demonBurnTickAt <= h.demonBurnUntil && burnGuard++ < 6) {
      h.demonBurnTickAt += 0.5;
      damage(h, (h.demonBurnDps || 0) * 0.5, h.demonBurnSource || null,
        { dmgType: "magic", isDot: true, itemProc: true });
    }
    if (!h.alive) return;
  }
  if (hasItem(h, "flame_armor") && G.time >= (h.flameTickAt || 0)) {
    h.flameTickAt = G.time + 0.5;
    var flameDmg = h.maxHp * 0.0085;   // 任務四十三炎魔 1.7%->0.85%/0.5s
    enemyUnitsOf(h.team).forEach(function (u) {
      if (u.alive && !isKongFlying(u) && dist(h, u) <= 135 + u.r * 0.5) {
        var fd = (u.kind === "minion" || u.kind === "monster")
          ? Math.min(35, flameDmg) : flameDmg;
        damage(u, fd, h, { dmgType: "magic", isDot: true, itemProc: true });
        addParticles(u.x, u.y - 10, 5, "#f97316", 140, 0.35, 4);
      }
    });
  }
  var outOfCombat = G.time - (h.lastCombatAt || 0) >= 4.0;
  if (hasItem(h, "fairy_pendant") && outOfCombat &&
      !(h.magicShield > 0 && G.time < (h.magicShieldUntil || 0))) {
    addMagicShield(h, 145 + 0.5 * heroStats(h).ap, 5.0);
    addParticles(h.x, h.y - 12, 14, "#a5f3fc", 160, 0.5, 4.5);
  }
  if (hasItem(h, "longevity") && h.hp < h.maxHp)
    healHero(h, h.maxHp * (outOfCombat ? 0.032 : 0.008) * dt, null, { silent: true });
  /* 任務二十六碧姬 R 吟唱：1s 鎖移動（updatePlayer/updateAI 亦擋），
     普通傷害不中斷；完成睡眠+桃子（peachCompleteR） */
  if (h.peachChannelR) {
    h.moving = false;
    h.peachChannelR.t += dt;
    if (Math.random() < dt * 18)
      addParticles(h.x + (Math.random() * 90 - 45), h.y + 16, 2,
        Math.random() < 0.5 ? "#f9a8d4" : "#fde047", 70, 0.5, 4.5);
    if (h.peachChannelR.t >= h.peachChannelR.dur) {
      var finishedChannel = h.peachChannelR;
      h.peachChannelR = null;
      peachCompleteR(h, finishedChannel);
    }
  }
  /* 任務二十四回城吟唱：3.0 秒站定（移動中斷由 updatePlayer/updateAI 判定，
     普攻/技能/瞬移/蓄力/暈眩/擊退/受傷中斷見各入口）；完成瞬移自家泉水 */
  if (h.recallActive) {
    if (isStunned(h) || kongLocked(h) || h.kongChargingQ || h.samusBeam || h.samusChargingQ || h.dashTime > 0) {
      interruptRecall(h);
    } else {
      h.moving = false;
      h.recallTimer += dt;
      if (Math.random() < dt * 16)
        addParticles(h.x + (Math.random() * 44 - 22), h.y + 16, 2, "#67e8f9", 60, 0.45, 4.5);
      if (h.recallTimer >= (h.recallDur || RECALL_DUR)) {
        h.recallActive = false; h.recallTimer = 0;
        var rf = FOUNTAIN_POS[h.team];
        h.x = rf.x; h.y = rf.y; h.dashTime = 0; h.moving = false;
        h.facing = h.team === "blue" ? LANE.angle : LANE.angle + Math.PI;
        addParticles(h.x, h.y - 8, 36, "#67e8f9", 240, 0.65, 5);
        G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: 58, t: 0, dur: 0.45, team: h.team, source: h, selfBuff: true });
        if (h.isPlayer) { sfx("dash"); addText(h.x, h.y, "🌀 回城完成", "#a5f3fc", true); }
        else feed(h.name + " 回城了");
      }
    }
  }
  // 任務十二：舊敵方主堡灼傷移除，改由 updateFountains 泉水雷射（真傷）+ 主堡攻擊處理
  // 任務六十：被動金錢（7.5/s）改於 updateHeroCommon 上方每滿 1.0 秒整數入帳（死亡亦持續跳錢）
  // 任務二十一被動經驗：3.5/s（每分 210），僅存活（死亡分支上方已 return）
  gainXp(h, 3.5 * dt);
  /* 任務二十八薩姆斯狀態機（二十九調校）：Q 蓄能累積（可移動、蓄力
     0.80x/蓄滿待機 0.75x、滿蓄回饋、無自動發射直到放開）與 R 雷射
     （2.6s 鎖移動、angle 以 2.5 rad/s 轉向 targetAngle、每 0.2s
     矩形 440x80 OBB 結算共 13 跳、每跳 36+0.17ap、命中英雄觸發被動；
     暈眩/睡眠在此亦中斷雷射，普通傷害不中斷） */
  if (h.meleeRWindup) {
    if (isStunned(h) || isSleeping(h)) {
      h.meleeRWindup = null;
    } else {
      h.moving = false;
      h.meleeRWindup.t += dt;
      if (h.meleeRWindup.t >= h.meleeRWindup.dur) {
        var mw = h.meleeRWindup;
        h.meleeRWindup = null;
        var rDmg = (175 + 1.12 * mw.ad) * mw.rm;
        enemyUnitsOf(h.team).forEach(function (u) {
          if (dist(h, u) <= mw.radius + u.r * 0.5) {
            var controlled = G.time < (u.slowUntil || 0) || isStunned(u);
            var rMaxHpExtra = (u.maxHp || 0) * 0.06;
            if (u.kind === "minion" || u.kind === "monster") rMaxHpExtra = Math.min(220, rMaxHpExtra);
            damage(u, (controlled ? rDmg * 1.20 : rDmg) + rMaxHpExtra, h, { skill: true, isUlt: true, dmgType: "phys" });
          }
        });
        G.aoes.push({ kind: "whirl", x: h.x, y: h.y, r: mw.radius, t: 0, dur: 0.65, team: h.team, follow: h });
        addParticles(h.x, h.y, 26, TEAM[h.team].light, 340, 0.7, 5.5, "spark");
        sfx("boom");
        if (!reducedMotion && dist(h, G.player) < 700) G.cam.shake = Math.max(G.cam.shake, 4.5);
      }
    }
  }
  if (h.samusChargingQ) {
    h.samusChargeTime = Math.min(h.samusMaxCharge || 1.25, h.samusChargeTime + dt);
    h.samusHoldTime = (h.samusHoldTime || 0) + dt;
    if (h.samusChargeAngle != null) h.facing = h.samusChargeAngle;
    if (h.samusChargeTime >= (h.samusMaxCharge || 1.25) && !h.samusFullNotified) {
      h.samusFullNotified = true;
      beep(1180, 0.2, "triangle", 0.08, 1560);
      addParticles(h.x, h.y - 12, LOW_FX ? 10 : 22, "#38bdf8", 230, 0.5, 5);
      addParticles(h.x, h.y - 12, LOW_FX ? 5 : 12, "#ffffff", 160, 0.45, 4);
    }
    if (Math.random() < dt * 16)
      addParticles(h.x + (Math.random() * 34 - 17), h.y - 8, 2, "#38bdf8", 70, 0.4, 4);
  }
  if (h.samusBeam) {
    if (isStunned(h) || isSleeping(h)) interruptSamusBeam(h);
    else {
      var beam = h.samusBeam;
      beam.t += dt;
      h.moving = false;
      var maxTurn = (beam.turnRate || SAMUS_BEAM_TURN_RATE) * dt;
      var beamTurn = clamp(angDiff(beam.targetAngle, beam.angle), -maxTurn, maxTurn);   // v1.1-h 轉速限速 2.5->1.05 rad/s
      beam.angle += beamTurn;
      h.facing = beam.angle;
      beam.tickT -= dt;
      while (beam.tickT <= 0 && beam.ticks < 13) {
        beam.tickT += 0.2;
        beam.ticks++;
        var beamDmg = (27 + 0.125 * beam.ap) * beam.rm;   // 任務四十三 R 下修（13 跳 351+1.625ap）
        var bCos = Math.cos(beam.angle), bSin = Math.sin(beam.angle);
        var beamHitHero = false;
        enemyUnitsOf(h.team).forEach(function (u) {
          if (isKongFlying(u)) return;
          var bdx = u.x - h.x, bdy = u.y - h.y;
          var proj = bdx * bCos + bdy * bSin;
          var perp = Math.abs(-bdx * bSin + bdy * bCos);
          if (proj >= -10 && proj <= beam.len + u.r * 0.5 && perp <= beam.halfW + u.r * 0.5) {
            if (u.kind === "hero") beamHitHero = true;
            damage(u, beamDmg, h, { skill: true, isUlt: beam.ticks === 1, dmgType: "magic" });
            addParticles(u.x, u.y - 10, 6, "#38bdf8", 170, 0.35, 4);
          }
        });
        if (beamHitHero) samusTriggerPassive(h);
      }
      if (Math.random() < dt * 24) {
        var sparkD = 40 + Math.random() * Math.max(40, beam.len - 80);
        var smz = (typeof getSamusMuzzleWorld === "function")
          ? getSamusMuzzleWorld(h, beam.angle)
          : { x: h.x + Math.cos(beam.angle) * 30, y: h.y - 10 + Math.sin(beam.angle) * 30 };
        addParticles(smz.x + Math.cos(beam.angle) * sparkD,
          smz.y + Math.sin(beam.angle) * sparkD, 2, "#7dd3fc", 90, 0.3, 3.5);
      }
      if (beam.t >= beam.dur) h.samusBeam = null;
    }
  }
  /* 任務三十二火狐狀態機：Q 三連補射（第一發 basicAttack 立即射出，
     之後每 0.11 秒一發、0.22 秒內共 3 發）；R 任務三十五五段三輪
     推進轟炸（下方）；期間可移動/普攻，死亡由 resetPassiveState 清除。 */
  if (h.archetype === "fox" && h.foxTripleActive && (h.foxTripleShots || 0) > 0) {
    h.foxTripleTimer -= dt;
    var foxGuard = 0;
    while (h.foxTripleActive && (h.foxTripleShots || 0) > 0 &&
           h.foxTripleTimer <= 0 && foxGuard++ < 3) {
      h.foxTripleTimer += 0.11;
      foxFireTripleShot(h);
    }
  }
  if (h.archetype === "fox" && h.foxSquadron) {
    // 任務三十五五段三輪轟炸：460x120 切 5 段（重疊 8），每輪
    // 0/.16/.32/.48/.64s 由近到遠、輪間隔 1s，共 15 段；每段
    // (13+0.105ad)*rm 物理＋30% 緩速 1.2s（15 段全吃 195+1.575ad）；
    // 下一段預警/落彈/段爆光由 render 繪製，期間可自由移動與普攻，
    // 3.0s 後狀態清除（最後一段 2.64s）
    var squad = h.foxSquadron;
    squad.t += dt;
    var squadGuard = 0;
    while (squad.waves < 15 && squad.t >= squad.waveTimes[squad.waves] &&
           squadGuard++ < 16) {
      var seg = squad.segments[squad.waves];
      squad.waves++;
      var squadDmg = (13.5 + 0.111 * squad.ad) * squad.rm;   // 任務六十五火狐 R 上調 +35%
      var sqCos = Math.cos(squad.angle), sqSin = Math.sin(squad.angle);
      enemyUnitsOf(h.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        var sdx = u.x - squad.ox, sdy = u.y - squad.oy;
        var sProj = sdx * sqCos + sdy * sqSin;
        var sPerp = Math.abs(-sdx * sqSin + sdy * sqCos);
        if (sProj >= seg[0] - u.r * 0.5 && sProj <= seg[1] + u.r * 0.5 &&
            sPerp <= squad.halfW + u.r * 0.5) {
          var uDmg = (u.kind === "minion") ? squadDmg * 5.5 : squadDmg;
          damage(u, uDmg, h, { skill: true, isUlt: (squad.waves % 5 === 1), dmgType: "phys" });
          if (u.alive) applySlow(u, 0.30, 1.2);
          addParticles(u.x, u.y - 10, 12, "#fb923c", 220, 0.45, 5);
          addParticles(u.x, u.y - 10, 7, "#fde047", 170, 0.4, 4);
        }
      });
      // 爆炸火光：該段閃光 aoe（render 繪製）＋段中心火花粒子，無戰機
      var segCx = squad.ox + sqCos * (seg[0] + seg[1]) / 2;
      var segCy = squad.oy + sqSin * (seg[0] + seg[1]) / 2;
      G.aoes.push({ kind: "foxBombBlast", x: squad.ox, y: squad.oy,
                    angle: squad.angle, seg0: seg[0], seg1: seg[1],
                    halfW: squad.halfW, t: 0, dur: 0.34, team: h.team });
      addParticles(segCx, segCy, LOW_FX ? 8 : 18, "#fb923c", 300, 0.5, 5.5);
      addParticles(segCx, segCy, LOW_FX ? 4 : 10, "#fde047", 220, 0.42, 4.5);
      addParticles(segCx, segCy, LOW_FX ? 3 : 7, "#78716c", 140, 0.6, 5.5);
      sfx("boom");
      if (!reducedMotion && distXY(segCx, segCy, G.player.x, G.player.y) < 760)
        G.cam.shake = Math.max(G.cam.shake, 4);
    }
    if (squad.t >= squad.dur) h.foxSquadron = null;
  }
  /* 任務三十三希克狀態機：Q 連射補針（第 1 針 castSkill 立即射出，
     之後每 0.06s 一針、微扇角 0/+0.045，可移動接技）、R 影舞 3 斬
     （0.08/0.19/0.30s，0.32s 內完成，最後一斬引爆印記）、印記到期清理。
     斬擊目標：R 鎖定目標存活且在 180 內優先，否則最近 150 內敵方單位。 */
  if (h.archetype === "sheik") {
    sheikIsStealthed(h);   // 任務三十四：同步 stealthed（現形到期/離煙即解除）
    if (h.sheikMarks) {
      for (var mk in h.sheikMarks) {
        var mm = h.sheikMarks[mk];
        if (!mm.target || !mm.target.alive || G.time >= mm.until)
          delete h.sheikMarks[mk];
      }
    }
    if ((h.sheikQShots || 0) > 0) {
      h.sheikQTimer -= dt;
      var needleGuard = 0;
      while ((h.sheikQShots || 0) > 0 && h.sheikQTimer <= 0 && needleGuard++ < 3) {
        h.sheikQTimer += 0.06;
        h.sheikQShots -= 1;
        var needleOff = h.sheikQShots === 1 ? 0 : 0.045;   // 第 2 針 0、第 3 針 +0.045
        sheikFireNeedle(h, h.sheikQAngle + needleOff, h.sheikQRm, h.sheikQAd,
                        h.sheikQCounts);
      }
    }
    if (h.sheikRush) {
      var rush = h.sheikRush;
      rush.t += dt;
      var slashTimes = [0.08, 0.19, 0.30];
      var slashGuard = 0;
      while (rush.slashes < 3 && rush.t >= slashTimes[rush.slashes] &&
             slashGuard++ < 4) {
        rush.slashes++;
        var slashTarget = null;
        if (rush.target && rush.target.alive && dist(h, rush.target) <= 180)
          slashTarget = rush.target;
        else {
          var slashBd = 150;
          enemyUnitsOf(h.team).forEach(function (u) {
            if (isKongFlying(u)) return;
            var ud = dist(h, u);
            if (ud < slashBd) { slashBd = ud; slashTarget = u; }
          });
        }
        var slashAng = slashTarget ? safeAngleTo(h, slashTarget, rush.angle)
                                   : rush.angle;
        h.facing = slashAng; h.atkAnim = 0.22; h.atkAnimAngle = slashAng;
        G.aoes.push({ kind: "sheikSlash", x: h.x, y: h.y, angle: slashAng,
                      final: rush.slashes >= 3, t: 0, dur: 0.24, team: h.team });
        if (slashTarget) {
          damage(slashTarget, (72 + 0.46 * rush.ad) * rush.rm, h,   // 任務四十五希克 R 保前收後
            { skill: true, isUlt: rush.slashes >= 3, dmgType: "phys" });
          addParticles(slashTarget.x, slashTarget.y - 10, 14, "#a855f7", 220, 0.4, 5);
          addParticles(slashTarget.x, slashTarget.y - 10, 8, "#2dd4bf", 170, 0.35, 4);
          if (rush.slashes >= 3 && slashTarget.alive)
            sheikDetonate(h, slashTarget, { consume: "all", mul: 1.22, fullBonus: true });   // 最後一斬全引爆 1.22 倍（滿 6 層額外 +1 層）
        }
        if (h.isPlayer) beep(980 + rush.slashes * 140, 0.07, "triangle", 0.035, 620);
      }
      if (rush.t >= rush.dur && rush.slashes >= 3) h.sheikRush = null;
    }
  }
  /* 任務十森喜鋼狀態機：Q 蓄力累積（鎖移動由 updatePlayer/updateAI 讀 kongLocked，
     此處累積時間並刷新霸體）、E 前搖結算、R 發射器 cast→fly→落地結算。
     飛行期間霸體續刷（避免空中被定身），不吃碰撞推擠（下方建築碰撞與
     separateUnits 皆跳過 fly 階段）與普攻鎖定（pickAttackTarget 等處跳過）。 */
  if (h.kongChargingQ) {
    h.kongChargeTime = Math.min(h.kongMaxCharge || 1.4, h.kongChargeTime + dt);
    h.kongHoldTime = (h.kongHoldTime || 0) + dt;   // 任務十七：按住總時長（防無限霸體）
    h.kongSuperArmorUntil = G.time + 0.12;   // 任務十一：僅蓄力中每幀刷新霸體，放開立即失效
    // 任務十二：蓄力可慢移（heroStats 移速 x0.30），不再強制 moving=false
    // 任務十七：蓄滿回饋只留弧金橘脈動＋高亮拳＋粒子＋音效，無倍率浮字
    if (h.kongChargeTime >= (h.kongMaxCharge || 1.4) && !h.kongFullNotified) {
      h.kongFullNotified = true;
      beep(880, 0.22, "triangle", 0.09, 1320);
      addParticles(h.x, h.y - 10, LOW_FX ? 10 : 24, "#fbbf24", 240, 0.5, 5);
      addParticles(h.x, h.y - 10, LOW_FX ? 5 : 12, "#fb923c", 170, 0.45, 4);
    }
    if (Math.random() < dt * 14)
      addParticles(h.x + (Math.random() * 36 - 18), h.y - 6, 2, "#fbbf24", 70, 0.4, 4);
    // 任務十七：按住達上限自動放開（滿蓄強化＋進冷卻），玩家仍按著也不再蓄力
    if (h.kongHoldTime >= KONG_MAX_HOLD) kongReleaseCharge(h);
  }
  if (h.kongWindup) {
    var kw = h.kongWindup;
    kw.t += dt; h.moving = false;
    h.facing = kw.angle;   // 任務十三：前搖鎖朝向（移動鎖由 kongLocked 處理）
    if (kw.t >= kw.dur) {
      h.kongWindup = null;
      h.atkAnim = 0.3; h.atkAnimAngle = kw.angle;
      var ks = heroStats(h), kDmg = (80 + 0.68 * ks.ad) * skillRankMul(h, "e");   // 任務四十三森喜鋼 E 下修
      // 任務十三矩形 OBB 結算：鎖定 (ox,oy,angle)，proj 前後、perp 左右；
      // 後方容錯 -18-u.r*0.4 貼臉不漏判，排除飛行中目標，暈眩 0.95s
      var cosA = Math.cos(kw.angle), sinA = Math.sin(kw.angle);
      enemyUnitsOf(h.team).forEach(function (u) {
        if (isKongFlying(u)) return;
        var dx = u.x - kw.ox, dy = u.y - kw.oy;
        var proj = dx * cosA + dy * sinA;
        var perp = Math.abs(-dx * sinA + dy * cosA);
        if (proj >= -18 - u.r * 0.4 && proj <= kw.len + u.r * 0.5 && perp <= kw.halfW + u.r * 0.5) {
          damage(u, kDmg, h, { skill: true, dmgType: "phys" });
          if (u.alive) {
            applyStun(u, 0.95, "暈眩");
          }
          addParticles(u.x, u.y - 10, 10, "#d6a05a", 200, 0.4, 4);
        }
      });
      // 塵土裂紋特效：矩形裂紋 aoe（render 繪製）＋沿矩形散布塵土粒子，shake 6
      G.aoes.push({ kind: "kongSlam", x: kw.ox, y: kw.oy, angle: kw.angle,
                    len: kw.len, halfW: kw.halfW, t: 0, dur: 0.45, team: h.team });
      for (var di = 0; di < (LOW_FX ? 5 : 9); di++) {
        var dProj = 24 + di * 22, dPerp = (di % 3 - 1) * 34;
        addParticles(kw.ox + cosA * dProj - sinA * dPerp,
                     kw.oy + sinA * dProj + cosA * dPerp,
                     LOW_FX ? 3 : 6, "#d6a05a", 240, 0.55, 5);
      }
      sfx("boom");
      if (!reducedMotion && distXY(h.x, h.y, G.player.x, G.player.y) < 700)
        G.cam.shake = Math.max(G.cam.shake, 6);
    }
  }
  if (h.kongLaunch) {
    var kl = h.kongLaunch;
    kl.t += dt; h.moving = false;
    h.kongSuperArmorUntil = Math.max(h.kongSuperArmorUntil || 0, G.time + 0.25);
    if (kl.phase === "cast") {
      if (Math.random() < dt * 16)
        addParticles(h.x + (Math.random() * 44 - 22), h.y + 16, 2, "#fb923c", 60, 0.45, 4.5);
      if (kl.t >= kl.castDur) {
        kl.phase = "fly"; kl.t = 0; kl.startX = h.x; kl.startY = h.y;
        addParticles(h.x, h.y, 36, "#fb923c", 280, 0.6, 6);
        if (h.isPlayer) sfx("dash");
      }
    } else {
      var kp = clamp(kl.t / kl.flyDur, 0, 1);
      var ke = kp * kp * (3 - 2 * kp);   // smoothstep 插值
      h.x = kl.startX + (kl.targetX - kl.startX) * ke;
      h.y = kl.startY + (kl.targetY - kl.startY) * ke;
      h.facing = Math.atan2(kl.targetY - kl.startY, kl.targetX - kl.startX);
      if (kp >= 1) {
        h.x = kl.targetX; h.y = kl.targetY;
        h.kongLaunch = null;
        var ls = heroStats(h), lDmg = (145 + 0.90 * ls.ad) * skillRankMul(h, "r");   // 任務四十三森喜鋼 R 下修
        enemyUnitsOf(h.team).forEach(function (u) {
          if (distXY(h.x, h.y, u.x, u.y) <= 170 + u.r * 0.5) {
            damage(u, lDmg, h, { skill: true, isUlt: true, dmgType: "phys" });
            if (u.alive) applySlow(u, 0.35, 1.5);
            addParticles(u.x, u.y - 10, 10, "#fb923c", 230, 0.45, 5, "spark");
          }
        });
        G.aoes.push({ kind: "ring", x: h.x, y: h.y, r: 170, t: 0, dur: 0.5, team: h.team });
        addParticles(h.x, h.y - 8, 30, "#fb923c", 330, 0.75, 5.5, "spark");
        sfx("boom");
        if (!reducedMotion && dist(h, G.player) < 760) G.cam.shake = Math.max(G.cam.shake, 5.5);
      }
    }
  }
  // 衝刺（距離已縮短，且下方會夾在地圖範圍內，不會飛出去）
  if (h.dashTime > 0) {
    var dashDt = Math.min(dt, h.dashTime);   // 精確位移距離，不受幀率影響
    h.dashTime -= dt;
    if (h.archetype === "fox" && h.foxDash) {
      /* 任務三十二火狐幻影：185px/0.09 秒速度極高，以 <=8px 小步進移動，
         每步結算路徑傷害（非建築/非飛行、每敵一次）並檢查建築碰撞——
         撞建築或世界邊界立即停在碰撞圓外，不穿建築；沿途生成共 4 道殘影。 */
      var foxDash = h.foxDash;
      var foxStepTotal = Math.sqrt(h.dashVx * h.dashVx + h.dashVy * h.dashVy) * dashDt;
      var foxSteps = Math.max(1, Math.ceil(foxStepTotal / 8));
      var foxBlocked = false;
      for (var fsi = 0; fsi < foxSteps && !foxBlocked; fsi++) {
        var foxPrevX = h.x, foxPrevY = h.y;
        h.x += h.dashVx * dashDt / foxSteps;
        h.y += h.dashVy * dashDt / foxSteps;
        var foxClampedX = clamp(h.x, 46, WORLD.w - 46);
        var foxClampedY = clamp(h.y, 60, WORLD.h - 60);
        if (foxClampedX !== h.x || foxClampedY !== h.y) {
          h.x = foxClampedX; h.y = foxClampedY; foxBlocked = true;
        }
        foxDash.traveled += distXY(foxPrevX, foxPrevY, h.x, h.y);
        while (foxDash.afterimages < 4 &&
               foxDash.traveled >= foxDash.afterimages * (185 / 3)) {
          G.aoes.push({ kind: "foxAfterimage", x: h.x, y: h.y,
                        angle: foxDash.angle, t: 0, dur: 0.30, team: h.team });
          foxDash.afterimages++;
        }
        enemyUnitsOf(h.team).forEach(function (u) {
          if (isKongFlying(u) || h.dashHitSet.indexOf(u) >= 0) return;
          if (dist(h, u) <= 34 + u.r * 0.5) {
            h.dashHitSet.push(u);
            damage(u, (46 + 0.44 * foxDash.ad) * foxDash.rm, h,   // 任務四十三火狐 W 下修
              { skill: true, dmgType: "phys" });
            addParticles(u.x, u.y - 10, 10, "#38bdf8", 190, 0.4, 4.5);
            addParticles(u.x, u.y - 10, 6, "#fb923c", 140, 0.35, 3.5);
          }
        });
      }
      if (foxBlocked) h.dashTime = 0;
      if (h.dashTime <= 0) {
        while (foxDash.afterimages < 4 && !foxBlocked) {
          G.aoes.push({ kind: "foxAfterimage", x: h.x, y: h.y,
                        angle: foxDash.angle, t: 0, dur: 0.30, team: h.team });
          foxDash.afterimages++;
        }
        h.foxDash = null;
      }
      addParticles(h.x, h.y, 2, "#38bdf8", 50, 0.35, 5);
    } else if (h.archetype === "sheik" && h.sheikDash) {
      /* 任務三十四希克瞬身/影舞突進（三十五 W 255）：W 255px/0.11s、R 最遠 290，
         以 <=8px 小步進移動，撞建築或世界邊界停在碰撞圓外不穿建築；
         W 路徑/終點敵人 (52+0.55ad)*rm 物理＋引爆基礎印記（每敵一次），
         R 僅移動（斬擊由 sheikRush 計時結算）；沿途共 3 道紫青殘影。 */
      var sheikDash = h.sheikDash;
      var sheikStepTotal = Math.sqrt(h.dashVx * h.dashVx + h.dashVy * h.dashVy) * dashDt;
      var sheikSteps = Math.max(1, Math.ceil(sheikStepTotal / 8));
      var sheikBlocked = false;
      for (var ssi = 0; ssi < sheikSteps && !sheikBlocked; ssi++) {
        var sheikPrevX = h.x, sheikPrevY = h.y;
        h.x += h.dashVx * dashDt / sheikSteps;
        h.y += h.dashVy * dashDt / sheikSteps;
        var sheikClampedX = clamp(h.x, 46, WORLD.w - 46);
        var sheikClampedY = clamp(h.y, 60, WORLD.h - 60);
        if (sheikClampedX !== h.x || sheikClampedY !== h.y) {
          h.x = sheikClampedX; h.y = sheikClampedY; sheikBlocked = true;
        }
        sheikDash.traveled += distXY(sheikPrevX, sheikPrevY, h.x, h.y);
        while (sheikDash.afterimages < 3 &&
               sheikDash.traveled >= sheikDash.afterimages * 70) {
          G.aoes.push({ kind: "sheikAfterimage", x: h.x, y: h.y,
                        angle: sheikDash.angle, t: 0, dur: 0.28, team: h.team });
          sheikDash.afterimages++;
        }
        if (sheikDash.kind === "w") {
          enemyUnitsOf(h.team).forEach(function (u) {
            if (isKongFlying(u) || h.dashHitSet.indexOf(u) >= 0) return;
            if (dist(h, u) <= 40 + u.r * 0.5) {
              h.dashHitSet.push(u);
              damage(u, (56 + 0.46 * sheikDash.ad) * sheikDash.rm, h,
                { skill: true, dmgType: "phys" });
              addParticles(u.x, u.y - 10, 12, "#a855f7", 200, 0.4, 4.5);
              addParticles(u.x, u.y - 10, 7, "#2dd4bf", 150, 0.35, 4);
              if (u.alive) sheikDetonate(h, u, { consume: "all", mul: 1.15, fullBonus: false });   // W 全引爆 1.15 倍，不吃滿 6 層額外層
            }
          });
        }
      }
      if (sheikBlocked) h.dashTime = 0;
      if (h.dashTime <= 0) h.sheikDash = null;
      addParticles(h.x, h.y, 2, "#a855f7", 50, 0.35, 5);
    } else {
      h.x += h.dashVx * dashDt; h.y += h.dashVy * dashDt;
      h.dashAfterimageT = (h.dashAfterimageT || 0) - dashDt;
      if (h.dashAfterimageT <= 0 && (h.dashAfterimageCount || 0) < 3) {
        spawnDashAfterimage(h, h.x, h.y, h.facing);
        h.dashAfterimageCount = (h.dashAfterimageCount || 0) + 1;
        h.dashAfterimageT = 0.055;
      }
      addParticles(h.x, h.y, 2, "#c4b5fd", 40, 0.35, 5);
    }
    // 任務九劍士影襲突進：路徑/終點附近（80px）敵人 25% 緩速 1.2s + 標記（每目標一次）
    if (h.archetype === "melee") {
      enemyUnitsOf(h.team).forEach(function (u) {
        if (dist(h, u) <= 80 + u.r * 0.5 && h.dashHitSet.indexOf(u) < 0) {
          h.dashHitSet.push(u);
          applySlow(u, 0.25, 1.2);
          u.swordMarkUntil = G.time + 2.0;
          addParticles(u.x, u.y - 10, 8, "#fda4af", 160, 0.35, 4);
        }
      });
    }
    // 任務十森喜鋼翻滾衝撞：路徑/終點半徑 95 敵人 35+0.35ad（每單位一次）
    if (h.archetype === "kong") {
      var kws = heroStats(h);
      enemyUnitsOf(h.team).forEach(function (u) {
        if (dist(h, u) <= 95 + u.r * 0.5 && h.dashHitSet.indexOf(u) < 0) {
          h.dashHitSet.push(u);
          damage(u, (35 + 0.35 * kws.ad) * skillRankMul(h, "w"), h, { skill: true, dmgType: "phys" });
          addParticles(u.x, u.y - 10, 8, "#d6a05a", 170, 0.35, 4);
        }
      });
    }
    // 任務二十六碧姬撞撞：撞敵英雄/建築/世界邊界或衝刺結束即引爆
    if (h.archetype === "peach" && h.peachDash) {
      var peachHitHero = G.heroes.some(function (o) {
        return o.alive && o.team !== h.team && !isKongFlying(o) && dist(h, o) <= h.r + o.r + 6;
      });
      var peachHitEdge = (h.x <= 47 && h.dashVx < 0) || (h.x >= WORLD.w - 47 && h.dashVx > 0) ||
        (h.y <= 61 && h.dashVy < 0) || (h.y >= WORLD.h - 61 && h.dashVy > 0);
      if (peachHitHero || peachHitEdge || h.dashTime <= 0)
        peachExplodeW(h);
    }
  }
  h.x = clamp(h.x, 46, WORLD.w - 46);
  h.y = clamp(h.y, 60, WORLD.h - 60);
  if (typeof resolveTerrainWalls === "function") resolveTerrainWalls(h);
  if (dt > 0.001) {
    var rawVx = (h.x - (h._vPrevX != null ? h._vPrevX : h.x)) / dt;
    var rawVy = (h.y - (h._vPrevY != null ? h._vPrevY : h.y)) / dt;
    if (rawVx * rawVx + rawVy * rawVy > 450 * 450) { rawVx = 0; rawVy = 0; }
    if (!h.moving && h.dashTime <= 0) { rawVx = 0; rawVy = 0; }
    h._velX = rawVx; h._velY = rawVy;
    h._vPrevX = h.x; h._vPrevY = h.y;
  }
}
function separateUnits() {
  /* 任務二十九移除英雄推擠：英雄-小兵、英雄-英雄（含野怪）完全不推擠，
     英雄可穿越兵線與敵方英雄；僅保留小兵-小兵輕微分散（係數 0.45，
     每幀修正重疊量的 45%，避免同波小兵疊成單點）。建築碰撞與 WORLD
     夾制由 updateHeroCommon（英雄）與下方小兵夾制保留。 */
  var units = G.minions.filter(function (m) { return m.alive; });
  for (var i = 0; i < units.length; i++) {
    for (var j = i + 1; j < units.length; j++) {
      var a = units[i], b = units[j];
      var dx = b.x - a.x, dy = b.y - a.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      var min = (a.r + b.r) * 0.82;
      if (d < min) {
        var ux, uy;
        if (d > 0.01) { ux = dx / d; uy = dy / d; }
        else {   // 完全重疊：以序號決定分散方向，不產生 NaN
          var sepAng = i * 2.399963 + j * 1.7;
          ux = Math.cos(sepAng); uy = Math.sin(sepAng);
        }
        var push = (min - d) * 0.45 / 2;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
      }
    }
  }
  // 任務十五邊界稽核：小兵分散後夾回世界內並避開野坑岩壁
  units.forEach(function (u) {
    u.x = clamp(u.x, u.r, WORLD.w - u.r);
    u.y = clamp(u.y, u.r, WORLD.h - u.r);
    if (typeof resolveTerrainWalls === "function") resolveTerrainWalls(u);
  });
}
