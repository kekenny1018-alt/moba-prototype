"use strict";
/* assets/js/data.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：靜態資料 ARCHETYPES/ITEMS/ITEM_CATS/REC_ORDER/SKILL_TAGS/AI_SKILL_ORDER/isMeleeLike（純宣告） */
/* ---------- 裝備（9 散件＋20 大裝合成，欄位上限 6） ----------
   效果類型參考常見 MOBA 裝備：物攻/攻速/暴擊/吸血/物穿、法強/法穿/冷卻/回魔、
   生命/物防/魔防/移速、治療護盾強化，及普攻附傷、技能緩速、低血護盾、重傷、擊殺回復、法術吸血 */
var MAX_ITEMS = 6;
var ITEM_CATS = ["全部", "散件", "物理", "法術", "防禦", "移速"];
/* 任務十九：9 件散件（tier 1，開局 500g 只能買 1 件）＋ 20 件大裝（tier 2，
   recipe 兩散件、總價高於散件和＝合成費；持有散件依 getItemPurchaseInfo 折抵）。
   物理/坦克裝大幅強化、法裝收斂 AP（滿裝裝備 AP 258）並漲價至 2050–2400。
   apply 只寫 bonus 欄位（不直接加 hp/mp），購買/合成後由 recalcHeroItems
   歸零重套並以比例維持 HP/MP，避免散件被消耗時殘留屬性。移速為固定值
   bonusSpeedFlat（heroStats 相加），防禦/攻速/暴擊/穿透/吸血/CDR 為小數。 */
var ITEMS = [
  /* 散件 tier 1 */
  { id: "c_sword",  tier: 1, cat: "散件", icon: "⚔️", name: "長劍",     shortTag: "攻擊強化", price: 350, fit: "物理", desc: "攻擊力 +20。", apply: function (h) { h.bonusAd += 20; } },
  { id: "c_dagger", tier: 1, cat: "散件", icon: "🗡️", name: "疾風匕首", shortTag: "攻速加成", price: 350, fit: "物理", desc: "攻擊速度 +18%。", apply: function (h) { h.bonusAtkSpd += 0.18; } },
  { id: "c_cloak",  tier: 1, cat: "散件", icon: "🎯", name: "暴擊斗篷", shortTag: "暴擊機率", price: 450, fit: "物理", desc: "暴擊率 +14%（暴擊造成 175% 傷害）。", apply: function (h) { h.bonusCrit += 0.14; } },
  { id: "c_tome",   tier: 1, cat: "散件", icon: "📖", name: "增幅典籍", shortTag: "法術強度", price: 400, fit: "法師", desc: "法術強度 +22。", apply: function (h) { h.bonusAp += 22; } },
  { id: "c_charm",  tier: 1, cat: "散件", icon: "💧", name: "魔力護符", shortTag: "魔力冷卻", price: 350, fit: "法師/輔助", desc: "最大魔力 +140，冷卻縮減 +6%。", apply: function (h) { h.bonusMp += 140; h.bonusCdr += 0.06; } },
  { id: "c_ruby",   tier: 1, cat: "散件", icon: "❤️", name: "紅寶石",   shortTag: "生命上限", price: 400, fit: "通用", desc: "最大生命 +220。", apply: function (h) { h.bonusHp += 220; } },
  { id: "c_cloth",  tier: 1, cat: "散件", icon: "🛡️", name: "布甲",     shortTag: "物理防禦", price: 350, fit: "防禦", desc: "物理減傷 +6%。", apply: function (h) { h.bonusArmor += 0.06; } },
  { id: "c_mantle", tier: 1, cat: "散件", icon: "🔮", name: "抗魔斗篷", shortTag: "魔法防禦", price: 350, fit: "防禦", desc: "魔法減傷 +6%。", apply: function (h) { h.bonusMr += 0.06; } },
  { id: "c_boots",  tier: 1, cat: "散件", icon: "👟", name: "疾行草鞋", shortTag: "基礎移速", price: 300, fit: "通用", desc: "移動速度 +22。", apply: function (h) { h.bonusSpeedFlat += 22; } },
  /* 物理大裝 tier 2（1800–2150，大幅強化） */
  { id: "sword",   tier: 2, recipe: ["c_sword", "c_sword"],   cat: "物理", icon: "🗡️", name: "烈焰長劍", shortTag: "攻擊強化", price: 2100, fit: "射手/鬥士", desc: "攻擊力 +72，普攻與物理技能都大幅更痛。", apply: function (h) { h.bonusAd += 72; } },
  { id: "crit",    tier: 2, recipe: ["c_dagger", "c_cloak"],  cat: "物理", icon: "🧣", name: "暴擊披風", shortTag: "攻速暴擊", price: 1950, fit: "射手", desc: "攻擊速度 +45%，暴擊率 +28%（暴擊造成 175% 傷害）。", apply: function (h) { h.bonusAtkSpd += 0.45; h.bonusCrit += 0.28; } },
  { id: "ring",    tier: 2, recipe: ["c_sword", "c_ruby"],    cat: "物理", icon: "💍", name: "吸血戒指", shortTag: "物理吸血", price: 2000, fit: "射手/鬥士", desc: "攻擊力 +58，最大生命 +250，普攻吸血 16%，邊打邊回血。", apply: function (h) { h.bonusAd += 58; h.bonusHp += 250; h.lifesteal += 0.16; } },
  { id: "axe",     tier: 2, recipe: ["c_sword", "c_sword"],   cat: "物理", icon: "🪓", name: "破甲戰斧", shortTag: "物理穿透", price: 2050, fit: "鬥士/射手", desc: "攻擊力 +62，物理穿透 26%（無視目標部分物防，打坦克更好用）。", apply: function (h) { h.bonusAd += 62; h.armorPen += 0.26; } },
  { id: "thunder", tier: 2, recipe: ["c_dagger", "c_sword"],  cat: "物理", icon: "⚡", name: "雷霆之刃", shortTag: "普攻附傷", price: 1900, fit: "射手/鬥士", desc: "攻擊力 +40，攻擊速度 +38%，被動：普攻額外附帶 45 點魔法傷害。", apply: function (h) { h.bonusAd += 40; h.bonusAtkSpd += 0.38; } },
  { id: "reaper",  tier: 2, recipe: ["c_sword", "c_cloth"],   cat: "物理", icon: "🌙", name: "斷罪之鐮", shortTag: "重傷克制", price: 1800, fit: "打回復型對手", desc: "攻擊力 +48，物理減傷 +8%，被動【重傷】：命中敵方英雄使其回復量 -40%，持續 3 秒（泉水除外）。", apply: function (h) { h.bonusAd += 48; h.bonusArmor += 0.08; } },
  /* 法術大裝 tier 2（2050–2400，收斂 AP、價格高於物理/坦克） */
  { id: "wand",    tier: 2, recipe: ["c_tome", "c_tome"],   cat: "法術", icon: "🪄", name: "奧術法杖",   shortTag: "法術爆發", price: 2400, fit: "法師", desc: "法術強度 +68，法術普攻與技能傷害大幅提升。", apply: function (h) { h.bonusAp += 68; } },
  { id: "tome",    tier: 2, recipe: ["c_tome", "c_charm"],  cat: "法術", icon: "📘", name: "星塵法典",   shortTag: "冷卻回魔", price: 2050, fit: "法師", desc: "法術強度 +48，最大魔力 +280，冷卻縮減 +15%。", apply: function (h) { h.bonusAp += 48; h.bonusMp += 280; h.bonusCdr += 0.15; } },
  { id: "voidstaff", tier: 2, recipe: ["c_tome", "c_tome"], cat: "法術", icon: "🔱", name: "虛空法穿杖", shortTag: "法術穿透", price: 2200, fit: "法師打坦克", desc: "法術強度 +52，法術穿透 24%（無視目標部分魔防）。", apply: function (h) { h.bonusAp += 52; h.magicPen += 0.24; } },
  { id: "soulorb", tier: 2, recipe: ["c_tome", "c_ruby"],   cat: "法術", icon: "🔮", name: "噬魂寶珠",   shortTag: "法術吸血", price: 2150, fit: "法師", desc: "法術強度 +46，最大生命 +260，法術吸血 14%（技能傷害的一部分轉為回復）。", apply: function (h) { h.bonusAp += 46; h.bonusHp += 260; h.spellVamp += 0.14; } },
  { id: "frost",   tier: 2, recipe: ["c_tome", "c_ruby"],   cat: "法術", icon: "❄️", name: "冰霜權杖",   shortTag: "技能緩速", price: 2100, fit: "法師", desc: "法術強度 +44，最大生命 +300，被動：技能命中使敵人緩速 25%，持續 1.5 秒。", apply: function (h) { h.bonusAp += 44; h.bonusHp += 300; } },
  /* 防禦大裝 tier 2（1700–1950，大幅強化血量與雙防） */
  { id: "crystal", tier: 2, recipe: ["c_ruby", "c_ruby"],    cat: "防禦", icon: "💎", name: "生命水晶", shortTag: "生命防禦", price: 1800, fit: "通用", desc: "最大生命 +780，每秒回復生命 +10。", apply: function (h) { h.bonusHp += 780; h.bonusRegen += 10; } },
  { id: "armor",   tier: 2, recipe: ["c_cloth", "c_ruby"],   cat: "防禦", icon: "🛡️", name: "守護鎧甲", shortTag: "物理防禦", price: 1850, fit: "對物理對手", desc: "最大生命 +420，物理減傷 +16%。", apply: function (h) { h.bonusHp += 420; h.bonusArmor += 0.16; } },
  { id: "cloak",   tier: 2, recipe: ["c_mantle", "c_ruby"],  cat: "防禦", icon: "🧥", name: "秘銀斗篷", shortTag: "魔法防禦", price: 1850, fit: "對法師對手", desc: "最大生命 +420，魔法減傷 +16%。", apply: function (h) { h.bonusHp += 420; h.bonusMr += 0.16; } },
  { id: "unyielding", tier: 2, recipe: ["c_ruby", "c_cloth"], cat: "防禦", icon: "💖", name: "不屈之心", shortTag: "護盾保命", price: 1950, fit: "坦克/鬥士", desc: "最大生命 +460，物理減傷 +10%，被動：生命低於 35% 時自動獲得護盾（冷卻 50 秒）。", apply: function (h) { h.bonusHp += 460; h.bonusArmor += 0.10; } },
  { id: "regen",   tier: 2, recipe: ["c_ruby", "c_mantle"],  cat: "防禦", icon: "🌿", name: "回復吊墜", shortTag: "生命回復", price: 1750, fit: "坦克輔助", desc: "最大生命 +580，魔法減傷 +10%，每秒回復生命 +14、魔力 +4，賴線更久。", apply: function (h) { h.bonusHp += 580; h.bonusMr += 0.10; h.bonusRegen += 14; h.bonusMpRegen += 4; } },
  { id: "healbadge", tier: 2, recipe: ["c_charm", "c_ruby"], cat: "防禦", icon: "✨", name: "治癒聖徽", shortTag: "治療護盾", price: 1700, fit: "坦克輔助", desc: "最大生命 +420，冷卻縮減 +12%，治療與護盾效果 +30%，每秒回魔 +4；擊殺小兵回復 8、擊殺英雄回復 12% 生命。", apply: function (h) { h.bonusHp += 420; h.bonusCdr += 0.12; h.healPower += 0.30; h.bonusMpRegen += 4; } },
  /* 移速大裝 tier 2（1150） */
  { id: "boots",   tier: 2, recipe: ["c_boots", "c_dagger"], cat: "移速", icon: "🥾", name: "疾行之靴", shortTag: "移速攻速", price: 1150, fit: "射手/鬥士", desc: "移動速度 +45，攻擊速度 +28%。", apply: function (h) { h.bonusSpeedFlat += 45; h.bonusAtkSpd += 0.28; } },
  { id: "mageboots", tier: 2, recipe: ["c_boots", "c_charm"], cat: "移速", icon: "👢", name: "秘法之靴", shortTag: "移速冷卻", price: 1150, fit: "法師", desc: "移動速度 +45，冷卻縮減 +12%，最大魔力 +160。", apply: function (h) { h.bonusSpeedFlat += 45; h.bonusCdr += 0.12; h.bonusMp += 160; } },
  { id: "steelboots", tier: 2, recipe: ["c_boots", "c_cloth"], cat: "移速", icon: "🦿", name: "鋼鐵之靴", shortTag: "移速防禦", price: 1150, fit: "坦克/鬥士", desc: "移動速度 +45，物理減傷 +10%，最大生命 +180。", apply: function (h) { h.bonusSpeedFlat += 45; h.bonusArmor += 0.10; h.bonusHp += 180; } }
];
var REC_ORDER = {
  ranged: ["sword", "boots", "crit", "ring", "axe", "thunder", "reaper", "crystal", "unyielding", "armor", "cloak"],
  melee:  ["crystal", "sword", "steelboots", "axe", "ring", "thunder", "armor", "cloak", "unyielding", "reaper"],
  mage:   ["wand", "mageboots", "tome", "voidstaff", "frost", "soulorb", "crystal", "cloak", "armor", "unyielding"],
  tank:   ["crystal", "steelboots", "healbadge", "armor", "cloak", "unyielding", "regen", "reaper", "thunder", "sword"],
  assassin: ["sword", "boots", "axe", "crit", "ring", "thunder", "reaper", "crystal", "unyielding", "armor", "cloak"],
  kong: ["crystal", "steelboots", "sword", "armor", "cloak", "axe", "unyielding", "ring", "thunder", "reaper"],
  peach: ["mageboots", "tome", "healbadge", "frost", "soulorb", "wand"],   // 任務二十六碧姬公主推薦裝
  samus: ["mageboots", "tome", "voidstaff", "frost", "soulorb", "wand"],   // 任務二十八薩姆斯推薦裝
  fox: ["boots", "crit", "axe", "ring", "thunder", "sword"],   // 任務三十二火狐推薦裝
  sheik: ["boots", "axe", "sword", "ring", "thunder", "reaper"]   // 任務三十三希克推薦裝
};
/* ---------- 角色與技能定義（10 隻：射手 / 鬥士 / 法師 / 坦克輔助 / 刺客 / 森喜鋼 / 碧姬公主 / 薩姆斯 / 火狐 / 希克） ---------- */
var ARCHETYPES = {
  ranged: {
    // 任務九重設計：純普攻核心（高攻速、普攻強化、走位拉打；技能全服務普攻）
    id: "ranged", role: "遠程射手", blueName: "蒼藍遊俠", redName: "緋紅遊俠", icon: "🏹",
    hp: 670, hpGrowth: 94, mp: 300, mpGrowth: 34, ad: 62, adGrowth: 8.6, ap: 0, apGrowth: 0,   // 任務三十五後期收斂：AD 成長 9.0->8.6
    // 任務二十四 1 等平衡：攻速 1.18->1.05、AD 68->62、AD 成長 8.5->9.0（後期持平）
    atkSpd: 1.05, speed: 206, range: 205, armor: 0.04, mr: 0.05, dashDist: 135, basicType: "phys",
    passive: { name: "疾風連射", icon: "🏹", desc: "普攻命中敵方單位或建築疊加 1 層專注（最高 5 層，持續 3.5 秒，命中刷新），每層攻速 +3.5%，滿層 +17.5%。" },
    skills: {
      q: { name: "疾射連弩", icon: "🎯", cd: 5.5, mana: 35, aim: "self", aimRadius: 80,
           desc: "開啟 3.5 秒連弩專注：攻速 +13%（隨技能等級提升，5 級 +33%），普攻附帶 9 + 0.18 攻擊力物理傷害（隨技能等級成長）。" },
      w: { name: "破甲箭矢", icon: "🏹", cd: 8,   mana: 40, aim: "line", aimLength: 340,
           desc: "射出破甲箭造成物理傷害，命中目標 3 秒內受你的普攻傷害 +15%。" },
      e: { name: "靈巧翻滾", icon: "💨", cd: 8.5, mana: 35, aim: "dash",
           desc: "朝瞄準方向翻滾（約 135 距離），2.5 秒內下次普攻附帶移速 +15%（1.2 秒）。" },
      r: { name: "狂熱齊射", icon: "🔥", cd: 42,  mana: 90, aim: "self", aimRadius: 90,
           desc: "開啟 5 秒超載射擊：攻速 +42%、普攻射程 +35、普攻傷害 1.15 倍。" }
    }
  },
  melee: {
    // 任務九重設計：技能連段銜接（E 附標記 → Q 定身 → 普攻/W → R 收尾）
    id: "melee", role: "近戰鬥士", blueName: "蒼藍劍士", redName: "緋紅劍士", icon: "🗡️",
    hp: 860, hpGrowth: 116, mp: 300, mpGrowth: 34, ad: 72, adGrowth: 8.8, ap: 0, apGrowth: 0,
    // 任務二十四：劍士 HP 840->860、物防 0.14->0.16
    atkSpd: 0.96, speed: 211, range: 86, armor: 0.16, mr: 0.10, dashDist: 155, basicType: "phys",
    passive: { name: "連斬劍意", icon: "⚔️", desc: "施放任意技能後 4 秒內，下次普攻命中回復 20 + 0.20 攻擊力生命（受重傷影響），並使 Q 冷卻減少 0.8 秒。" },
    skills: {
      q: { name: "斷空斬",   icon: "🌙", cd: 4.2, mana: 28, aim: "fan", aimRadius: 150,
           desc: "扇形斬擊前方敵人；命中帶破甲/緩速標記的目標，額外定身 0.5 秒。" },
      w: { name: "震地裂斬", icon: "💥", cd: 8.5, mana: 38, aim: "self", aimRadius: 145,
           desc: "震擊周圍敵人並緩速 40%（1.5 秒）、附帶標記，自身獲得護盾（1.8 秒）。" },
      e: { name: "影襲突進", icon: "⚡", cd: 7,   mana: 30, aim: "dash",
           desc: "突進（約 155 距離），路徑敵人緩速 25% 並附帶標記；下一次 Q 或普攻傷害 +20%。" },
      r: { name: "千刃連擊", icon: "🌀", cd: 38,  mana: 85, aim: "self", aimRadius: 190,
           desc: "對周圍敵人連續斬擊；目標處於緩速或控制中時，傷害 +20%。" }
    }
  },
  mage: {
    id: "mage", role: "遠程法師", blueName: "蒼藍秘法師", redName: "緋紅秘法師", icon: "🔮",
    hp: 615, hpGrowth: 88, mp: 430, mpGrowth: 48, ad: 36, adGrowth: 3, ap: 62, apGrowth: 9,
    atkSpd: 0.85, speed: 204, range: 215, armor: 0.06, mr: 0.05, dashDist: 150, basicType: "magic",
    passive: { name: "秘法共鳴", icon: "🔮", desc: "技能命中敵方英雄時（冷卻 3 秒）回復 5% 最大魔力，並獲得移速 +12%（持續 1.5 秒）。" },
    skills: {
      q: { name: "奧術飛彈", icon: "🔮", cd: 4.6, mana: 46, aim: "line", aimLength: 415,
           desc: "射出貫穿的奧術飛彈，法術傷害路徑上所有敵人（吃法術強度）。" },
      w: { name: "霜凍新星", icon: "❄️", cd: 9.8, mana: 56, aim: "area", aimRadius: 150, castRange: 350,
           desc: "在瞄準處引爆霜凍：法術傷害並緩速 45%；中心範圍敵人被定身 0.9 秒。" },
      e: { name: "秘法閃現", icon: "✨", cd: 9.2, mana: 50, aim: "dash",
           desc: "朝瞄準方向短距離閃現（約 150 距離）並獲得護盾，精準拉開或追擊。" },
      r: { name: "星隕天罰", icon: "🌟", cd: 42,  mana: 100, aim: "area", aimRadius: 180, castRange: 420,
           desc: "在瞄準落點降下星隕，短暫延遲後大範圍法術爆發（吃法術強度）。" }
    }
  },
  tank: {
    // 任務九：前排承傷/開戰控制（Q 改緩速、W/R 維持既有護盾回復結構）
    id: "tank", role: "坦克輔助", blueName: "蒼藍守護者", redName: "緋紅守護者", icon: "🛡️",
    hp: 1040, hpGrowth: 142, mp: 330, mpGrowth: 34, ad: 55, adGrowth: 6.2, ap: 30, apGrowth: 4,
    atkSpd: 0.88, speed: 207, range: 80, armor: 0.22, mr: 0.18, dashDist: 140, basicType: "phys",
    passive: { name: "堅毅護壁", icon: "🛡️", desc: "受到敵方英雄傷害時（冷卻 14 秒）立即獲得最大生命 7% 的護盾，持續 3 秒。" },
    skills: {
      q: { name: "盾擊",     icon: "🛡️", cd: 4.5,   mana: 35, aim: "fan", aimRadius: 140,
           desc: "盾擊前方敵人：造成傷害並緩速 35%（1.2 秒）。" },
      w: { name: "守護之光", icon: "💚", cd: 11,  mana: 55, aim: "self", aimRadius: 130,
           desc: "獲得護盾並回復生命（吃治療/護盾強化裝備）。" },
      e: { name: "衝撞開戰", icon: "🐂", cd: 9,   mana: 40, aim: "dash",
           desc: "朝瞄準方向短衝撞（約 140 距離），撞到敵方英雄造成傷害並暈眩 0.8 秒。" },
      r: { name: "聖光領域", icon: "🌞", cd: 44,  mana: 90, aim: "self", aimRadius: 200,
           desc: "聖光爆發：範圍傷害並緩速敵人，同時獲得大護盾並回復生命。" }
    }
  },
  assassin: {
    id: "assassin", role: "機動刺客", blueName: "蒼藍影刃", redName: "緋紅影刃", icon: "🥷",
    hp: 700, hpGrowth: 96, mp: 290, mpGrowth: 32, ad: 70, adGrowth: 9.5, ap: 0, apGrowth: 0,
    atkSpd: 1.02, speed: 219, range: 84, armor: 0.08, mr: 0.06, dashDist: 210, basicType: "phys",   // 任務三十五影刃切入：W 195->210
    passive: { name: "暗影獵殺", icon: "🥷", desc: "對生命低於 40% 的敵方英雄造成的所有傷害 +12%；擊殺敵方英雄獲得移速 +25%（持續 2 秒）。" },
    skills: {
      q: { name: "影襲飛刃", icon: "🔪", cd: 4.5, mana: 32, aim: "line", aimLength: 355,
           desc: "朝瞄準方向擲出高速飛刃，物理傷害並緩速 25%（1.2 秒）。" },
      w: { name: "幽影步",   icon: "💨", cd: 7.5, mana: 35, aim: "dash",
           desc: "朝瞄準方向突進（約 210 距離），下一次普攻 1.35 倍，並短暫加速（移速 +32%，1.5 秒）。" },
      e: { name: "旋刃割喉", icon: "⚔️", cd: 7.0, mana: 35, aim: "fan", aimRadius: 132,
           desc: "扇形爆發斬擊，對低於 35% 血量目標額外造成 30% 傷害。" },
      r: { name: "滅影終曲", icon: "🌑", cd: 36,  mana: 85, aim: "area", aimRadius: 120, castRange: 215,
           desc: "瞬移至瞄準區域重斬，若擊殺敵方英雄立即重置幽影步冷卻。" }
    }
  },
  kong: {
    // 任務十：戰士/坦克——Q 長按蓄力霸體強化普攻、W 翻滾、E 槌擊暈眩、R 發射器空降支援
    // 任務十一手感調整：普攻 84->68、W 位移 135->108、E 半徑 150->112 暈眩 0.85s、R 全場 2600
    // 任務十二：Q 蓄力可慢移（移速 30%）滿蓄 3.20x（使用者調整）、E 改自身中心半徑 108 暈眩 0.95s
    // 任務十三：Q 滿蓄爆發 3.70x（任務三十五）＋滿蓄附傷/暈眩/擊退（打建築夾 2.0x）、E 矩形錘擊
    // 任務二十四：E 矩形 205x116 -> 136x112（長縮短 1/3、寬幾乎不變），傷害/暈眩/前搖不變
    id: "kong", role: "戰士/坦克", blueName: "蒼藍森喜鋼", redName: "緋紅森喜鋼", icon: "🦍",
    hp: 940, hpGrowth: 128, mp: 300, mpGrowth: 34, ad: 68, adGrowth: 8.5, ap: 0, apGrowth: 0,
    atkSpd: 0.90, speed: 206, range: 68, armor: 0.18, mr: 0.12, dashDist: 108, basicType: "phys",
    passive: { name: "鋼鐵蠻力", icon: "🦍", desc: "已損失生命每 10% 獲得物理減傷 2.5%，最高 20%（與 Q 蓄力減傷乘算疊加）。" },
    skills: {
      q: { name: "重拳蓄力", icon: "✊", cd: 6.0, mana: 35, aim: "self", aimRadius: 140,
           desc: "長按蓄力（可緩慢移動、霸體且減傷），蓄力越久下次普攻傷害越高；蓄滿命中附帶重擊暈眩與擊退，未打出前不消失" },
      w: { name: "翻滾衝撞", icon: "🤸", cd: 7.5, mana: 32, aim: "dash",
           desc: "向前翻滾短位移（約 108 距離），路徑/終點附近敵人受少量物理傷害。" },
      e: { name: "轟天槌擊", icon: "🔨", cd: 9.0, mana: 45, aim: "rect", aimLength: 136, aimWidth: 112,
           desc: "短暫蓄力0.35秒後朝指定方向重錘地面，對前方矩形範圍內敵人造成傷害並暈眩0.95秒" },
      r: { name: "發射器空降", icon: "🚀", cd: 55, mana: 95, aim: "area", aimRadius: 170, castRange: 2600,
           desc: "跳進發射器吟唱 0.75 秒後飛向指定位置（最遠 2600，幾乎全場）落地，範圍傷害並緩速 35%。" }
    }
  },
  peach: {
    // 任務二十六第七英雄：輔助/軟輔（粉紅 #f472b6／金邊 #fde047）；
    // 任務二十七被動改純輔助皇室庇護、Q 穿透小兵減半、W 沿施放方向擊退 100、
    // R 桃子強化；E 群盾＋中毒反傷。普攻為法術彈（吃法強）
    id: "peach", role: "輔助", blueName: "蒼藍碧姬公主", redName: "緋紅碧姬公主", icon: "👑",
    hp: 660, hpGrowth: 80, mp: 340, mpGrowth: 32, ad: 42, adGrowth: 3.2, ap: 58, apGrowth: 8.5,
    atkSpd: 0.88, speed: 204, range: 195, armor: 0.08, mr: 0.08, dashDist: 165, basicType: "magic",
    passive: { name: "皇室庇護", icon: "👑", desc: "以技能對敵方施加緩速/擊退/暈眩/睡眠，或治療/護盾友方時觸發（冷卻 4.5 秒，同一次技能最多觸發 1 次）：自身與周圍 260 內 1 名血量比例最低的友方（優先英雄，其次小兵）獲得 38 + 0.22 法術強度護盾（2.5 秒，與其他護盾取較大值不疊加），並回復 12 魔力。" },
    skills: {
      q: { name: "白蘿蔔", icon: "🤍", cd: 5.0, mana: 35, aim: "line", aimLength: 420,
           desc: "投出白蘿蔔（最遠 420），穿透小兵不消失（對小兵效果減半：敵方小兵受 50% 魔法傷害並緩速 15% 1.8 秒，友方小兵回復 50% 生命並移速 +11% 2 秒）；命中第一個敵方英雄消失並全額生效（魔法傷害＋緩速 30% 1.8 秒），友方英雄則全額治療並移速 +22%（2 秒，排除自身）。" },
      w: { name: "碧姬撞撞", icon: "💗", cd: 8.5, mana: 50, aim: "line", aimLength: 165, aimRadius: 90,
           desc: "朝指定方向衝刺 165，撞到敵方英雄或抵達終點時引爆半徑 90 衝擊：魔法傷害、沿施放方向擊退 100 並暈眩 0.65 秒。" },
      e: { name: "奇諾比奧防禦", icon: "🍄", cd: 11.0, mana: 60, aim: "self", aimRadius: 190,
           desc: "自身與半徑 190 內友方英雄/小兵獲得護盾（3 秒）；護盾期間被敵方英雄/小兵/野怪攻擊時，攻擊者中毒 2 秒持續受魔法傷害（刷新不疊層）。" },
      r: { name: "碧姬綻放", icon: "🍑", cd: 55.0, mana: 100, aim: "self", aimRadius: 260,
           desc: "原地吟唱 1 秒（鎖移動，暈眩/擊退/睡眠/瞬移可中斷，普通傷害不中斷）：半徑 260 內敵人睡眠 2 秒（受傷驚醒），並在周圍生成 3 顆大桃子（8 秒），友方走近拾取回復 160 + 0.72 法術強度生命（隨大招等級提升）。" }
    }
  },
  samus: {
    // 任務二十八第八英雄：法師/遠程砲台拉打（橘金 #f97316／能量青 #38bdf8）；
    // Q 按住蓄能（獨立於森喜鋼蓄力）、W 翻滾留彈、E 追蹤導彈、R 可轉向雷射。
    // 任務二十九：Q 蓄滿待機放開才射、E 側弧二段加速強追蹤、R 440x80、全技能傷害上調。
    // 普攻為法術彈（吃法強，basicDamageOf 同 mage/peach 公式）
    id: "samus", role: "法師", blueName: "蒼藍薩姆斯", redName: "緋紅薩姆斯", icon: "🔫",
    hp: 640, hpGrowth: 78, mp: 320, mpGrowth: 30, ad: 52, adGrowth: 3.8, ap: 60, apGrowth: 9.0,
    atkSpd: 0.92, speed: 206, range: 205, armor: 0.06, mr: 0.06, dashDist: 175, basicType: "magic",
    passive: { name: "能量過載", icon: "🔫", desc: "技能命中敵方英雄時觸發（冷卻 3.5 秒）：獲得強化普攻（4 秒），下次普攻命中敵方單位附加 20 + 0.25 法術強度魔法傷害，且目標非建築時縮短 Q 冷卻 0.8 秒（打建築附加傷害照常、不減冷卻）。" },
    skills: {
      q: { name: "蓄能射擊", icon: "🔵", cd: 6.0, mana: 35, aim: "line", aimLength: 440,   // 任務三十 Q 距離 520->440
           desc: "按住開始蓄能（按下扣魔、放開才進冷卻），蓄力 1.4 秒滿蓄後停在滿蓄待機、直到放開才發射（不自動射出）；蓄力中可移動（移速 80%，蓄滿待機 75%，無霸體/減傷），拖曳調整方向，輕點朝 440 內最近敵方英雄（無目標朝面向）。放開射出能量球（最遠 440），半徑與傷害隨蓄力比例放大（輕點半徑 10、滿蓄 28；滿蓄傷害 240 + 1.35 法術強度，隨技能等級提升），穿透敵方小兵造成 60% 傷害，命中第一個敵方英雄消失；滿蓄命中鏡頭輕震。暈眩/睡眠/死亡會中斷蓄能並進入冷卻。" },
      w: { name: "變形球炸彈", icon: "💣", cd: 9.0, mana: 45, aim: "line", aimLength: 175, aimRadius: 95,
           desc: "朝指定方向翻滾 175，並在起點留下定時炸彈（圖示位於半徑 95 警戒圈正中央）：0.50 秒後爆炸造成 115 + 0.68 法術強度魔法傷害（隨技能等級提升）並緩速 25%（1.2 秒）。" },
      e: { name: "追蹤導彈", icon: "🚀", cd: 8.0, mana: 50, aim: "line", aimLength: 400,   // 任務三十 E 瞄準/鎖定 460->400、最長飛行 520->460
           desc: "朝指定方向發射追蹤導彈（最遠 460、存活 1.8 秒）：以 ±26° 側弧出膛（左右交替），初速 300 於 0.55 秒內加速至 720，0.08 秒後以 10.5 rad/s 強追蹤 400 內最近敵方英雄（無則小兵/野怪），彎曲尾煙與紅準星鎖定線標示目標；命中半徑 65 爆炸造成 125 + 0.75 法術強度魔法傷害（隨技能等級提升）。" },
      r: { name: "零式雷射光線", icon: "⚡", cd: 52.0, mana: 100, aim: "line", aimLength: 440,
           desc: "原地發射長 440、寬 80 的零式雷射 2.6 秒（鎖移動，每 0.2 秒共 13 跳、每跳 42 + 0.21 法術強度魔法傷害，隨技能等級提升，穿透小兵與英雄）；發射期間按住 R 拖曳可轉向（轉速上限 2.5 rad/s），暈眩/擊退/睡眠/死亡可中斷，普通傷害不中斷。" }
    }
  },
  fox: {
    // 任務三十二第九英雄：射手（烈焰橘 #fb923c／星際青 #38bdf8）；
    // Q 三連普攻、W 幻影突進、E 反射罩、R 五段三輪推進轟炸（任務三十五，移除戰機），普攻為物理雷射
    id: "fox", role: "射手", blueName: "蒼藍火狐", redName: "緋紅火狐", icon: "🦊",
    hp: 650, hpGrowth: 78, mp: 260, mpGrowth: 24, ad: 60, adGrowth: 8.8, ap: 0, apGrowth: 0,
    atkSpd: 1.08, speed: 213, range: 195, armor: 0.06, mr: 0.06, dashDist: 185, basicType: "phys",
    passive: { name: "光速連攜", icon: "🦊", desc: "施放任一主動技能（Q/W/E/R）後開啟 3 秒連攜視窗；視窗內下次普攻命中敵方單位時（內建冷卻 2 秒），消耗視窗並使 Q/W/E 當前冷卻各減少 0.5 秒，同時移速 +12%（持續 1.5 秒）。死亡時重置。" },
    skills: {
      q: { name: "雷射三連", icon: "⚡", cd: 4.5, mana: 25, aim: "self", aimRadius: 195,
           desc: "使下次普攻變為在 0.22 秒內連續射出 3 發雷射，每發造成 11 + 0.46 攻擊力物理傷害（隨技能等級提升；3 發全中合計約 33 + 1.38 攻擊力），可暴擊並觸發普攻附傷與物理吸血；對防禦塔/主堡傷害為 0.65 倍。" },
      w: { name: "火狐幻影", icon: "💨", cd: 8.0, mana: 35, aim: "line", aimLength: 185,
           desc: "朝指定方向極速幻影突進 185（約 0.09 秒，留下青藍殘影），受世界邊界與建築碰撞阻擋；路徑上碰觸到的非建築、非飛行敵方單位受到 55 + 0.55 攻擊力物理傷害（隨技能等級提升，每位敵人單次突進只結算一次）。" },
      e: { name: "反射罩", icon: "🛡️", cd: 10.5, mana: 40, aim: "self", aimRadius: 90,
           desc: "展開旋轉六角反射罩 2.5 秒，立即獲得 65 + 0.65 攻擊力護盾（隨技能等級提升）；持續期間移速 +25%、攻速 +26%。" },
      r: { name: "阿爾溫號五段三輪轟炸", icon: "💥", cd: 50.0, mana: 100, aim: "line", aimLength: 460, aimWidth: 120,
           desc: "朝指定方向長 460、寬 120 的矩形切成五段（0–100/92–192/184–284/276–376/368–460，重疊 8），3 秒內由近到遠推進轟炸三輪共 15 段（無戰機本體）：每輪段時 0/0.16/0.32/0.48/0.64 秒、輪間隔 1 秒（共 0–2.64 秒），每段對該段內敵方單位造成 14 + 0.114 攻擊力物理傷害（隨技能等級提升；15 段全吃約 210 + 1.71 攻擊力）並刷新緩速 30%（1.2 秒）；下一段轟炸前高亮預警並顯示落彈軌跡，期間可自由移動與普攻。" }
    }
  },
  sheik: {
    // 任務三十三第十英雄：刺客/打野（暗影紫 #a855f7／翠青 #2dd4bf）；
    // Q 飛針疊印、W 瞬身踢引爆、E 煙霧隱匿、R 影舞瞬殺，普攻近戰影刃（range 115）
    id: "sheik", role: "刺客", blueName: "蒼藍希克", redName: "緋紅希克", icon: "🥷",
    hp: 675, hpGrowth: 82, mp: 280, mpGrowth: 26, ad: 64, adGrowth: 9.2, ap: 20, apGrowth: 3.0,
    atkSpd: 1.12, speed: 218, range: 115, armor: 0.08, mr: 0.07, dashDist: 255, basicType: "phys",   // 任務三十五希克切入：W 235->255
    passive: { name: "影針印記", icon: "🥷", desc: "Q 飛針命中敵方英雄疊加 1 層影針印記（上限 4 層、持續 4.5 秒、命中刷新；單次 Q 對同一英雄最多疊 2 層；穿透小兵/野怪不疊印記）。普攻、W 或 R 命中帶印記的敵方單位時引爆全部層數：每層造成 22 + 0.24 攻擊力額外魔法傷害（隨 Q 等級提升）；滿 4 層引爆額外多 1 倍層數加成（即 5 倍單層魔法傷害，不附百分比真實傷害；W 只引爆基礎層數、不吃滿層加成，R 最後一斬引爆倍率 1.35 倍）。引爆後移速 +25%（持續 1.5 秒）。死亡時印記重置。" },
    skills: {
      q: { name: "飛針連射", icon: "🪡", cd: 2.6, mana: 25, aim: "line", aimLength: 340,
           desc: "朝指定方向間隔 0.06 秒連射 3 枚飛針（微扇角、最遠 340），施放期間可自由移動並接後續技能/普攻；每針造成 24 + 0.28 攻擊力物理傷害（隨技能等級提升；3 針全中約 72 + 0.84 攻擊力）。飛針穿透敵我小兵與野怪不消失：敵方小兵/野怪受 50% 傷害且不疊印記，友方小兵不受傷；命中第一個敵方英雄造成 100% 傷害、疊加 1 層影針印記並消失（單次 Q 對同一英雄最多疊 2 層）。冷卻 2.6 秒，可在印記 4.5 秒內銜接下一輪疊層。" },
      w: { name: "瞬身踢", icon: "🦶", cd: 7.5, mana: 40, aim: "line", aimLength: 255,
           desc: "朝指定方向高速瞬身突進 255（約 0.11 秒，受世界邊界與建築碰撞阻擋）；路徑與終點碰觸到的敵方單位受到 52 + 0.55 攻擊力物理傷害（隨技能等級提升，每位敵人單次突進只結算一次），並引爆其身上影針印記的基礎層數（不吃滿 4 層額外加成）。" },
      e: { name: "煙霧隱匿", icon: "🌫️", cd: 11.0, mana: 45, aim: "self", aimRadius: 160,
           desc: "在當前位置生成半徑 160 的暗影煙霧區，持續 3.2 秒；希克在煙內且未現形時隱匿，敵方英雄與防禦塔/主堡無法以普攻或指向技鎖定，但範圍技、直線投射物與流彈仍可命中；主動普攻或施放技能會現形 0.75 秒，之後仍在煙內則重新隱匿。煙內移速 +14%、受到的傷害減免 12%（真實傷害與泉水雷射除外）。" },
      r: { name: "影舞瞬殺", icon: "⚔️", cd: 48.0, mana: 95, aim: "line", aimLength: 290,
           desc: "朝指定方向高速突刺最遠 290（優先衝向範圍內敵方英雄，其次其他敵方單位；受建築碰撞阻擋），在 0.32 秒內發動 3 次疾風斬擊，每斬造成 90 + 0.86 攻擊力物理傷害（隨技能等級提升；3 斬合計約 270 + 2.58 攻擊力），最後一斬以 1.35 倍引爆目標身上的影針印記。" }
    }
  }
};
function skillDef(h, key) { return ARCHETYPES[h.archetype].skills[key]; }
var AI_SKILL_ORDER = {
  ranged: ["r", "q", "w", "e"], melee: ["r", "q", "e", "w"],
  mage: ["r", "q", "w", "e"], tank: ["r", "q", "w", "e"],
  assassin: ["r", "q", "e", "w"], kong: ["r", "q", "e", "w"],
  peach: ["r", "q", "w", "e"],   // 任務二十六碧姬 AI 點技順序
  samus: ["r", "q", "e", "w"],   // 任務二十八薩姆斯 AI 點技順序
  fox: ["r", "q", "e", "w"],   // 任務三十二火狐 AI 點技順序
  sheik: ["r", "q", "w", "e"]   // 任務三十三希克 AI 點技順序
};
function isMeleeLike(h) { return h.archetype === "melee" || h.archetype === "tank" || h.archetype === "assassin" || h.archetype === "kong" || h.archetype === "sheik"; }   // 任務三十三希克近戰影刃（range 115）
function isRangedLike(h) { return h.archetype === "ranged" || h.archetype === "mage" || h.archetype === "peach" || h.archetype === "samus" || h.archetype === "fox"; }

/* Gemini 任務三再改版：技能小字標籤查詢表（獨立於 ARCHETYPES，
   只在 updateSkillButtons 初始化/切換英雄時寫入一次，不進 updateHUD） */
var SKILL_TAGS = {
  ranged: { q: "強化", w: "破甲", e: "位移", r: "爆發" },   // 任務九普攻核心
  melee:  { q: "傷害", w: "護盾", e: "位移", r: "爆發" },
  mage:   { q: "傷害", w: "控制", e: "位移", r: "爆發" },
  tank:   { q: "控制", w: "治療", e: "位移", r: "控制" },   // 任務九：Q 改緩速
  assassin: { q: "傷害", w: "位移", e: "爆發", r: "斬殺" },
  kong: { q: "蓄力", w: "位移", e: "暈眩", r: "支援" },
  peach: { q: "治療", w: "控制", e: "護盾", r: "控制" },   // 任務二十六碧姬公主
  samus: { q: "蓄能", w: "位移", e: "追蹤", r: "雷射" },   // 任務二十八薩姆斯
  fox: { q: "三連", w: "幻影", e: "護盾", r: "轟炸" },   // 任務三十二火狐；任務三十五 R 五段三輪轟炸
  sheik: { q: "疊印", w: "引爆", e: "煙霧", r: "斬殺" }   // 任務三十三希克
};
