"use strict";
/* assets/js/state.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：全域狀態 G/makeHero/heroStats/裝備購買合成/技能點/gainXp/setLevel/setupWorld/spawnWave（純宣告） */
function itemById(id) { return ITEMS.filter(function (it) { return it.id === id; })[0]; }
function hasItem(h, id) { return h && h.items && h.items.indexOf(id) >= 0; }
/* 任務十九：散件抵扣與合成價格計算。散件 cost=price、需空位；
   大裝掃 recipe 找未標記的持有散件索引（雙同散件依實際持有數抵扣），
   deduct=匹配散件價和、cost=max(0, price-deduct)；
   canFit=(len-consume+1)<=6，滿 6 格持對應散件仍可直接合成。 */
function getItemPurchaseInfo(h, item) {
  if (!h || !item) return { cost: 0, origPrice: 0, deduct: 0, consumeIdx: [], canFit: false, canBuy: false };
  if (item.tier !== 2 || !item.recipe)
    return { cost: item.price, origPrice: item.price, deduct: 0, consumeIdx: [],
             canFit: h.items.length < MAX_ITEMS,
             canBuy: h.items.length < MAX_ITEMS && h.gold >= item.price };
  var used = {}, consumeIdx = [], deduct = 0;
  item.recipe.forEach(function (cid) {
    for (var i = 0; i < h.items.length; i++) {
      if (!used[i] && h.items[i] === cid) {
        used[i] = true; consumeIdx.push(i);
        var comp = itemById(cid);
        deduct += comp ? comp.price : 0;
        break;
      }
    }
  });
  var cost = Math.max(0, item.price - deduct);
  var canFit = (h.items.length - consumeIdx.length + 1) <= MAX_ITEMS;
  return { cost: cost, origPrice: item.price, deduct: deduct, consumeIdx: consumeIdx,
           canFit: canFit, canBuy: canFit && h.gold >= cost };
}
/* 任務十九：裝備屬性歸零重套 h.items（散件被合成消耗後無殘留），
   HP/MP 以比例維持並夾制（refreshHero keepRatio），合成不滿血變殘血。 */
function recalcHeroItems(h) {
  if (!h) return;
  h.bonusAd = 0; h.bonusAp = 0; h.bonusAtkSpd = 0; h.bonusSpeed = 0; h.bonusSpeedFlat = 0;
  h.bonusHp = 0; h.bonusMp = 0; h.bonusCdr = 0; h.lifesteal = 0; h.spellVamp = 0;
  h.armorPen = 0; h.magicPen = 0; h.bonusCrit = 0;
  h.bonusArmor = 0; h.bonusMr = 0;
  // 任務三十六新屬性欄位（暴傷/固定穿透/韌性/總法強%）
  h.bonusCritDmg = 0; h.flatArmorPen = 0; h.flatMagicPen = 0;
  h.bonusTenacity = 0; h.apPct = 0;
  // 任務五十二：基礎屬性可疊加，唯一被動（applyUnique 與 bootsSpeed）同名僅生效一次
  var seenUnique = {};
  var maxBootsSpeed = 0;
  h.items.forEach(function (id) {
    var it = itemById(id);
    if (!it) return;
    if (it.apply) it.apply(h);
    if (it.bootsSpeed && it.bootsSpeed > maxBootsSpeed) maxBootsSpeed = it.bootsSpeed;
    if (it.applyUnique && !seenUnique[it.id]) {
      seenUnique[it.id] = true;
      it.applyUnique(h);
    }
  });
  h.bonusSpeedFlat += maxBootsSpeed;
  refreshHero(h, true);
}
/* 任務五十二：實際購買（玩家 buyItem 與 AI aiBuy 共用）。解除大裝重複購買限制，
   基礎屬性可疊加、唯一被動由 recalcHeroItems 與 combat 僅生效一次。 */
function purchaseItem(h, item) {
  if (!h || !item) return null;
  var info = getItemPurchaseInfo(h, item);
  if (!info.canBuy) return null;
  h.gold -= info.cost;
  info.consumeIdx.slice().sort(function (a, b) { return b - a; })
    .forEach(function (idx) { h.items.splice(idx, 1); });
  h.items.push(item.id);
  if (h.preOrderItemId === item.id) h.preOrderItemId = null;
  recalcHeroItems(h);
  return info;
}
function sellItemPrice(item) {
  return item ? Math.floor(item.price * ITEM_SELL_RATIO + 1e-9) : 0;
}
/* 任務五十一：賣裝機制（以單位/陣營陣列單位為對象，維持 5v5 擴充彈性） */
function sellItem(h, slotIndex) {
  if (!h || !h.items || slotIndex < 0 || slotIndex >= h.items.length) return null;
  var id = h.items[slotIndex];
  var item = itemById(id);
  if (!item) return null;
  var refund = sellItemPrice(item);
  h.items.splice(slotIndex, 1);
  h.gold += refund;
  recalcHeroItems(h);
  h.hp = Math.min(h.hp, h.maxHp);
  h.mp = Math.min(h.mp, h.maxMp);
  if (!hasItem(h, "omni_weapon")) h.omniArmed = false;
  return { item: item, refund: refund, slotIndex: slotIndex };
}
function recommendedItems(h) {
  if (!h) return [];
  // 任務六十二：若有預購大裝，優先推薦買得起的前置小裝；買得起大裝本身時優先推該大裝
  if (h.preOrderItemId) {
    var pre = itemById(h.preOrderItemId);
    if (!pre) {
      h.preOrderItemId = null;
    } else {
      if (getItemPurchaseInfo(h, pre).canBuy) return [pre];
      if (pre.tier === 2 && pre.recipe && h.items.length < MAX_ITEMS) {
        var preOwned = {};
        h.items.forEach(function (id) { preOwned[id] = (preOwned[id] || 0) + 1; });
        var preMissing = [];
        pre.recipe.forEach(function (cid) {
          if (preOwned[cid] > 0) preOwned[cid]--;
          else if (preMissing.indexOf(cid) < 0) preMissing.push(cid);
        });
        return preMissing.map(itemById)
          .filter(function (it) { return it && h.gold >= it.price; })
          .slice(0, 2);
      }
      return [];
    }
  }
  var order = (REC_ORDER[h.archetype] || REC_ORDER.ranged).slice();
  // 依對手類型動態調整：對法師推魔防、對物理推物防、對坦克推穿透/重傷
  var foe = null;
  if (typeof G !== "undefined" && G && G.heroes)
    foe = G.heroes.filter(function (o) { return o !== h; })[0];
  if (foe) {
    var counter = null;
    // 克制推薦（新裝池）：對法師魔防鞋/仙靈、對坦克混沌/鋼鐵長槍、對物理物防鞋/護衛軍
    if (foe.archetype === "mage" || foe.archetype === "peach" || foe.archetype === "samus")
      counter = (h.archetype === "tank" || h.archetype === "melee" || h.archetype === "kong")
        ? "fairy_pendant" : "mr_boots";
    else if (foe.archetype === "tank" || foe.archetype === "kong")
      counter = (h.archetype === "mage" || h.archetype === "samus" || h.archetype === "peach")
        ? "chaos" : "steel_spear";
    else
      counter = (h.archetype === "tank" || h.archetype === "kong") ? "guard_shield" : "armor_boots";
    if (counter && h.items.indexOf(counter) < 0) {
      order = order.filter(function (id) { return id !== counter; });
      // 克制鞋取代推薦序中的鞋位，避免買兩雙鞋佔格
      var shoeIds = ["atkspd_boots", "mpen_boots", "cdr_boots", "mr_boots", "armor_boots"];
      var shoeIdx = -1;
      if (shoeIds.indexOf(counter) >= 0)
        for (var si = 0; si < order.length; si++)
          if (shoeIds.indexOf(order[si]) >= 0) { shoeIdx = si; break; }
      if (shoeIdx >= 0) order[shoeIdx] = counter;
      else order.splice(Math.min(1, order.length), 0, counter);   // 插在第 2 位，快速推薦看得到
    }
  }
  // 任務三十七：已持有任一雙鞋時，推薦序移除其他鞋，避免克制鞋買完後
  // 又照原 REC_ORDER 買第二雙鞋佔格（AI/訓練滿裝同樣受益）。
  var allShoeIds = ["atkspd_boots", "mpen_boots", "cdr_boots", "mr_boots", "armor_boots"];
  var ownedShoe = null;
  for (var oi = 0; oi < h.items.length; oi++)
    if (allShoeIds.indexOf(h.items[oi]) >= 0) { ownedShoe = h.items[oi]; break; }
  if (ownedShoe)
    order = order.filter(function (id) {
      return allShoeIds.indexOf(id) < 0 || id === ownedShoe;
    });
  // 依 REC_ORDER 找下一件未擁有的目標大裝（6 大裝滿了就隱藏）。
  // 滿 6 格時只選持有對應散件（可合成進展）的目標，避免克制插入的目標
  // 與持有散件不符造成推薦/AI 死鎖（第 6 大裝滿格合成不卡格）。
  var target = null;
  for (var i = 0; i < order.length; i++) {
    if (h.items.indexOf(order[i]) >= 0) continue;
    var cand = itemById(order[i]);
    if (h.items.length >= MAX_ITEMS &&
        getItemPurchaseInfo(h, cand).consumeIdx.length === 0) continue;
    target = cand; break;
  }
  if (!target) return [];
  // 買得起大裝（含散件折抵、滿格合成）優先推大裝
  if (getItemPurchaseInfo(h, target).canBuy) return [target];
  // 否則推目標大裝尚未擁有的散件中買得起且有空位者，最多 2 件（去重）；
  // 0 件回空陣列，快速推薦整區隱藏（任務十二鐵律）
  if (h.items.length >= MAX_ITEMS) return [];
  var owned = {};
  h.items.forEach(function (id) { owned[id] = (owned[id] || 0) + 1; });
  var missing = [];
  target.recipe.forEach(function (cid) {
    if (owned[cid] > 0) owned[cid]--;
    else if (missing.indexOf(cid) < 0) missing.push(cid);
  });
  return missing.map(itemById)
    .filter(function (it) { return it && h.gold >= it.price; })
    .slice(0, 2);
}

/* ===== 任務二十 LoL 式技能點 =====
   開局 1 點、每升 1 級 +1，Lv18 合計 18 點 = Q/W/E 各 5 + R 3。
   小技能隔級上限 cap=min(5,ceil(level/2))（1等1級/3等2級/5等3級/7等4級/9等滿）；
   大招門檻 6/11/16、上限 3。未學（rank 0）由 castSkill/startAim/
   kongStartCharge/updateAI 入口統一阻擋。死亡不重置（makeHero 才重置）。 */
function skillRankOf(h, key) { return (h && h.skillRanks && h.skillRanks[key]) || 0; }
function canLevelSkill(h, key) {
  if (!h || !h.skillRanks || (h.skillPoints || 0) <= 0) return false;
  var cur = h.skillRanks[key] || 0;
  if (key === "r") {
    var rCap = h.level >= 16 ? 3 : (h.level >= 11 ? 2 : (h.level >= 6 ? 1 : 0));
    return cur < rCap;
  }
  return cur < Math.min(5, Math.ceil(h.level / 2));
}
function levelUpSkill(h, key) {
  if (!canLevelSkill(h, key)) return false;
  h.skillRanks[key] = (h.skillRanks[key] || 0) + 1;
  h.skillPoints -= 1;
  if (h.isPlayer) {
    beep(990, 0.12, "triangle", 0.07, 1320);
    addParticles(h.x, h.y - 12, 16, "#ffd166", 170, 0.45, 4);
    updateSkillRankUI();
  }
  return true;
}
/* 技能等級成長：傷害/護盾/附傷倍率 QWE 0.76->1.20、R 0.85->1.20；
   基礎冷卻 QWE 每級 -5%（滿 -20%）、R 每級 -12%（滿 -24%），
   CDR 與訓練 cdMul 皆基於 skillBaseCd 再乘。 */
function skillRankMul(h, key) {
  var rank = Math.max(1, skillRankOf(h, key));
  return key === "r" ? 0.85 + (rank - 1) * 0.175 : 0.76 + (rank - 1) * 0.11;
}
function skillBaseCd(def, rank, key) {
  var r = Math.max(1, rank || 1);
  return def.cd * (1 - (r - 1) * (key === "r" ? 0.12 : 0.05));
}
/* ---------- 訓練場設定（只影響訓練場，不污染一般對戰） ---------- */
var trainSettings = {
  cdMul: 1,            // 0 = 無冷卻 / 0.5 / 1
  invincible: false, infMana: false,
  aiMode: "normal",    // normal | dummy | off
  minions: true, towerDmg: true, buildingInvincible: false, showDmg: true
};
function trainOn(key) { return !!(G && G.training && G.train && G.train[key]); }

/* ---------- 遊戲狀態 ---------- */
var G = null;
function initGameRng(seed) {
  var s = (seed >>> 0) || 0x12345678;
  if (G) { G.rngSeed = s; G.rngState = s; }
  return s;
}
function nextRand() {
  if (!G) return Math.random();
  if (!G.rngState) G.rngState = (G.rngSeed >>> 0) || 0x12345678;
  var t = (G.rngState = (G.rngState + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function newGameState(diffKey, heroId) {
  return {
    mode: "menu",            // menu | playing | paused | shop | train | info | ended
    training: false, train: null,
    online: false, onlineRole: "offline",
    _nextNetId: 1,
    tick: 0, rngSeed: 0x12345678, rngState: 0x12345678, renderAlpha: 1,
    diff: DIFFS[diffKey] || DIFFS.normal,
    diffKey: diffKey || "normal",
    heroId: ARCHETYPES[heroId] ? heroId : "ranged",
    time: 0,
    waveTimer: 2.2, waveCount: 0,
    heroes: [], minions: [], structures: [], monsters: [], monster: null,
    epic: { pitIndex: 0, nextSpawnAt: 120, kills: 0, initialized: false }, epicMonster: null,
    projectiles: [], pickups: [],   // 任務二十六：碧姬大桃子拾取物；任務五十三：6 組野怪陣列；v1.1-e：輪替史詩野怪
    particles: [], texts: [], aoes: [], fountainBeams: [], fountainTimer: 0.25,
    kills: { blue: 0, red: 0 },
    firstBlood: false,
    cam: { x: FOUNTAIN_POS.blue.x, y: FOUNTAIN_POS.blue.y, shake: 0 },   // setupWorld 會再對齊玩家
    winner: null
  };
}

function makeHero(team, archetype, x, y, isPlayer) {
  var arch = ARCHETYPES[archetype];
  var initFacing = team === "blue" ? LANE.angle : LANE.angle + Math.PI;
  return {
    kind: "hero", team: team, archetype: archetype,
    heroId: (team === "blue" ? "b_" : "r_") + (typeof G !== "undefined" && G ? (G._heroSeq = (G._heroSeq || 0) + 1) : 1),
    name: team === "blue" ? arch.blueName : arch.redName, isPlayer: !!isPlayer,
    x: x, y: y, r: 24, facing: initFacing,   // 任務十四：出生朝向沿兵線主軸
    propFlipY: Math.cos(initFacing) < 0 ? -1 : 1,
    level: 1, xp: 0, xpNext: xpToNext(1), gold: 500,
    passiveGoldTimer: 0, passiveGoldCarry: 0,
    preOrderItemId: null,
    _velX: 0, _velY: 0, _vPrevX: x, _vPrevY: y,
    skillPoints: 1, skillRanks: { q: 0, w: 0, e: 0, r: 0 },   // 任務二十：開局 1 點三選一，死亡不重置
    fountainHealCutUntil: 0,   // 任務二十：泉水雷射禁療到期時間
    // 任務二十四三鍵：utilCds 開局重置、死亡不重置（updateHeroCommon 照常遞減）；
    // recall 吟唱狀態與 recovery 持續回血狀態死亡/復活清除
    utilCds: { heal: 0, flicker: 0 }, utilCdTotals: { heal: RECOVERY_CD, flicker: FLICKER_CD },
    recallActive: false, recallTimer: 0, recallDur: RECALL_DUR,
    recoveryUntil: 0, recoveryRate: 0, recoveryFxAt: 0,
    hp: 1, mp: 1, maxHp: 1, maxMp: 1,
    bonusAd: 0, bonusAp: 0, bonusAtkSpd: 0, bonusSpeed: 0, bonusSpeedFlat: 0, bonusHp: 0, bonusMp: 0,
    bonusCdr: 0, lifesteal: 0, spellVamp: 0, armorPen: 0, magicPen: 0,
    bonusCrit: 0, bonusArmor: 0, bonusMr: 0,
    bonusCritDmg: 0, flatArmorPen: 0, flatMagicPen: 0, bonusTenacity: 0, apPct: 0,
    items: [], shield: 0, shieldUntil: 0,
    // 任務三十六裝備被動狀態：魔法盾/脫戰計時/疊層與內建冷卻；
    // 死神與涅槃冷卻、reviveCount 跨死亡保留（resetPassiveState 不清）
    magicShield: 0, magicShieldUntil: 0, lastCombatAt: 0,
    steelStacks: 0, steelUntil: 0, dragonCdUntil: 0,
    omniArmed: false, omniCdUntil: 0, furyStacks: 0, furyUntil: 0,
    burstCdUntil: 0, demonSlashCdUntil: 0, deathScytheCdUntil: 0,
    nirvanaCdUntil: 0, reviveCount: 0, nirvanaUntil: 0, nirvanaStasisUntil: 0,
    itemInvincibleUntil: 0, tenacityUntil: 0, atkSpdDownUntil: 0,
    flameTickAt: 0, demonBurnUntil: 0, demonBurnDps: 0,
    demonBurnSource: null, demonBurnTickAt: 0,
    redBurnUntil: 0, redBurnDps: 0, redBurnSource: null, redBurnTickAt: 0,
    itemSpeedUntil: 0, itemSpeedFactor: 0,
    cds: { q: 0, w: 0, e: 0, r: 0 }, cdTotals: { q: 1, w: 1, e: 1, r: 1 }, atkCd: 0, atkAnim: 0, atkAnimAngle: 0, atkFaceAngle: initFacing, atkFaceTimer: 0, castAnim: 0,
    slowUntil: 0, slowFactor: 0, stunUntil: 0, stunDur: 0, stunLabel: "", healCutUntil: 0,
    blueBuffUntil: 0, redBuffUntil: 0, epicBuffUntil: 0, lastDamagedAt: -99, lastHeroDamagedAt: -99,
    lastDamageHero: null, lastDamageHeroId: null, lastDamageTeam: null, lastDamageAt: -99,
    dashTime: 0, dashVx: 0, dashVy: 0, empowered: false, dashHitDone: false, trainHpBonus: 0,
    speedBuffUntil: 0, speedBuffFactor: 0,   // 任務七：刺客幽影步短暫加速計時器（遊俠翻滾加速共用）
    // 任務九 BUFF/標記計時器（makeHero 初始化清零、復活時亦清零，避免狀態殘留）
    rapidUntil: 0,        // 遊俠 Q 疾射連弩：攻速隨 Q 等級 +13%~+33%、普攻附傷（任務三十五收斂）
    overloadUntil: 0,     // 遊俠 R 狂熱齊射：攻速+26%、射程+35、普攻1.08x（任務四十三收斂）
    rollShotUntil: 0,     // 遊俠 E 翻滾後 2.5s 內下次普攻附帶移速
    armorBreakUntil: 0, armorBreakBy: null,   // 遊俠 W 破甲標記（掛在目標身上）
    comboBoostUntil: 0,   // 劍士 E 連段強化：下一次 Q/普攻 +20%（3s，用後消耗）
    swordMarkUntil: 0,    // 劍士破甲/緩速標記（掛在目標身上，E/W 命中）
    dashHitSet: [],       // 劍士 E / 森喜鋼 W 路徑命中去重
    // 任務十一被動計時器/層數（makeHero 初始化、死亡/復活 resetPassiveState 重置；
    // 刺客暗影獵殺與猩猩鋼鐵蠻力為即時計算，無欄位）
    rangedStacks: 0, rangedStackUntil: 0,   // 遊俠疾風連射：專注層數/到期
    meleePassiveUntil: 0,                   // 劍士連斬劍意：技能後強化普攻窗口
    magePassiveCdUntil: 0,                  // 法師秘法共鳴：觸發冷卻
    tankPassiveCdUntil: 0,                  // 坦克堅毅護壁：觸發冷卻
    // 任務十森喜鋼專用狀態（開局/復活/死亡重置歸零）
    kongChargingQ: false, kongChargeTime: 0, kongHoldTime: 0, kongMaxCharge: 1.4,
    kongChargedAtkReady: false, kongChargeRatio: 0,
    kongSuperArmorUntil: 0, kongSuperArmorDur: 0, kongWindup: null, kongLaunch: null, kongFullNotified: false,
    // 任務二十六碧姬公主：被動冷卻（死亡重置）、W 衝刺、R 吟唱；任務二十七移除強化普攻欄位；
    // 睡眠/中毒/奇諾比奧盾為全單位通用狀態（小兵/野怪亦有同欄位）
    peachPassiveCd: 0, peachDash: null, peachChannelR: null,
    // 任務二十八薩姆斯：被動冷卻/強化普攻（死亡重置）、Q 蓄能（獨立於森喜鋼）、R 雷射狀態
    samusPassiveCd: 0, samusEmpoweredAtk: false, samusEmpoweredUntil: 0,
    samusChargingQ: false, samusChargeTime: 0, samusHoldTime: 0, samusMaxCharge: 1.25,
    samusChargeAngle: null, samusFullNotified: false, samusBeam: null, samusMissileSide: 1,   // 任務六十七：蓄力 1.1->1.25
    // 任務三十二火狐：被動連攜窗/內建冷卻、Q 三連、W 幻影、E 反射罩、R 編隊（死亡/復活重置）
    foxComboUntil: 0, foxPassiveCd: 0, foxAtkSpdUntil: 0, foxReflectPct: 0, foxTripleRank: 1,
    foxTripleShots: 0, foxTripleTimer: 0, foxTripleActive: false,
    foxTripleTarget: null, foxTripleAngle: null, foxTripleRankMul: 1,
    foxDash: null, foxShieldUntil: 0, foxSquadron: null,
    // 任務三十三希克：影針印記表（目標 uid -> {stacks,until,target}，上限 6/4.5s）、
    // Q 連射佇列、W/R 突進狀態（死亡/復活重置；任務六十五 E 改炸裂丸減物防）
    sheikMarks: {}, sheikQShots: 0, sheikQTimer: 0, sheikQAngle: 0,
    sheikQRm: 1, sheikQAd: 0, sheikQCounts: null, sheikDash: null, sheikRush: null,
    stealthed: false, sheikStealthUntil: 0,
    sheikArmorShredUntil: 0, sheikArmorShredPct: 0, meleeRWindup: null,
    castLockTimer: 0, castLockTotal: 0,
    attackLockUntil: 0, attackLockDur: 0,
    atkChaseTarget: null, atkChaseMode: "auto", atkChaseAngle: null, atkChaseUntil: 0,
    yoneAtkCount: 0, yoneQStacks: 0, yoneQStackUntil: 0, yoneE: null, yoneRWindup: null,
    recoveryMpRate: 0, brickEWindup: null, brickRChannel: null, brickHookActive: false,
    magePermAp: 0, magePassiveCdUntil: 0, mageEShieldUntil: 0, mageEBacklashDmg: 0, mageECastId: 0, _skillCastSeq: 0,
    sleepUntil: 0, sleepDur: 0, poisonUntil: 0, poisonDps: 0, poisonSource: null, poisonTickAt: 0,
    toadShieldUntil: 0, toadOwner: null, toadDps: 0,
    levelUpFlashUntil: 0,
    revealUntil: 0,
    playerName: "",
    alive: true, respawn: 0, flash: 0, flashCrit: false,
    dashAfterimageT: 0, dashAfterimageCount: 0,
    kills: 0, deaths: 0, goldEarned: 0, dmgDealt: 0, streak: 0,
    ai: { think: 0, state: "push", subMode: "wave", stateLockUntil: 0,
          tx: x, ty: y, moveGoalX: x, moveGoalY: y, isMovingToGoal: false, jungleTarget: null,
          strafeDir: 1, strafeT: 0, buyIdx: 0,
          lastX: x, lastY: y, stuckT: 0, unstuckUntil: 0, unstuckDirY: 1,
          edgeStuckT: 0, edgeRetreatUntil: 0, kongReleaseAt: 0, samusReleaseAt: 0,
          nextSkillAt: 0, dodgeCheckAt: 0, aaPauseUntil: 0,
          lastKnownX: x, lastKnownY: y, lastKnownAt: 0 },   // 任務九塔邊緣；任務三十四 AI 只記隱匿前最後位置；任務四十六防抖/連招節奏/閃避冷卻
    walkPhase: 0, moving: false
  };
}
function heroStats(h) {
  var arch = ARCHETYPES[h.archetype];
  var d = (h.isPlayer || (typeof G !== "undefined" && G && G.online)) ? { hpMul: 1, adMul: 1, skillMul: 1 } : G.diff;
  var hasBuff = typeof G !== "undefined" && G && G.time < h.blueBuffUntil;
  var hasEpicBuff = typeof G !== "undefined" && G && G.time < (h.epicBuffUntil || 0);
  var epicOoc = hasEpicBuff && (G.time - (h.lastCombatAt || -99) >= 4.0) && (G.time - (h.lastDamagedAt || -99) >= 4.0);
  // 任務二十：成長步長 lvStep=(level-1)*0.72（Lv1 不變、Lv18 共 12.24 步，
  // 比舊 Lv12 的 11 步高約 11%，保留任務十九裝備差距不被基礎屬性蓋過）
  var lvStep = (h.level - 1) * 0.72;
  var apNow = (arch.ap + arch.apGrowth * lvStep + h.bonusAp + (h.magePermAp || 0)) * d.skillMul *
    (1 + (h.apPct || 0));   // 任務三十六皇冠：總法強 +30%
  // 極寒：法強 10% 轉雙防（百分點），各上限 22%（任務三十七收斂）
  var extremeDef = hasItem(h, "extreme_cold") ? Math.min(0.22, apNow * 0.0010) : 0;
  // 任務四十五攻速加算化：裝備攻速、炎怒疊層與技能/被動攻速改為加算並夾上限 2.35，降攻速減益仍以乘算套用
  var furyBonus = 0, atkDebuffMul = 1;
  if (typeof G !== "undefined" && G) {
    if (G.time < (h.furyUntil || 0)) furyBonus = 0.05 * Math.min(5, h.furyStacks || 0);
    if (G.time < (h.atkSpdDownUntil || 0)) atkDebuffMul *= 0.80;
    if (G.heroes && G.heroes.some(function (o) {
      return o !== h && o.alive && o.team !== h.team && hasItem(o, "paladin_shield") &&
        distXY(h.x, h.y, o.x, o.y) <= 180;
    })) atkDebuffMul *= 0.84;
  }
  var skillAtkBonus = 0;
  if (typeof G !== "undefined" && G) {
    if (G.time < (h.rapidUntil || 0))
      skillAtkBonus += 0.13 + (Math.max(1, skillRankOf(h, "q")) - 1) * 0.03;
    if (G.time < (h.overloadUntil || 0)) skillAtkBonus += 0.20;
    if (h.archetype === "ranged" && G.time < (h.rangedStackUntil || 0))
      skillAtkBonus += 0.03 * Math.min(5, h.rangedStacks || 0);
    if (h.archetype === "fox" && G.time < (h.foxShieldUntil || 0))
      skillAtkBonus += 0.24;
    if (h.archetype === "fox" && G.time < (h.foxAtkSpdUntil || 0))
      skillAtkBonus += 0.30;
  }
  // 任務三十六生命法杖：每 10% 魔吸轉 3% 冷卻（比例換算、上限 +12%）
  var lifeCdr = hasItem(h, "life_staff") ? Math.min(0.12, (h.spellVamp || 0) * 0.3) : 0;
  return {
    maxHp: Math.round((arch.hp + arch.hpGrowth * lvStep + h.bonusHp) * d.hpMul) + (h.trainHpBonus || 0),
    maxMp: arch.mp + arch.mpGrowth * lvStep + h.bonusMp,
    ad: (arch.ad + arch.adGrowth * lvStep + h.bonusAd) * d.adMul,
    ap: apNow,
    // 任務九：遊俠 Q/R 攻速與 R 射程加成統一在此讀取（basicAttack/AI/HUD 同步）
    atkSpd: Math.min(2.35, arch.atkSpd * (1 + h.bonusAtkSpd + furyBonus + skillAtkBonus)) * atkDebuffMul,
    // 任務十二：猩猩 Q 蓄力可慢移——蓄力中最終移速 x0.30（解除完全移動鎖）
    // 任務十九：散件/鞋子移速為固定值 bonusSpeedFlat（+22/+45），與百分比加成相加
    speed: (arch.speed * (1 + h.bonusSpeed +
      ((typeof G !== "undefined" && G && G.time < (h.speedBuffUntil || 0)) ? (h.speedBuffFactor || 0) : 0) +
      // 任務三十六裝備加速（聖劍暴擊 +12%／死神觸發 +15%，取較大者存 itemSpeedFactor）
      ((typeof G !== "undefined" && G && G.time < (h.itemSpeedUntil || 0)) ? (h.itemSpeedFactor || 0) : 0) +
      // 任務三十二火狐 E 反射罩：2.5 秒內移速 +25%（與被動加速 speedBuff 疊加）
      ((h.archetype === "fox" && typeof G !== "undefined" && G &&
        G.time < (h.foxShieldUntil || 0)) ? 0.25 : 0) +
      // 任務三十四希克 E 煙霧：自身煙霧區（G.aoes sheikSmoke）內移速 +14%（原 +22%）
      ((h.archetype === "sheik" && typeof G !== "undefined" && G && G.aoes &&
        G.aoes.some(function (a) {
          return a.kind === "sheikSmoke" && a.source === h &&
            distXY(h.x, h.y, a.x, a.y) <= a.r;
        })) ? 0.14 : 0) +
      ((h.archetype === "assassin" && h.yoneE) ? 0.22 : 0) +
      (epicOoc ? 0.15 : 0)) +
      (h.bonusSpeedFlat || 0)) *
      ((h.archetype === "kong" && h.kongChargingQ) ? 0.65 :
       ((h.archetype === "samus" && h.samusChargingQ)
         ? ((h.samusChargeTime || 0) >= (h.samusMaxCharge || 1.25) ? 0.75 : 0.80) : 1)),   // 任務六十七：薩姆斯蓄能 1.25s
    range: arch.range +
      ((typeof G !== "undefined" && G && G.time < (h.overloadUntil || 0)) ? 35 : 0),
    armor: Math.min(0.50, arch.armor + (arch.armorGrowth || 0) * lvStep + h.bonusArmor + extremeDef),
    mr: Math.min(0.50, (arch.mr || 0) + (arch.mrGrowth || 0) * lvStep + h.bonusMr + extremeDef),
    armorPen: Math.min(0.45, h.armorPen),
    magicPen: Math.min(0.45, h.magicPen),
    flatArmorPen: h.flatArmorPen || 0,
    flatMagicPen: h.flatMagicPen || 0,
    crit: Math.min(0.75, h.bonusCrit + (h.archetype === "assassin" ? 0.10 : 0)),
    critDmg: 1.55 + (h.bonusCritDmg || 0),   // 任務四十五：基礎暴擊 1.70->1.55，聖劍暴傷疊加（+10% 共 165%）
    // 任務三十六韌性：裝備韌性＋颶風暴擊臨時 25%，硬上限 40%
    tenacity: Math.min(0.40, (h.bonusTenacity || 0) +
      ((typeof G !== "undefined" && G && G.time < (h.tenacityUntil || 0)) ? 0.25 : 0)),
    skillMul: d.skillMul,
    cdr: Math.min(0.5, h.bonusCdr + lifeCdr + (hasBuff ? 0.15 : 0) + (hasEpicBuff ? 0.10 : 0))
  };
}
function refreshHero(h, keepRatio) {
  var s = heroStats(h);
  var hpRatio = h.maxHp > 1 ? h.hp / h.maxHp : 1;
  var mpRatio = h.maxMp > 1 ? h.mp / h.maxMp : 1;
  h.maxHp = s.maxHp; h.maxMp = s.maxMp;
  if (keepRatio) {
    h.hp = h.alive ? Math.min(h.maxHp, Math.max(1, hpRatio * h.maxHp)) : 0;
    h.mp = Math.min(h.maxMp, Math.max(0, mpRatio * h.maxMp));
  } else {
    h.hp = Math.min(h.hp, h.maxHp);
    h.mp = Math.min(h.mp, h.maxMp);
  }
}
function basicDamageOf(h) {
  // 任務七十：所有英雄普攻統一改為物理傷害並吃攻擊力（AD）係數
  return heroStats(h).ad;
}
function enemyUnitsOf(team) {
  var list = G.minions.concat(G.heroes);
  (G.monsters || []).forEach(function (mon) { if (mon && mon.alive) list.push(mon); });
  return list.filter(function (u) { return u.alive && u.team !== team; });
}
/* 任務十森喜鋼霸體：Q 蓄力 / E 前搖 / R 吟唱飛行期間免疫定身與暈眩，
   緩速減半（規格「緩速減半或免疫」取減半，保留一點牽制）。全遊戲定身/緩速
   皆經 applyStun/applySlow 套用（無直接寫 stunUntil 處），在此集中攔截。 */
function hasSuperArmor(u) { return !!(u && u.kind === "hero" && G && (G.time < (u.kongSuperArmorUntil || 0) || !!u.samusBeam)); }
/* 任務十一被動狀態重置：開局由 makeHero 初始化，死亡（killUnit）與復活
   （updateHeroCommon）呼叫此函式清層數/窗口/冷卻，避免跨死亡殘留。 */
function resetPassiveState(h) {
  if (!h) return;
  h.rangedStacks = 0; h.rangedStackUntil = 0;
  h.meleePassiveUntil = 0;
  h.magePassiveCdUntil = 0;
  h.tankPassiveCdUntil = 0;
  h.peachPassiveCd = 0;   // 任務二十六/二十七：死亡/復活重置碧姬被動冷卻
  h.samusPassiveCd = 0; h.samusEmpoweredAtk = false; h.samusEmpoweredUntil = 0;   // 任務二十八：死亡/復活重置薩姆斯被動
  // 任務三十二：死亡/復活重置火狐被動與全部技能暫態（連攜/三連/幻影/反射罩/編隊不跨死亡）
  h.foxComboUntil = 0; h.foxPassiveCd = 0; h.foxAtkSpdUntil = 0; h.foxReflectPct = 0; h.foxTripleRank = 1;
  h.foxTripleShots = 0; h.foxTripleTimer = 0; h.foxTripleActive = false;
  h.foxTripleTarget = null; h.foxTripleAngle = null; h.foxTripleRankMul = 1;
  h.foxDash = null; h.foxShieldUntil = 0; h.foxSquadron = null;
  if (h.archetype === "fox") h.dashTime = 0;
  // 任務三十三：死亡/復活重置希克印記與全部技能暫態（連射/突進/影舞不跨死亡）
  h.sheikMarks = {}; h.sheikQShots = 0; h.sheikQTimer = 0;
  h.sheikQCounts = null; h.sheikDash = null; h.sheikRush = null;
  h.stealthed = false; h.sheikStealthUntil = 0;   // 任務三十四：死亡/復活清隱匿與現形計時
  h.sheikArmorShredUntil = 0; h.sheikArmorShredPct = 0; h.meleeRWindup = null;
  h.castLockTimer = 0; h.castLockTotal = 0;
  h.attackLockUntil = 0; h.attackLockDur = 0;
  h.atkChaseTarget = null; h.atkChaseMode = "auto"; h.atkChaseAngle = null; h.atkChaseUntil = 0;
  h.yoneAtkCount = 0; h.yoneQStacks = 0; h.yoneQStackUntil = 0; h.yoneE = null; h.yoneRWindup = null;
  h.brickEWindup = null; h.brickRChannel = null; h.brickHookActive = false;
  h.magePassiveCdUntil = 0; h.mageEShieldUntil = 0; h.mageEBacklashDmg = 0;
  if (h.archetype === "sheik") h.dashTime = 0;
  // 任務三十六：死亡/復活清裝備疊層與暫態；死神/涅槃冷卻與 reviveCount 跨死亡保留不清零
  h.steelStacks = 0; h.steelUntil = 0; h.omniArmed = false;
  h.furyStacks = 0; h.furyUntil = 0; h.magicShield = 0; h.magicShieldUntil = 0;
  h.demonBurnUntil = 0; h.demonBurnDps = 0; h.demonBurnSource = null;
  h.itemInvincibleUntil = 0; h.tenacityUntil = 0; h.atkSpdDownUntil = 0;
  h.itemSpeedUntil = 0; h.itemSpeedFactor = 0; h.nirvanaUntil = 0; h.nirvanaStasisUntil = 0;
  h.stunDur = 0; h.stunLabel = ""; h.sleepDur = 0; h.kongSuperArmorDur = 0;
}
function makeStructure(team, kind, s, order) {   // 任務十四：以沿線距離 s 生成（d=0）；任務三十碰撞 st.r 塔 40->30、主堡 52->38（視覺底座 render 維持原尺寸）
  // 任務四十六：提高防禦塔/主堡血量（外塔 4000、內塔 4500、主堡 5200）
  var hp = kind === "nexus" ? NEXUS_HP : (order === 0 ? TOWER_HP_OUTER : TOWER_HP_INNER);
  var p = lanePoint(s, 0);
  return {
    kind: kind, team: team, x: p.x, y: p.y, order: order,
    // 任務三十：僅縮實體碰撞圓（塔 30/主堡 38），更容易繞塔走位
    r: kind === "nexus" ? 38 : 30, hp: hp, maxHp: hp, alive: true,
    atkCd: 0, aggroHero: null, aggroUntil: 0, flash: 0,
    stackTarget: null, stackCount: 0, stackLast: -99, currentTarget: null,
    name: kind === "nexus" ? "主堡" : (order === 0 ? "外塔" : "內塔")
  };
}
function makeMonster(camp) {
  var c = camp || JUNGLE_CAMPS[0];
  var spec = JUNGLE_CAMP_TYPES[c.campType] || JUNGLE_CAMP_TYPES.blue;
  return {
    kind: "monster", team: "neutral", id: c.id, side: c.side, campType: c.campType,
    name: spec.label,
    x: c.x, y: c.y, homeX: c.x, homeY: c.y, r: spec.r,
    hp: spec.hp, maxHp: spec.hp, ad: spec.ad, speed: spec.speed, atkCdBase: spec.atkCd,
    goldValue: spec.gold, xpValue: spec.xp, healPct: spec.healPct, healFlat: spec.healFlat || 0,
    respawnDur: spec.respawn, buffType: spec.buff,
    alive: false, spawnedOnce: false, atkCd: 0, flash: 0,
    facing: c.d < 0 ? (LANE.angle + Math.PI / 2) : (LANE.angle - Math.PI / 2),
    aggro: null, respawnAt: JUNGLE_INITIAL_SPAWN, respawns: 0,
    leashRange: JUNGLE_LEASH_RANGE, leashOutTimer: 0,
    walkPhase: 0, moving: false, slowUntil: 0, slowFactor: 0, stunUntil: 0,
    shield: 0, shieldUntil: 0, sleepUntil: 0,
    poisonUntil: 0, poisonDps: 0, poisonSource: null, poisonTickAt: 0,
    redBurnUntil: 0, redBurnDps: 0, redBurnSource: null, redBurnTickAt: 0,
    toadShieldUntil: 0, toadOwner: null, toadDps: 0,
    speedBuffUntil: 0, speedBuffFactor: 0
  };
}
function setupWorld(diffKey, heroId, aiHeroId) {
  G = newGameState(diffKey, heroId);
  var playerArch = G.heroId;
  var others = Object.keys(ARCHETYPES).filter(function (id) { return id !== playerArch; });
  // 任務十一自選對手：指定角色直接生成（允許鏡像）；"random"/未指定維持從玩家以外隨機
  var aiArch = (aiHeroId && aiHeroId !== "random" && ARCHETYPES[aiHeroId])
    ? aiHeroId : others[Math.floor(Math.random() * others.length)];
  G.aiHeroId = aiArch;
  G.monsters = JUNGLE_CAMPS.map(makeMonster);
  if (typeof makeEpicMonster === "function") {
    var epicMon = makeEpicMonster();
    G.epicMonster = epicMon;
    G.monsters.push(epicMon);
  }
  G.monster = G.monsters[0] || null;
  // 任務十二泉水/主堡分離：出生在各自泉水中心（藍 260,1820 / 紅 3640,260）
  var player = makeHero("blue", playerArch, FOUNTAIN_POS.blue.x, FOUNTAIN_POS.blue.y, true);
  var ai = makeHero("red", aiArch, FOUNTAIN_POS.red.x, FOUNTAIN_POS.red.y, false);
  G.heroes = [player, ai];
  G.player = player; G.aiHero = ai;
  // 沿線 s 生成（d=0）：任務六十九地圖放大 30% 後重拉塔距
  // 藍主堡 s=260、藍內塔 s=695（距主堡 435、重疊 170）、藍外塔 s=1270（距內塔 575、重疊 45）、
  // 紅外塔 len-1270、紅內塔 len-695、紅主堡 len-260（兩隊外塔間距約 1182.6，扣雙塔射程 620 後安全對線區約 562.6）
  G.structures = [
    makeStructure("blue", "nexus", 260, 2),
    makeStructure("blue", "tower", 695, 1),
    makeStructure("blue", "tower", 1270, 0),
    makeStructure("red", "tower", LANE.len - 1270, 0),
    makeStructure("red", "tower", LANE.len - 695, 1),
    makeStructure("red", "nexus", LANE.len - 260, 2)
  ];
  G.heroes.forEach(function (h) { refreshHero(h, false); h.hp = h.maxHp; h.mp = h.maxMp; });
  aiSpendSkillPoints(ai);   // 任務二十：AI 開局自動點第一招（玩家保留 1 點自選）
  G.cam.x = player.x; G.cam.y = player.y;
}
function getHeroSpawnPos(team, indexInTeam, teamCount) {
  var base = FOUNTAIN_POS[team] || FOUNTAIN_POS.blue;
  if (!teamCount || teamCount <= 1) return { x: base.x, y: base.y };
  var step = 72;
  var offset = (indexInTeam - (teamCount - 1) * 0.5) * step;
  return {
    x: clamp(base.x + LANE.nx * offset, 46, WORLD.w - 46),
    y: clamp(base.y + LANE.ny * offset, 60, WORLD.h - 60)
  };
}
function setupCustomWorld(matchConfig, localPeerId) {
  var slots = (matchConfig && Array.isArray(matchConfig.slots)) ? matchConfig.slots : [];
  var mySlot = slots.filter(function (s) { return !s.isBot && s.peerId === localPeerId; })[0] || slots[0];
  var diffKey = (matchConfig && matchConfig.diffKey) || "normal";
  G = newGameState(diffKey, (mySlot && mySlot.heroId) || "ranged");
  G.matchConfig = matchConfig || null;
  G.monsters = JUNGLE_CAMPS.map(makeMonster);
  if (typeof makeEpicMonster === "function") {
    var epicMon = makeEpicMonster();
    G.epicMonster = epicMon;
    G.monsters.push(epicMon);
  }
  G.monster = G.monsters[0] || null;
  var teamTotals = { blue: 0, red: 0 };
  var teamSeen = { blue: 0, red: 0 };
  slots.forEach(function (sl) { if (sl && (sl.team === "blue" || sl.team === "red")) teamTotals[sl.team]++; });
  G.heroes = [];
  var localHero = null, firstEnemy = null;
  slots.forEach(function (sl) {
    if (!sl || !sl.heroId || !ARCHETYPES[sl.heroId]) return;
    var team = sl.team === "red" ? "red" : "blue";
    var idx = teamSeen[team]++;
    var sp = getHeroSpawnPos(team, idx, teamTotals[team]);
    var isMe = !sl.isBot && sl.peerId === localPeerId;
    var h = makeHero(team, sl.heroId, sp.x, sp.y, isMe);
    h.slotId = sl.slotId;
    h.peerId = sl.peerId || null;
    h.isBot = !!sl.isBot;
    h.playerName = sl.name || (sl.isBot ? "標準電腦" : "");
    h.spawnX = sp.x;
    h.spawnY = sp.y;
    h.facing = team === "blue" ? LANE.angle : LANE.angle + Math.PI;
    if (h.isBot) {
      aiSpendSkillPoints(h);
    } else {
      h.skillRanks = { q: 0, w: 0, e: 0, r: 0 };
      h.skillPoints = 1;
    }
    G.heroes.push(h);
    if (isMe) localHero = h;
  });
  if (!localHero) localHero = G.heroes[0];
  firstEnemy = G.heroes.filter(function (h) { return localHero && h.team !== localHero.team; })[0] || G.heroes[1] || localHero;
  G.player = localHero;
  G.aiHero = firstEnemy;
  G.aiHeroId = firstEnemy ? firstEnemy.archetype : G.heroId;
  G.heroId = localHero ? localHero.archetype : G.heroId;
  G.structures = [
    makeStructure("blue", "nexus", 260, 2),
    makeStructure("blue", "tower", 695, 1),
    makeStructure("blue", "tower", 1270, 0),
    makeStructure("red", "tower", LANE.len - 1270, 0),
    makeStructure("red", "tower", LANE.len - 695, 1),
    makeStructure("red", "nexus", LANE.len - 260, 2)
  ];
  G.heroes.forEach(function (h) { refreshHero(h, false); h.hp = h.maxHp; h.mp = h.maxMp; });
  if (localHero) { G.cam.x = localHero.x; G.cam.y = localHero.y; }
}
function nexusOf(team) { return G.structures.filter(function (s) { return s.team === team && s.kind === "nexus"; })[0]; }
function towersOf(team) { return G.structures.filter(function (s) { return s.team === team && s.kind === "tower" && s.alive; }); }
function structureInvulnerable(s) {
  if (!s.alive) return true;
  if (trainOn("buildingInvincible")) return true;
  if (s.kind === "nexus") return towersOf(s.team).length > 0;
  if (s.order === 1) return towersOf(s.team).some(function (t) { return t.order === 0; });
  return false;
}
function frontStructure(team) {
  // 該隊最靠前線（最先被打）的存活建築
  var alive = G.structures.filter(function (s) { return s.team === team && s.alive; });
  alive.sort(function (a, b) { return a.order - b.order; });
  return alive[0] || null;
}

/* ---------- 傷害 / 經驗 / 金錢 ---------- */
function gainGold(h, amt, showAt) {
  h.gold += amt; h.goldEarned += amt;
  if (h.isPlayer && showAt) addText(showAt.x, showAt.y, "+" + amt + " 🪙", "#ffd97a");
}
function gainXp(h, amt) {
  if (h.level >= MAX_LEVEL) return;
  h.xp += amt;
  while (h.xp >= h.xpNext && h.level < MAX_LEVEL) {
    h.xp -= h.xpNext; h.level++;
    h.xpNext = xpToNext(h.level);
    h.skillPoints = (h.skillPoints || 0) + 1;   // 任務二十：每升 1 級 +1 技能點
    refreshHero(h, true);
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.18);
    h.mp = Math.min(h.maxMp, h.mp + h.maxMp * 0.25);
    h.levelUpFlashUntil = G.time + 2.6;
    addParticles(h.x, h.y, 26, "#c084fc", 150, 0.7, 4);
    if (h.isPlayer) {
      sfx("level");
      updateSkillRankUI();
    } else {
      if (!(G && G.online)) aiSpendSkillPoints(h);   // AI 升級立即自動點技（線上對戰紅隊由玩家自選，不自動點）
      if (h.level % 3 === 0) feed("敵方英雄升到 " + h.level + " 級");
    }
  }
  if (h.level >= MAX_LEVEL) h.xp = 0;
}
/* ---------- 小兵 ---------- */
function spawnWave() {
  G.waveCount++;
  var baseScale = 1 + Math.min(G.time, MINION_RAMP_START) / 60 * 0.04;
  var rampMin = Math.max(0, (G.time - MINION_RAMP_START) / 60);
  var hpScale = Math.min(MINION_HP_SCALE_CAP, baseScale + rampMin * MINION_RAMP_HP_PER_MIN);
  var adScale = Math.min(MINION_AD_SCALE_CAP, baseScale + rampMin * MINION_RAMP_AD_PER_MIN);
  ["blue", "red"].forEach(function (team) {
    var pushSign = teamPushSign(team);   // 任務十四：沿 s 軸推向敵方（藍 +1 / 紅 -1）
    // 任務五十八：兵線改為固定一波 3 隻（2 近戰 + 1 遠程；拆掉對方內塔後 1 隻近戰升級為攻城車）
    var foeInner = G.structures.filter(function (s) {
      return s.team !== team && s.kind === "tower" && s.order === 1;
    })[0];
    var comp = (foeInner && !foeInner.alive)
      ? ["siege", "melee", "caster"]
      : ["melee", "melee", "caster"];
    // 主堡前方出兵（s 座標）：藍 lanePoint(315,laneOff)、紅 lanePoint(len-315,laneOff)
    // （不經過泉水；隊形錯位沿 s 軸 pushSign*(i%3)*34）
    var spawnS = team === "blue" ? 315 : LANE.len - 315;
    comp.forEach(function (type, i) {
      var laneOff = [-26, 0, 26][i % 3];
      // 任務五十八經濟重校（3 隻/波）：單波總金錢 62*2+56 = 180（原 40*3+30*2 = 180）、
      // 單波總經驗 68*2+64 = 200（原 42*3+37*2 = 200），維持第一波穩升 2 等與整體發育節奏
      var base = type === "melee" ? { hp: 490, ad: 12, range: 42, r: 17, speed: 92, gold: 62, xp: 68 }
               : type === "caster" ? { hp: 340, ad: 15, range: 155, r: 15, speed: 92, gold: 56, xp: 64 }
               : { hp: 1220, ad: 24, range: 52, r: 26, speed: 78, gold: 110, xp: 135 };
      var sp = lanePoint(spawnS + pushSign * (i % 3) * 34, laneOff);
      G.minions.push({
        id: "m" + (++G._nextNetId),
        kind: "minion", type: type, team: team,
        x: sp.x, y: sp.y,
        laneOff: laneOff, r: base.r,
        hp: base.hp * hpScale, maxHp: base.hp * hpScale,
        ad: base.ad * adScale, range: base.range, speed: base.speed,
        goldValue: base.gold,
        xpValue: Math.round(base.xp * (1 + Math.min(10, G.time / 60) * 0.06)),
        atkCd: nextRand() * 0.4, alive: true, flash: 0,
        facing: team === "blue" ? LANE.angle : LANE.angle + Math.PI,
        aggroTarget: null, aggroUntil: 0, walkPhase: Math.random() * 6,
        slowUntil: 0, slowFactor: 0, stunUntil: 0, shield: 0, shieldUntil: 0,
        sleepUntil: 0, poisonUntil: 0, poisonDps: 0, poisonSource: null, poisonTickAt: 0,
        redBurnUntil: 0, redBurnDps: 0, redBurnSource: null, redBurnTickAt: 0,
        toadShieldUntil: 0, toadOwner: null, toadDps: 0,
        revealUntil: 0,
        speedBuffUntil: 0, speedBuffFactor: 0   // 任務二十六：碧姬 Q 加速/E 護盾/睡眠/中毒
      });
    });
  });
  if (G.waveCount === 1) feed("小兵出發，沿線推進！");
}
/* ---------- 訓練場面板 ---------- */
function setLevel(h, lv) {
  // 任務二十：上限 18；技能點總量=等級（已花點數扣除），降到已花點數
  // 以下時重置技能等級（回到 1 級 = 全重置、1 點重選）。AI 立即自動點技。
  var prevLv = h.level;
  h.level = clamp(lv, 1, MAX_LEVEL);
  if (h.level > prevLv && G) h.levelUpFlashUntil = G.time + 2.2;
  h.xp = 0;
  h.xpNext = xpToNext(h.level);
  var spent = ["q", "w", "e", "r"].reduce(function (a, k) { return a + skillRankOf(h, k); }, 0);
  if (spent > h.level) { h.skillRanks = { q: 0, w: 0, e: 0, r: 0 }; spent = 0; }
  h.skillPoints = h.level - spent;
  refreshHero(h, false);
  h.hp = h.maxHp; h.mp = h.maxMp;
  if (!h.isPlayer) aiSpendSkillPoints(h);
  else updateSkillRankUI();
}
