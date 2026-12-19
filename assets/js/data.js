"use strict";
/* assets/js/data.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：靜態資料 ARCHETYPES/ITEMS/ITEM_CATS/REC_ORDER/SKILL_TAGS/AI_SKILL_ORDER/isMeleeLike（純宣告） */
/* ---------- 裝備（13 散件＋35 大裝合成，欄位上限 6） ----------
   效果類型參考常見 MOBA 裝備：物攻/攻速/暴擊/吸血/物穿、法強/法穿/冷卻/回魔、
   生命/物防/魔防/移速、治療護盾強化，及普攻附傷、技能緩速、低血護盾、重傷、擊殺回復、法術吸血 */
var MAX_ITEMS = 6;
var ITEM_CATS = ["全部", "散件", "物理", "法術", "防禦", "移速"];
/* 任務三十七：僅保留物理 14／魔攻 9／防禦 7／鞋 5 共 35 件大裝與
   合成所需 13 件散件（未被新裝引用的散件一併移除）。
   recipe 兩散件、總價高於散件和＝合成費；持有散件依 getItemPurchaseInfo 折抵。
   apply 只寫 bonus 欄位（不直接加 hp/mp），購買/合成後由 recalcHeroItems
   歸零重套並以比例維持 HP/MP。移速為固定值 bonusSpeedFlat，
   防禦/攻速/暴擊/穿透/吸血/CDR 為小數。 */
var ITEMS = [
  /* 散件 tier 1 */
  { id: "c_sword",  tier: 1, cat: "散件", icon: "⚔️", name: "長劍",     shortTag: "攻擊強化", price: 350, fit: "物理", desc: "攻擊力 +20。", apply: function (h) { h.bonusAd += 20; } },
  { id: "c_dagger", tier: 1, cat: "散件", icon: "🗡️", name: "疾風匕首", shortTag: "攻速加成", price: 350, fit: "物理", desc: "攻擊速度 +18%。", apply: function (h) { h.bonusAtkSpd += 0.18; } },
  { id: "c_cloak",  tier: 1, cat: "散件", icon: "🎯", name: "暴擊斗篷", shortTag: "暴擊機率", price: 450, fit: "物理", desc: "暴擊率 +14%（暴擊造成 155% 傷害）。", apply: function (h) { h.bonusCrit += 0.14; } },
  { id: "c_tome",   tier: 1, cat: "散件", icon: "📖", name: "增幅典籍", shortTag: "法術強度", price: 400, fit: "法師", desc: "法術強度 +22。", apply: function (h) { h.bonusAp += 22; } },
  { id: "c_charm",  tier: 1, cat: "散件", icon: "💧", name: "魔力護符", shortTag: "魔力冷卻", price: 350, fit: "法師/輔助", desc: "最大魔力 +140，冷卻縮減 +6%。", apply: function (h) { h.bonusMp += 140; h.bonusCdr += 0.06; } },
  { id: "c_ruby",   tier: 1, cat: "散件", icon: "❤️", name: "紅寶石",   shortTag: "生命上限", price: 400, fit: "通用", desc: "最大生命 +220。", apply: function (h) { h.bonusHp += 220; } },
  { id: "c_cloth",  tier: 1, cat: "散件", icon: "🛡️", name: "布甲",     shortTag: "物理防禦", price: 350, fit: "防禦", desc: "物理減傷 +6%。", apply: function (h) { h.bonusArmor += 0.06; } },
  { id: "c_mantle", tier: 1, cat: "散件", icon: "🔮", name: "抗魔斗篷", shortTag: "魔法防禦", price: 350, fit: "防禦", desc: "魔法減傷 +6%。", apply: function (h) { h.bonusMr += 0.06; } },
  { id: "c_boots",  tier: 1, cat: "散件", icon: "👟", name: "疾行草鞋", shortTag: "基礎移速", price: 300, fit: "通用", bootsSpeed: 22, desc: "移動速度 +22（同名鞋子移速不疊加）。", apply: function () {} },
  /* 吸血／魔吸／固定穿透散件（固定穿透以防禦點計，見 combat effectiveReduction） */
  { id: "c_vamp",   tier: 1, cat: "散件", icon: "🩸", name: "吸血小刃", shortTag: "普攻吸血", price: 420, fit: "物理", desc: "普攻吸血 +6%。", apply: function (h) { h.lifesteal += 0.06; } },
  { id: "c_spellvamp", tier: 1, cat: "散件", icon: "💜", name: "魔吸寶石", shortTag: "法術吸血", price: 420, fit: "法師", desc: "法術吸血 +6%（技能傷害的一部分轉為回復）。", apply: function (h) { h.spellVamp += 0.06; } },
  { id: "c_pen",    tier: 1, cat: "散件", icon: "🔪", name: "穿透匕首", shortTag: "固定物穿", price: 420, fit: "物理", desc: "固定物理穿透 +10（先算百分比物穿、再扣固定穿透）。", apply: function (h) { h.flatArmorPen += 10; } },
  { id: "c_mpen",   tier: 1, cat: "散件", icon: "💠", name: "法穿碎片", shortTag: "固定魔穿", price: 420, fit: "法師", desc: "固定魔法穿透 +10（先算百分比魔穿、再扣固定穿透）。", apply: function (h) { h.flatMagicPen += 10; } },
  /* ===== 物理 14 =====
     任務五十二：大裝可重複購買（基礎屬性疊加），唯一被動（applyUnique／bootsSpeed／hasItem）
     同名／同類不疊加；重傷（拘魂刀/拘魂錄）共用 healCutUntil 刷新不疊、緩速取較強者、百分比穿透與韌性有總上限。 */
  { id: "steel_spear", tier: 2, recipe: ["c_sword", "c_ruby"], cat: "物理", icon: "🔱", name: "鋼鐵長槍", shortTag: "破甲疊層", price: 2150, fit: "鬥士/刺客", desc: "攻擊力 +45，冷卻縮減 +10%，最大生命 +250。被動：固定物理穿透 +20；物理傷害命中敵方英雄使其物防降低 3.5%（持續 3 秒，最多 5 層、共 -17.5%，命中刷新）。", apply: function (h) { h.bonusAd += 45; h.bonusCdr += 0.10; h.bonusHp += 250; }, applyUnique: function (h) { h.flatArmorPen += 20; } },
  { id: "dragon_sword", tier: 2, recipe: ["c_sword", "c_dagger"], cat: "物理", icon: "🐉", name: "龍骨劍", shortTag: "當前生命", price: 2050, fit: "射手/鬥士", desc: "攻擊力 +30，攻擊速度 +20%，普攻吸血 +8%。被動：普攻命中附帶目標當前生命 2.5% 物理傷害（內建冷卻 0.3 秒；對小兵/野怪單次上限 80）。", apply: function (h) { h.bonusAd += 30; h.bonusAtkSpd += 0.20; h.lifesteal += 0.08; } },
  { id: "holy_sword", tier: 2, recipe: ["c_sword", "c_cloak"], cat: "物理", icon: "✨", name: "聖劍", shortTag: "暴擊爆發", price: 2350, fit: "射手", desc: "攻擊力 +52，暴擊率 +20%，暴擊傷害 +10%（暴擊造成 165% 傷害）。被動：暴擊時移速 +12%（持續 1.2 秒）。", apply: function (h) { h.bonusAd += 52; h.bonusCrit += 0.20; }, applyUnique: function (h) { h.bonusCritDmg += 0.10; } },
  { id: "muramasa", tier: 2, recipe: ["c_sword", "c_pen"], cat: "物理", icon: "🗡️", name: "天叢雲", shortTag: "百分比物穿", price: 2200, fit: "刺客/鬥士", desc: "攻擊力 +44，冷卻縮減 +10%，最大生命 +200。被動：百分比物理穿透 +22%（先算百分比、再扣固定穿透）。", apply: function (h) { h.bonusAd += 44; h.bonusCdr += 0.10; h.bonusHp += 200; }, applyUnique: function (h) { h.armorPen += 0.22; } },
  { id: "satan", tier: 2, recipe: ["c_vamp", "c_ruby"], cat: "物理", icon: "😈", name: "撒旦", shortTag: "吸血續航", price: 2250, fit: "鬥士/射手", desc: "攻擊力 +55，普攻吸血 +13%，最大生命 +320。", apply: function (h) { h.bonusAd += 55; h.lifesteal += 0.13; h.bonusHp += 320; } },
  { id: "omni_weapon", tier: 2, recipe: ["c_dagger", "c_charm"], cat: "物理", icon: "🌐", name: "全能武器", shortTag: "技能普攻", price: 2150, fit: "刺客/鬥士", desc: "攻擊力 +40，攻擊速度 +15%，冷卻縮減 +10%，最大生命 +250。被動：施放技能後下次普攻命中額外造成 0.36 攻擊力物理傷害（內建冷卻 1.5 秒）。", apply: function (h) { h.bonusAd += 40; h.bonusAtkSpd += 0.15; h.bonusCdr += 0.10; h.bonusHp += 250; } },
  { id: "hurricane", tier: 2, recipe: ["c_dagger", "c_cloak"], cat: "物理", icon: "🌪️", name: "颶風雙刀", shortTag: "暴擊韌性", price: 2050, fit: "射手", desc: "攻擊速度 +20%，暴擊率 +15%，移動速度 +6%。被動：暴擊時獲得 25% 韌性（持續 2 秒；韌性總上限 40%）。", apply: function (h) { h.bonusAtkSpd += 0.20; h.bonusCrit += 0.15; h.bonusSpeed += 0.06; } },
  { id: "king_sword", tier: 2, recipe: ["c_sword", "c_sword"], cat: "物理", icon: "👑", name: "王者之劍", shortTag: "斬殺增傷", price: 2400, fit: "刺客/射手", desc: "攻擊力 +58，冷卻縮減 +10%。被動：對生命低於 50% 的敵人造成額外 12% 傷害（對建築不生效）。", apply: function (h) { h.bonusAd += 58; h.bonusCdr += 0.10; } },
  { id: "fury_hammer", tier: 2, recipe: ["c_dagger", "c_cloak"], cat: "物理", icon: "🔨", name: "炎怒之錘", shortTag: "普攻疊速", price: 1950, fit: "射手/鬥士", desc: "攻擊速度 +25%，暴擊率 +15%，移動速度 +5%。被動：每次普攻命中攻速 +5%（最多 5 層、共 +25%，每層持續 2 秒、命中刷新）。", apply: function (h) { h.bonusAtkSpd += 0.25; h.bonusCrit += 0.15; h.bonusSpeed += 0.05; } },
  { id: "break_spear", tier: 2, recipe: ["c_sword", "c_pen"], cat: "物理", icon: "🏹", name: "破陣戰矛", shortTag: "固定物穿", price: 2250, fit: "刺客", desc: "攻擊力 +50。被動：固定物理穿透 +26（先算百分比物穿、再扣固定穿透）。", apply: function (h) { h.bonusAd += 50; }, applyUnique: function (h) { h.flatArmorPen += 26; } },
  { id: "morning_bow", tier: 2, recipe: ["c_dagger", "c_cloak"], cat: "物理", icon: "🌅", name: "晨星之弓", shortTag: "遠程附傷", price: 2300, fit: "遠程射手", desc: "攻擊力 +42，攻擊速度 +15%，暴擊率 +15%。被動：僅遠程英雄（基礎射程 ≥150）生效——普攻附帶 12 物理傷害、百分比物理穿透 +15%。", apply: function (h) { h.bonusAd += 42; h.bonusAtkSpd += 0.15; h.bonusCrit += 0.15; }, applyUnique: function (h) { if (ARCHETYPES[h.archetype] && ARCHETYPES[h.archetype].range >= 150) h.armorPen += 0.15; } },
  { id: "demon_slash", tier: 2, recipe: ["c_sword", "c_mantle"], cat: "物理", icon: "🛡️", name: "御魔斬", shortTag: "低血魔盾", price: 2150, fit: "鬥士/射手", desc: "攻擊力 +50，攻擊速度 +15%，魔法減傷 +14%。被動：生命低於 40% 時獲得 160 + 0.70 攻擊力魔法吸收護盾（持續 3 秒，冷卻 75 秒）。", apply: function (h) { h.bonusAd += 50; h.bonusAtkSpd += 0.15; h.bonusMr += 0.14; } },
  { id: "soul_blade", tier: 2, recipe: ["c_sword", "c_ruby"], cat: "物理", icon: "🩸", name: "拘魂刀", shortTag: "重傷克制", price: 2100, fit: "打回復型對手", desc: "攻擊力 +50，冷卻縮減 +10%，最大生命 +250。被動【重傷】：普攻或技能命中敵方英雄使其治療與回血效果降低 40%（持續 3 秒，與其他重傷刷新不疊加）。", apply: function (h) { h.bonusAd += 50; h.bonusCdr += 0.10; h.bonusHp += 250; } },
  { id: "death_scythe", tier: 2, recipe: ["c_sword", "c_ruby"], cat: "物理", icon: "💀", name: "死神鐮刀", shortTag: "致命保命", price: 2400, fit: "刺客/射手", desc: "攻擊力 +44，攻擊速度 +15%，最大生命 +280。被動：受到致命傷害時以 1 點生命存活並無敵 1 秒（免疫傷害與控制，冷卻 120 秒），觸發時移速 +15%（持續 1 秒）。", apply: function (h) { h.bonusAd += 44; h.bonusAtkSpd += 0.15; h.bonusHp += 280; } },
  /* ===== 魔攻 9 ===== */
  { id: "burst_staff", tier: 2, recipe: ["c_tome", "c_ruby"], cat: "法術", icon: "💥", name: "爆裂法杖", shortTag: "技能爆炸", price: 2250, fit: "法師", desc: "法術強度 +75，最大生命 +150。被動：技能命中敵方單位時於目標周圍半徑 85 爆炸，造成 35 + 0.18 法術強度魔法傷害（內建冷卻 5 秒）。", apply: function (h) { h.bonusAp += 75; h.bonusHp += 150; } },
  { id: "crown", tier: 2, recipe: ["c_tome", "c_tome"], cat: "法術", icon: "👑", name: "皇冠", shortTag: "總法強", price: 2500, fit: "法師", desc: "法術強度 +90。被動：總法術強度提升 18%。", apply: function (h) { h.bonusAp += 90; }, applyUnique: function (h) { h.apPct += 0.18; } },
  { id: "life_staff", tier: 2, recipe: ["c_spellvamp", "c_ruby"], cat: "法術", icon: "🌿", name: "生命法杖", shortTag: "魔吸冷卻", price: 2200, fit: "法師", desc: "法術強度 +65，法術吸血 +10%，最大生命 +300。被動：每 10% 法術吸血轉化為 3% 冷卻縮減（轉化上限 +12%）。", apply: function (h) { h.bonusAp += 65; h.spellVamp += 0.10; h.bonusHp += 300; } },
  { id: "frostheart", tier: 2, recipe: ["c_tome", "c_ruby"], cat: "法術", icon: "🧊", name: "寒心", shortTag: "技能減速", price: 2150, fit: "法師/輔助", desc: "法術強度 +70，最大生命 +320。被動：技能命中敵方英雄附加 20% 減速（持續 1.5 秒，刷新不疊加；對小兵減速減半）。", apply: function (h) { h.bonusAp += 70; h.bonusHp += 320; } },
  { id: "demon_smile", tier: 2, recipe: ["c_tome", "c_ruby"], cat: "法術", icon: "😈", name: "惡魔的微笑", shortTag: "持續灼燒", price: 2250, fit: "法師", desc: "法術強度 +72，最大生命 +250。被動：技能命中敵方英雄施加 3 秒灼燒，每秒造成 10 + 0.045 法術強度魔法傷害（刷新時間、不疊層）。", apply: function (h) { h.bonusAp += 72; h.bonusHp += 250; } },
  { id: "holy_codex", tier: 2, recipe: ["c_tome", "c_charm"], cat: "法術", icon: "📜", name: "神聖法典", shortTag: "攻防法強", price: 2550, fit: "法師", desc: "法術強度 +110，冷卻縮減 +10%。被動：每 100 法術強度提供 0.5% 造成傷害提升與 0.5% 受到傷害減免（各上限 3.5%）。", apply: function (h) { h.bonusAp += 110; h.bonusCdr += 0.10; } },
  { id: "extreme_cold", tier: 2, recipe: ["c_tome", "c_ruby"], cat: "法術", icon: "🥶", name: "極寒", shortTag: "法強雙防", price: 2300, fit: "法師/輔助", desc: "法術強度 +60，最大生命 +320，冷卻縮減 +10%。被動：獲得等同法術強度 10% 的額外物理減傷與魔法減傷（各上限 22%）。", apply: function (h) { h.bonusAp += 60; h.bonusHp += 320; h.bonusCdr += 0.10; } },
  { id: "soul_record", tier: 2, recipe: ["c_tome", "c_ruby"], cat: "法術", icon: "📕", name: "拘魂錄", shortTag: "重傷克制", price: 2100, fit: "法師/輔助", desc: "法術強度 +70，冷卻縮減 +10%，最大生命 +250。被動【重傷】：普攻或技能命中敵方英雄使其治療與回血效果降低 40%（持續 3 秒，與其他重傷刷新不疊加）。", apply: function (h) { h.bonusAp += 70; h.bonusCdr += 0.10; h.bonusHp += 250; } },
  { id: "chaos", tier: 2, recipe: ["c_tome", "c_mpen"], cat: "法術", icon: "🌀", name: "混沌", shortTag: "百分比魔穿", price: 2400, fit: "法師打坦克", desc: "法術強度 +75。被動：百分比魔法穿透 +32%（先算百分比、再扣固定穿透）。", apply: function (h) { h.bonusAp += 75; }, applyUnique: function (h) { h.magicPen += 0.32; } },
  /* ===== 防禦 7 ===== */
  { id: "flame_armor", tier: 2, recipe: ["c_cloth", "c_ruby"], cat: "防禦", icon: "🔥", name: "炎魔戰甲", shortTag: "灼燒光環", price: 2100, fit: "坦克/鬥士", desc: "最大生命 +420，物理減傷 +14%。被動：每 0.5 秒對周圍 135 內敵方單位造成自身最大生命 0.85% 魔法傷害（對小兵/野怪單次上限 35）。", apply: function (h) { h.bonusHp += 420; h.bonusArmor += 0.14; } },
  { id: "guard_shield", tier: 2, recipe: ["c_cloth", "c_ruby"], cat: "防禦", icon: "🛡️", name: "護衛軍戰盾", shortTag: "降攻速", price: 2050, fit: "坦克", desc: "最大生命 +400，物理減傷 +17%。被動：受到普攻物理傷害時，使攻擊者攻速降低 20%（持續 2 秒）。", apply: function (h) { h.bonusHp += 400; h.bonusArmor += 0.17; } },
  { id: "paladin_shield", tier: 2, recipe: ["c_cloth", "c_charm"], cat: "防禦", icon: "⚜️", name: "聖騎戰盾", shortTag: "攻速光環", price: 2150, fit: "坦克/輔助", desc: "最大生命 +400，物理減傷 +16%，冷卻縮減 +10%。被動光環：周圍 180 內敵方單位攻速降低 16%。", apply: function (h) { h.bonusHp += 400; h.bonusArmor += 0.16; h.bonusCdr += 0.10; } },
  { id: "fairy_pendant", tier: 2, recipe: ["c_mantle", "c_ruby"], cat: "防禦", icon: "🧚", name: "仙靈吊綴", shortTag: "脫戰魔盾", price: 2000, fit: "法師/輔助", desc: "最大生命 +320，魔法減傷 +17%。被動：脫戰 4 秒後獲得 145 + 0.5 法術強度魔法吸收護盾（持續 5 秒）。", apply: function (h) { h.bonusHp += 320; h.bonusMr += 0.17; } },
  { id: "nirvana", tier: 2, recipe: ["c_cloth", "c_mantle"], cat: "防禦", icon: "🪷", name: "涅槃", shortTag: "原地復活", price: 2400, fit: "通用保命", desc: "最大生命 +320，物理減傷 +10%，魔法減傷 +10%。被動：受到致命傷害時於原地進入 2 秒復活吟唱（含 1 秒停滯保護），以 45% 生命復活（冷卻 150 秒；整場最多觸發 2 次）。", apply: function (h) { h.bonusHp += 320; h.bonusArmor += 0.10; h.bonusMr += 0.10; } },
  { id: "longevity", tier: 2, recipe: ["c_ruby", "c_ruby"], cat: "防禦", icon: "🌳", name: "長生", shortTag: "生命回復", price: 2300, fit: "坦克/鬥士", desc: "最大生命 +460，物理減傷 +8%，魔法減傷 +8%。被動：脫戰 4 秒後每秒回復 3.2% 最大生命；戰鬥中每秒回復 0.8% 最大生命（受重傷影響）。", apply: function (h) { h.bonusHp += 460; h.bonusArmor += 0.08; h.bonusMr += 0.08; } },
  { id: "thornmail", tier: 2, recipe: ["c_cloth", "c_ruby"], cat: "防禦", icon: "🌵", name: "反甲", shortTag: "真傷反彈", price: 2150, fit: "坦克", desc: "最大生命 +400，物理減傷 +19%。被動：受到物理傷害時將 4% 傷害以真實傷害反彈給攻擊者（僅對英雄生效）。", apply: function (h) { h.bonusHp += 400; h.bonusArmor += 0.19; } },
  /* ===== 鞋 5（移速 +22，所有鞋子共用唯一移速上限） ===== */
  { id: "armor_boots", tier: 2, recipe: ["c_boots", "c_cloth"], cat: "移速", icon: "🥾", name: "物防鞋", shortTag: "物防減傷", price: 950, fit: "對物理對手", bootsSpeed: 22, desc: "移動速度 +22，物理減傷 +12%。被動：受到的物理普攻傷害降低 10%。", apply: function (h) { h.bonusArmor += 0.12; } },
  { id: "mr_boots", tier: 2, recipe: ["c_boots", "c_mantle"], cat: "移速", icon: "👢", name: "魔防鞋", shortTag: "魔防韌性", price: 950, fit: "對法師/控制", bootsSpeed: 22, desc: "移動速度 +22，魔法減傷 +12%。被動：韌性 +25%（降低暈眩、睡眠、緩速持續時間；韌性總上限 40%）。", apply: function (h) { h.bonusMr += 0.12; }, applyUnique: function (h) { h.bonusTenacity += 0.25; } },
  { id: "cdr_boots", tier: 2, recipe: ["c_boots", "c_charm"], cat: "移速", icon: "🥿", name: "冷卻鞋", shortTag: "移速冷卻", price: 900, fit: "通用", bootsSpeed: 22, desc: "移動速度 +22，冷卻縮減 +12%。", apply: function (h) { h.bonusCdr += 0.12; } },
  { id: "mpen_boots", tier: 2, recipe: ["c_boots", "c_mpen"], cat: "移速", icon: "👠", name: "魔穿鞋", shortTag: "固定魔穿", price: 1000, fit: "法師", bootsSpeed: 22, desc: "移動速度 +22，法術強度 +30。被動：固定魔法穿透 +20（先算百分比魔穿、再扣固定穿透）。", apply: function (h) { h.bonusAp += 30; }, applyUnique: function (h) { h.flatMagicPen += 20; } },
  { id: "atkspd_boots", tier: 2, recipe: ["c_boots", "c_dagger"], cat: "移速", icon: "👟", name: "攻速鞋", shortTag: "移速攻速", price: 950, fit: "射手/鬥士", bootsSpeed: 22, desc: "移動速度 +22，攻擊速度 +18%。", apply: function (h) { h.bonusAtkSpd += 0.18; } }

];
var REC_ORDER = {
  // 任務三十七：射手攻速/暴擊/穿甲、刺客冷卻鞋/穿甲/全能/王者/保命、戰士半肉/續航/抗性、
  // 坦克防禦/鞋、法師與碧姬法強/法穿/功能（前段為核心 6 件、後段為備選）
  ranged: ["atkspd_boots", "dragon_sword", "holy_sword", "morning_bow", "hurricane", "king_sword", "steel_spear", "death_scythe", "soul_blade", "demon_slash", "fury_hammer"],
  melee:  ["mr_boots", "steel_spear", "satan", "omni_weapon", "death_scythe", "flame_armor", "soul_blade", "guard_shield", "king_sword", "longevity"],
  mage:   ["mpen_boots", "burst_staff", "crown", "chaos", "holy_codex", "demon_smile", "frostheart", "life_staff", "extreme_cold", "soul_record"],
  tank:   ["mr_boots", "flame_armor", "paladin_shield", "guard_shield", "longevity", "nirvana", "thornmail", "fairy_pendant", "armor_boots"],
  assassin: ["cdr_boots", "break_spear", "omni_weapon", "king_sword", "death_scythe", "muramasa", "steel_spear", "soul_blade", "satan"],
  kong: ["mr_boots", "flame_armor", "satan", "steel_spear", "nirvana", "death_scythe", "longevity", "thornmail", "guard_shield"],
  peach: ["cdr_boots", "frostheart", "life_staff", "extreme_cold", "burst_staff", "demon_smile", "soul_record", "fairy_pendant", "paladin_shield", "longevity"],   // 任務四十四：碧姬偏功能法強（移除聖騎/長生核心，EHP 6878->約4256）,
  samus: ["mpen_boots", "demon_smile", "holy_codex", "crown", "chaos", "burst_staff", "frostheart", "life_staff", "soul_record"],
  fox: ["atkspd_boots", "holy_sword", "morning_bow", "omni_weapon", "hurricane", "dragon_sword", "king_sword", "death_scythe", "fury_hammer"],   // 任務四十四：聖劍第2、晨星第3、全能第4
  sheik: ["cdr_boots", "break_spear", "omni_weapon", "death_scythe", "king_sword", "steel_spear", "muramasa", "soul_blade", "satan"]
};
/* ---------- 角色與技能定義（10 隻：射手 / 鬥士 / 法師 / 坦克輔助 / 刺客 / 森喜鋼 / 碧姬公主 / 薩姆斯 / 火狐 / 希克） ---------- */
var ARCHETYPES = {
  ranged: {
    // 任務九重設計：純普攻核心（高攻速、普攻強化、走位拉打；技能全服務普攻）
    id: "ranged", role: "遠程射手", blueName: "蒼藍遊俠", redName: "緋紅遊俠", icon: "🏹",
    hp: 775, hpGrowth: 156, mp: 300, mpGrowth: 34, ad: 64, adGrowth: 8.4, ap: 0, apGrowth: 0,   // 任務六十五：墊高前期地板 +9%HP/+6AD、遠程射程+25
    // 任務二十四 1 等平衡：攻速 1.18->1.05、AD 68->62、AD 成長 8.5->9.0（後期持平）
    atkSpd: 1.05, speed: 206, range: 230, armor: 0.04, armorGrowth: 0.011, mr: 0.05, mrGrowth: 0.009, dashDist: 135, basicType: "phys",
    passive: { name: "疾風連射", icon: "🏹", desc: "普攻命中敵方單位或建築疊加 1 層專注（最高 5 層，持續 3.5 秒，命中刷新），每層攻速 +3%，滿層 +15%。" },
    skills: {
      q: { name: "疾射連弩", icon: "🎯", cd: 4.8, mana: 35, aim: "self", aimRadius: 80,
           desc: "開啟 3.5 秒連弩專注：攻速 +13%（隨技能等級提升，5 級 +25%），普攻附帶 6 + 0.08 攻擊力物理傷害（隨技能等級成長）。" },
      w: { name: "破甲箭矢", icon: "🏹", cd: 7.0, mana: 40, aim: "line", aimLength: 340,
           desc: "射出破甲箭造成物理傷害，命中目標 3 秒內受你的普攻傷害 +15%。" },
      e: { name: "靈巧翻滾", icon: "💨", cd: 7.4, mana: 35, aim: "dash",
           desc: "朝瞄準方向翻滾（約 135 距離），2.5 秒內下次普攻附帶移速 +15%（1.2 秒）。" },
      r: { name: "狂熱齊射", icon: "🔥", cd: 42,  mana: 90, aim: "self", aimRadius: 90,
           desc: "開啟 5 秒超載射擊：攻速 +20%、普攻射程 +35、普攻傷害 1.06 倍。" }
    }
  },
  melee: {
    // 任務九重設計：技能連段銜接（E 附標記 → Q 定身 → 普攻/W → R 收尾）
    id: "melee", role: "近戰鬥士", blueName: "蒼藍劍士", redName: "緋紅劍士", icon: "🗡️",
    hp: 860, hpGrowth: 118, mp: 300, mpGrowth: 34, ad: 72, adGrowth: 8.8, ap: 0, apGrowth: 0,
    // 任務二十四：劍士 HP 840->860、物防 0.14->0.16；任務四十五雙防成長＋Q/R 目標最大生命附傷
    atkSpd: 0.96, speed: 211, range: 86, armor: 0.16, armorGrowth: 0.005, mr: 0.10, mrGrowth: 0.005, dashDist: 155, basicType: "phys",
    passive: { name: "連斬劍意", icon: "⚔️", desc: "施放任意技能後 4 秒內，下次普攻命中回復 20 + 0.20 攻擊力生命（受重傷影響），並使 Q 冷卻減少 0.8 秒。" },
    skills: {
      q: { name: "斷空斬",   icon: "🌙", cd: 4.2, mana: 28, aim: "fan", aimRadius: 150,
           desc: "扇形斬擊前方敵人並附帶目標最大生命 3.5% 物理傷害（對小兵/野怪附傷上限 120）；命中帶破甲/緩速標記的目標，額外定身 0.5 秒。" },
      w: { name: "震地裂斬", icon: "💥", cd: 8.5, mana: 38, aim: "self", aimRadius: 145,
           desc: "震擊周圍敵人並緩速 40%（1.5 秒）、附帶標記，自身獲得護盾（1.8 秒）。" },
      e: { name: "影襲突進", icon: "⚡", cd: 7,   mana: 30, aim: "dash",
           desc: "突進（約 155 距離），路徑敵人緩速 25% 並附帶標記；下一次 Q 或普攻傷害 +20%。" },
      r: { name: "千刃連擊", icon: "🌀", cd: 38,  mana: 85, aim: "self", aimRadius: 190,
           desc: "約 0.40 秒起手前搖（地面顯示範圍預警提示）後，對周圍敵人連續斬擊並附帶目標最大生命 6% 物理傷害（對小兵/野怪附傷上限 220）；目標處於緩速或控制中時，基礎斬擊傷害 +20%。" }
    }
  },
  mage: {
    // 任務六十八：秘法師(mage)重做為「莉安格」（永久被動疊 AP、Q 延遲法陣、W 暈眩法球、E 破盾反噬、R 超遠轟炸）
    id: "mage", role: "爆發法師", blueName: "蒼藍莉安格", redName: "緋紅莉安格", icon: "✨",
    hp: 660, hpGrowth: 136, mp: 430, mpGrowth: 48, ad: 36, adGrowth: 3, ap: 62, apGrowth: 8.6,
    atkSpd: 0.85, speed: 204, range: 240, armor: 0.06, armorGrowth: 0.010, mr: 0.05, mrGrowth: 0.009, dashDist: 150, basicType: "phys",
    passive: { name: "秘法蓄積", icon: "✨", desc: "技能命中敵方英雄永久獲得 +2 法術強度（同一發技能對單一目標最多觸發 1 次）；擊殺敵方英雄額外永久獲得 +5 法術強度。" },
    skills: {
      q: { name: "星芒衝擊", icon: "✨", cd: 4.5, mana: 40, aim: "area", aimRadius: 75, castRange: 280,
           desc: "指定圓形區域（最遠 280、半徑 75），經 0.40 秒地面法陣預警後降下星芒，造成 90 + 0.72 法術強度魔法傷害。" },
      w: { name: "曜光法球", icon: "🔮", cd: 8.0, mana: 50, aim: "line", aimLength: 340, aimRadius: 60,
           desc: "朝指定方向擲出曜光法球（最遠 340），命中敵方單位或抵達終點爆開半徑 60，造成 75 + 0.55 法術強度魔法傷害並暈眩 0.90 秒。" },
      e: { name: "秘能反噬", icon: "🛡️", cd: 11.0, mana: 45, aim: "self", aimRadius: 155,
           desc: "無硬直立即獲得 85 + 0.55 法術強度護盾（持續 3 秒）；若護盾在期間內被擊破，立即於周圍半徑 155 爆發 95 + 0.68 法術強度魔法傷害並緩速 20%（1.2 秒）。" },
      r: { name: "終焉天罰", icon: "💥", cd: 42,  mana: 90, aim: "area", aimRadius: 155, castRange: 420,
           desc: "遠距離（420）指定半徑 155 圓形區域，經 0.85 秒擴散圓環預警後轟炸，造成 220 + 1.15 法術強度魔法傷害。" }
    }
  },
  tank: {
    // 任務六十七/六十八：守護者(tank)重做為鉤子角「布里克」，Q 312、E 近身暈眩、R 135
    id: "tank", role: "開戰鉤手", blueName: "蒼藍布里克", redName: "緋紅布里克", icon: "🪝",
    hp: 840, hpGrowth: 92, mp: 330, mpGrowth: 34, ad: 46, adGrowth: 5.0, ap: 30, apGrowth: 4,
    atkSpd: 0.88, speed: 207, range: 80, armor: 0.17, armorGrowth: 0.003, mr: 0.14, mrGrowth: 0.003, dashDist: 140, basicType: "phys",
    passive: { name: "能量力場", icon: "⚡", desc: "生命值低於 30% 時（冷卻 35 秒），自動獲得 100 + 18% 最大生命護盾（持續 3.5 秒）。" },
    skills: {
      q: { name: "重力鐵鉤", icon: "🪝", cd: 9.5,  mana: 55, aim: "line", aimLength: 312,
           desc: "朝指定方向發射直線飛爪（最遠 312，出鉤至收回期間鎖定移動、普攻與技能），命中第一個敵方單位造成 64 + 0.50 攻擊力 + 0.42 法術強度魔法傷害，將其拉回身前並暈眩 0.45 秒。" },
      w: { name: "超頻推進", icon: "⚡", cd: 10.5, mana: 35, aim: "self", aimRadius: 110,
           desc: "無硬直立即超頻：移速 +10% 並獲得 80 + 8% 最大生命護盾，持續 2.5 秒。" },
      e: { name: "震地重擊", icon: "💥", cd: 7.5,  mana: 35, aim: "line", aimLength: 55, aimRadius: 90,
           desc: "朝前方近身範圍（前方 55 處、半徑 90）經 0.22 秒蓄力後重擊地面，造成 54 + 0.50 攻擊力物理傷害並暈眩 0.85 秒。" },
      r: { name: "磁力漩渦", icon: "🌀", cd: 42,   mana: 85, aim: "fan", aimRadius: 175,
           desc: "獲得 100 + 8% 最大生命護盾並經 0.45 秒起手預警後進入 1.8 秒吟唱（鎖移動，硬控可中斷）：在前方 60° 扇形（半徑 175）每 0.3 秒造成 26 + 0.18 法術強度 + 0.12 攻擊力魔法傷害、持續暈眩壓制並緩慢拉向自身。" }
    }
  },
  assassin: {
    // 任務六十六：影刃重做為類犽凝雙刃刺客/鬥士技能組
    id: "assassin", role: "雙刃刺客", blueName: "蒼藍影刃", redName: "緋紅影刃", icon: "⚔️",
    hp: 720, hpGrowth: 96, mp: 300, mpGrowth: 30, ad: 62, adGrowth: 6.5, ap: 0, apGrowth: 0,
    atkSpd: 1.04, speed: 216, range: 90, armor: 0.09, armorGrowth: 0.008, mr: 0.07, mrGrowth: 0.007, dashDist: 165, basicType: "phys",
    passive: { name: "雙刃", icon: "⚔️", desc: "暴擊率 +10%；每第 2 次普攻附加 20 + 0.28 攻擊力額外魔法傷害（混合傷害）。" },
    skills: {
      q: { name: "鋼鐵風暴", icon: "🌪️", cd: 2.8, mana: 20, aim: "line", aimLength: 194, aimWidth: 64,
           desc: "向前快速刺擊造成物理傷害，命中敵人（含小兵/野怪）獲得 1 層旋風（上限 2 層，持續 6 秒）；滿 2 層後下次 Q 改為向前突進 175 並揮出旋風（最遠 305），對路徑敵人造成物理傷害並擊飛 0.6 秒。" },
      w: { name: "靈魂之斬", icon: "🌙", cd: 8.0, mana: 35, aim: "fan", aimRadius: 175,
           desc: "向前大扇形斬擊，造成物理傷害與目標最大生命 4%~6% 魔法傷害（對小兵/野怪上限 150）；命中敵人即獲得護盾 2 秒，命中敵方英雄護盾量大幅提升。" },
      e: { name: "靈魂解放", icon: "👻", cd: 11.5, mana: 45, aim: "dash",
           desc: "原地留下靈體錨點並向前突進 165，進入靈體狀態最多 4.5 秒：移速 +22% 並記錄對敵方英雄造成的傷害。再次按 E 或時間結束時強制瞬回錨點，對被標記的敵方英雄引爆記錄傷害 25%~30% 的真實傷害（回歸後進入冷卻）。" },
      r: { name: "命運封殺", icon: "⚡", cd: 44, mana: 90, aim: "rect", aimLength: 420, aimWidth: 104,
           desc: "0.40 秒前搖並顯示長條預警後，長距離貫穿突進 420：對路徑敵人造成高額物魔混合傷害、往中心線拉近並擊飛暈眩 0.7 秒，停在最遠命中的敵方英雄身後（未命中則停於終點）。" }
    }
  },
  kong: {
    // 任務十：戰士/坦克——Q 長按蓄力霸體強化普攻、W 翻滾、E 槌擊暈眩、R 發射器空降支援
    // 任務十一手感調整：普攻 84->68、W 位移 135->108、E 半徑 150->112 暈眩 0.85s、R 全場 2600
    // 任務十二：Q 蓄力可慢移（移速 30%）滿蓄 3.20x（使用者調整）、E 改自身中心半徑 108 暈眩 0.95s
    // 任務十三：Q 滿蓄爆發 3.70x（任務三十五）＋滿蓄附傷/暈眩/擊退（打建築夾 2.0x）、E 矩形錘擊
    // 任務二十四：E 矩形 205x116 -> 136x112（長縮短 1/3、寬幾乎不變），傷害/暈眩/前搖不變
    id: "kong", role: "戰士/坦克", blueName: "蒼藍森喜鋼", redName: "緋紅森喜鋼", icon: "🦍", faceDir: 1,
    hp: 940, hpGrowth: 122, mp: 300, mpGrowth: 34, ad: 68, adGrowth: 8.4, ap: 0, apGrowth: 0,
    atkSpd: 0.90, speed: 206, range: 68, armor: 0.15, armorGrowth: 0.002, mr: 0.11, mrGrowth: 0.004, dashDist: 108, basicType: "phys",
    passive: { name: "鋼鐵蠻力", icon: "🦍", desc: "已損失生命每 10% 獲得物理減傷 2%，最高 16%（與 Q 蓄力減傷乘算疊加）。" },
    skills: {
      q: { name: "重拳蓄力", icon: "✊", cd: 6.0, mana: 35, aim: "self", aimRadius: 140,
           desc: "長按蓄力（可移動、霸體且減傷），蓄力越久下次普攻傷害越高；蓄滿命中附帶重擊暈眩，未打出前不消失" },
      w: { name: "翻滾衝撞", icon: "🤸", cd: 7.5, mana: 32, aim: "dash",
           desc: "向前翻滾短位移（約 108 距離），路徑/終點附近敵人受少量物理傷害。" },
      e: { name: "轟天槌擊", icon: "🔨", cd: 9.0, mana: 45, aim: "rect", aimLength: 136, aimWidth: 112,
           desc: "短暫蓄力0.35秒後朝指定方向重錘地面，對前方矩形範圍內敵人造成傷害並暈眩0.95秒" },
      r: { name: "發射器空降", icon: "🚀", cd: 55, mana: 95, aim: "area", aimRadius: 170, castRange: 3400,
           desc: "跳進發射器吟唱 0.75 秒後飛向指定位置（最遠 3400，幾乎全場）落地，範圍傷害並緩速 35%。" }
    }
  },
  peach: {
    // 任務二十六第七英雄：輔助/軟輔（粉紅 #f472b6／金邊 #fde047）；
    // 任務二十七被動改純輔助皇室庇護、Q 穿透小兵減半、W 沿施放方向擊退 100、
    // R 桃子強化；E 群盾＋中毒反傷。任務七十：普攻統一改為物理傷害（吃物攻 AD）
    id: "peach", role: "輔助", blueName: "蒼藍碧姬公主", redName: "緋紅碧姬公主", icon: "👑",
    hp: 660, hpGrowth: 80, mp: 340, mpGrowth: 32, ad: 42, adGrowth: 3.2, ap: 58, apGrowth: 7.8,
    atkSpd: 0.88, speed: 204, range: 220, armor: 0.08, armorGrowth: 0.003, mr: 0.08, mrGrowth: 0.003, dashDist: 165, basicType: "phys",
    passive: { name: "皇室庇護", icon: "👑", desc: "以技能對敵方施加緩速/擊退/暈眩/睡眠，或治療/護盾友方時觸發（冷卻 4.5 秒，同一次技能最多觸發 1 次）：自身與周圍 260 內 1 名血量比例最低的友方（優先英雄，其次小兵）獲得 38 + 0.28 法術強度護盾（2.5 秒，與其他護盾取較大值不疊加），並回復 12 魔力。" },
    skills: {
      q: { name: "白蘿蔔", icon: "🤍", cd: 5.0, mana: 35, aim: "line", aimLength: 420,
           desc: "投出大型白蘿蔔（最遠 420），穿透小兵不消失（對小兵效果減半：敵方小兵受 50% 魔法傷害並緩速 15% 1.8 秒，友方小兵回復 50% 生命並移速 +11% 2 秒）；命中第一個敵方英雄消失並引爆半徑 68 範圍（主目標 52 + 0.48 法術強度魔法傷害＋緩速 30% 1.8 秒，周圍濺射 75% 傷害與 22% 緩速），友方英雄則全額治療（54 + 0.42 法術強度）並移速 +22%（2 秒，排除自身）。" },
      w: { name: "碧姬撞撞", icon: "💗", cd: 8.5, mana: 50, aim: "line", aimLength: 165, aimRadius: 90,
           desc: "朝指定方向衝刺 165，撞到敵方英雄或抵達終點時引爆半徑 90 衝擊：造成 64 + 0.56 法術強度魔法傷害、沿施放方向擊退 100 並暈眩 0.65 秒。" },
      e: { name: "奇諾比奧防禦", icon: "🍄", cd: 11.0, mana: 60, aim: "self", aimRadius: 190,
           desc: "自身與半徑 190 內友方英雄/小兵獲得 72 + 0.52 法術強度護盾（3 秒）；護盾期間被敵方英雄/小兵/野怪攻擊時，攻擊者中毒 2 秒持續受 16 + 0.22 法術強度魔法傷害（刷新不疊層）。" },
      r: { name: "碧姬綻放", icon: "🍑", cd: 55.0, mana: 100, aim: "self", aimRadius: 260,
           desc: "原地吟唱 1 秒（鎖移動，暈眩/擊退/睡眠/瞬移可中斷，普通傷害不中斷）：對半徑 260 內敵人造成 50 + 0.45 法術強度魔法傷害並睡眠 2 秒（受傷驚醒），並在周圍生成 3 顆大桃子（8 秒），友方走近拾取回復 155 + 0.85 法術強度生命（隨大招等級提升）。" }
    }
  },
  samus: {
    // 任務二十八第八英雄：法師/遠程砲台拉打（橘金 #f97316／能量青 #38bdf8）；
    // Q 按住蓄能（獨立於森喜鋼蓄力）、W 翻滾留彈、E 追蹤導彈、R 可轉向雷射。
    // 任務二十九：Q 蓄滿待機放開才射、E 側弧二段加速強追蹤、R 440x80、全技能傷害上調。
    // 任務七十：普攻統一改為物理傷害（吃物攻 AD）
    id: "samus", role: "法師", blueName: "蒼藍薩姆斯", redName: "緋紅薩姆斯", icon: "🔫",
    hp: 680, hpGrowth: 132, mp: 320, mpGrowth: 30, ad: 52, adGrowth: 3.8, ap: 60, apGrowth: 8.6,
    atkSpd: 0.92, speed: 206, range: 230, armor: 0.06, armorGrowth: 0.010, mr: 0.06, mrGrowth: 0.009, dashDist: 175, basicType: "phys",
    passive: { name: "能量過載", icon: "🔫", desc: "技能命中敵方英雄時觸發（冷卻 3.5 秒）：獲得強化普攻（4 秒），下次普攻命中敵方單位附加 20 + 0.25 法術強度魔法傷害，且目標非建築時縮短 Q 冷卻 0.8 秒（打建築附加傷害照常、不減冷卻）。" },
    skills: {
      q: { name: "蓄能射擊", icon: "🔵", cd: 6.0, mana: 35, aim: "line", aimLength: 440,   // 任務三十 Q 距離 520->440
           desc: "按住開始蓄能（按下扣魔、放開才進冷卻），蓄力 1.25 秒滿蓄後停在滿蓄待機、直到放開才發射（不自動射出）；蓄力中可移動（移速 80%，蓄滿待機 75%，無霸體/減傷），拖曳調整方向，輕點朝 440 內最近敵方英雄（無目標朝面向）。放開射出能量球（最遠 440），半徑與傷害隨蓄力比例放大（輕點半徑 10、滿蓄 28；滿蓄傷害 186 + 1.02 法術強度，隨技能等級提升，蓄滿命中附帶 5% 緩速 1.5 秒），穿透敵方小兵造成 60% 傷害，命中第一個敵方英雄消失；滿蓄命中鏡頭輕震。暈眩/睡眠/死亡會中斷蓄能並進入冷卻。" },
      w: { name: "變形球炸彈", icon: "💣", cd: 9.0, mana: 45, aim: "line", aimLength: 175, aimRadius: 95,
           desc: "朝指定方向翻滾 175，並在起點留下定時炸彈（圖示位於半徑 95 警戒圈正中央）：0.50 秒後爆炸造成 82 + 0.46 法術強度魔法傷害（隨技能等級提升）並緩速 25%（1.2 秒）。" },
      e: { name: "追蹤導彈", icon: "🚀", cd: 8.0, mana: 50, aim: "line", aimLength: 400,   // 任務三十 E 瞄準/鎖定 460->400、最長飛行 520->460
           desc: "朝指定方向發射追蹤導彈（最遠 460、存活 1.8 秒）：以 ±26° 側弧出膛（左右交替），初速 300 於 0.55 秒內加速至 720，0.08 秒後以 10.5 rad/s 強追蹤 400 內最近敵方英雄（無則小兵/野怪），彎曲尾煙與紅準星鎖定線標示目標；命中半徑 65 爆炸造成 80 + 0.42 法術強度魔法傷害（隨技能等級提升）。" },
      r: { name: "零式雷射光線", icon: "⚡", cd: 68.0, mana: 100, aim: "line", aimLength: 440,
           desc: "獲得 90 + 10% 最大生命 + 0.45 法術強度護盾（3.2 秒），並原地發射長 440、寬 80 的零式雷射 2.6 秒（期間獲得霸體免疫暈眩/擊退/睡眠/緩速、鎖移動，每 0.2 秒共 13 跳、每跳 27 + 0.125 法術強度魔法傷害，隨技能等級提升，穿透小兵與英雄）；發射期間按住 R 拖曳可轉向（轉速上限 0.70 rad/s）。" }
    }
  },
  fox: {
    // 任務三十二第九英雄：射手（烈焰橘 #fb923c／星際青 #38bdf8）；
    // Q 三連普攻、W 幻影突進、E 反射罩、R 五段三輪推進轟炸（任務三十五，移除戰機），普攻為物理雷射
    id: "fox", role: "射手", blueName: "蒼藍火狐", redName: "緋紅火狐", icon: "🦊",
    hp: 750, hpGrowth: 150, mp: 260, mpGrowth: 24, ad: 65, adGrowth: 8.4, ap: 0, apGrowth: 0,
    atkSpd: 1.08, speed: 213, range: 220, armor: 0.06, armorGrowth: 0.011, mr: 0.06, mrGrowth: 0.009, dashDist: 185, basicType: "phys",
    passive: { name: "光速連攜", icon: "🦊", desc: "施放任一主動技能（Q/W/E/R）後開啟 3 秒連攜視窗；視窗內下次普攻命中敵方單位時（內建冷卻 2 秒），消耗視窗並使 Q/W/E 當前冷卻各減少 0.5 秒，同時攻速 +30%（持續 2.8 秒）。死亡時重置。" },
    skills: {
      q: { name: "雷射三連", icon: "⚡", cd: 4.5, mana: 25, aim: "self", aimRadius: 220,
           desc: "使下次普攻變為在 0.22 秒內連續射出 3 發雷射，每發造成 37%（隨技能等級線性提升至 5 級 43%，3 發合計 111%~129%）普攻物理傷害，三連射期間暴擊率額外 +28%（上限 100%），可暴擊並觸發普攻附傷與物理吸血；對防禦塔/主堡傷害為 0.65 倍。" },
      w: { name: "火狐幻影", icon: "💨", cd: 8.0, mana: 35, aim: "line", aimLength: 185,
           desc: "朝指定方向極速幻影突進 185（約 0.09 秒，留下青藍殘影），受世界邊界與建築碰撞阻擋；路徑上碰觸到的非建築、非飛行敵方單位受到 46 + 0.44 攻擊力物理傷害（隨技能等級提升，每位敵人單次突進只結算一次）。" },
      e: { name: "反射罩", icon: "🛡️", cd: 10.5, mana: 40, aim: "self", aimRadius: 90,
           desc: "展開旋轉六角反射罩 2.5 秒，立即獲得 60 + 0.58 攻擊力護盾（隨技能等級提升）；持續期間移速 +25%、攻速 +24%，受到傷害時反彈 6%（隨技能等級提升至 5 級 10%）魔法傷害給攻擊者（不反傷防禦塔與主堡）。" },
      r: { name: "阿爾溫號五段三輪轟炸", icon: "💥", cd: 50.0, mana: 100, aim: "line", aimLength: 460, aimWidth: 120,
           desc: "朝指定方向長 460、寬 120 的矩形切成五段（0–100/92–192/184–284/276–376/368–460，重疊 8），3 秒內由近到遠推進轟炸三輪共 15 段（無戰機本體）：每輪段時 0/0.16/0.32/0.48/0.64 秒、輪間隔 1 秒（共 0–2.64 秒），每段對該段內敵方單位造成 13.5 + 0.111 攻擊力物理傷害（隨技能等級提升；15 段全吃約 202.5 + 1.665 攻擊力；對小兵可穩定清線）並刷新緩速 30%（1.2 秒）；下一段轟炸前高亮預警並顯示落彈軌跡，期間可自由移動與普攻。" }
    }
  },
  sheik: {
    // 任務三十三第十英雄：刺客/打野（暗影紫 #a855f7／翠青 #2dd4bf）；
    // Q 飛針疊印、W 瞬身踢引爆、E 煙霧隱匿、R 影舞瞬殺，普攻近戰影刃（range 115）
    id: "sheik", role: "刺客", blueName: "蒼藍希克", redName: "緋紅希克", icon: "🥷",
    hp: 715, hpGrowth: 126, mp: 280, mpGrowth: 26, ad: 64, adGrowth: 8.4, ap: 20, apGrowth: 3.0,
    atkSpd: 1.12, speed: 218, range: 115, armor: 0.08, armorGrowth: 0.008, mr: 0.07, mrGrowth: 0.007, dashDist: 255, basicType: "phys",   // 任務三十五希克切入：W 235->255
    passive: { name: "影針印記", icon: "🥷", desc: "Q 飛針命中敵方英雄、小兵或野怪皆可疊加 1 層影針印記（上限 6 層、持續 4.5 秒、命中刷新；單次 Q 對同一目標最多疊 3 層）。單層基準傷害為 16 + 0.14 攻擊力額外魔法傷害（隨 Q 等級倍率提升）。普攻命中帶印記目標時每次只消耗 1 層（剩餘層數保留，1.00 倍）；W 瞬身踢引爆並消耗全部剩餘層數，享 1.15 倍全引爆加成（不吃滿 6 層額外層）；R 最後一斬引爆並消耗全部剩餘層數，享 1.22 倍全引爆加成（滿 6 層額外多 1 層，即 7 × 1.22 倍單層傷害）。引爆後移速 +25%（持續 1.5 秒）。死亡時印記重置。" },
    skills: {
      q: { name: "飛針連射", icon: "🪡", cd: 2.6, mana: 25, aim: "line", aimLength: 340,
           desc: "朝指定方向間隔 0.06 秒連射 3 枚飛針（微扇角、最遠 340），施放期間可自由移動並接後續技能/普攻；每針造成 20 + 0.16 攻擊力物理傷害（隨技能等級提升；3 針全中約 60 + 0.48 攻擊力）。飛針穿透敵我小兵與野怪不消失：敵方小兵/野怪受 50% 傷害並可疊加影針印記，友方小兵不受傷；命中第一個敵方英雄造成 100% 傷害、疊加 1 層影針印記並消失（單次 Q 對同一目標最多疊 3 層）。冷卻 2.6 秒，可在印記 4.5 秒內銜接下一輪疊層。" },
      w: { name: "瞬身踢", icon: "🦶", cd: 7.5, mana: 40, aim: "line", aimLength: 255,
           desc: "朝指定方向高速瞬身突進 255（約 0.11 秒，受世界邊界與建築碰撞阻擋）；路徑與終點碰觸到的敵方單位受到 56 + 0.46 攻擊力物理傷害（隨技能等級提升，每位敵人單次突進只結算一次），並引爆消耗全部剩餘影針印記，享 1.15 倍全引爆傷害加成（高於逐層普攻引爆；不吃滿 6 層額外層）。" },
      e: { name: "炸裂丸", icon: "💣", cd: 9.5, mana: 45, aim: "area", aimRadius: 115, castRange: 360,
           desc: "朝指定區域投擲炸裂丸（最遠 360），落地引爆半徑 115 範圍造成 70 + 0.55 攻擊力物理傷害（隨技能等級提升），並附加 22% 緩速（1.5 秒）與 18% 減物防（3.0 秒）。" },
      r: { name: "影舞瞬殺", icon: "⚔️", cd: 48.0, mana: 95, aim: "line", aimLength: 290,
           desc: "朝指定方向高速突刺最遠 290（優先衝向範圍內敵方英雄，其次其他敵方單位；受建築碰撞阻擋），在 0.32 秒內發動 3 次疾風斬擊，每斬造成 72 + 0.46 攻擊力物理傷害（隨技能等級提升；3 斬合計約 216 + 1.38 攻擊力），最後一斬引爆消耗目標身上全部剩餘影針印記，享 1.22 倍全引爆傷害加成（滿 6 層另享 +1 層額外倍率）。" }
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
  mage:   { q: "法陣", w: "眩暈", e: "反噬", r: "轟炸" },   // 任務六十八莉安格重做
  tank:   { q: "飛爪", w: "加速", e: "擊飛", r: "漩渦" },   // 任務六十七布里克重做
  assassin: { q: "旋風", w: "護盾", e: "靈體", r: "封殺" },   // 任務六十六影刃犽凝重做
  kong: { q: "蓄力", w: "位移", e: "暈眩", r: "支援" },
  peach: { q: "治療", w: "控制", e: "護盾", r: "控制" },   // 任務二十六碧姬公主
  samus: { q: "蓄能", w: "位移", e: "追蹤", r: "雷射" },   // 任務二十八薩姆斯
  fox: { q: "三連", w: "幻影", e: "護盾", r: "轟炸" },   // 任務三十二火狐；任務三十五 R 五段三輪轟炸
  sheik: { q: "疊印", w: "引爆", e: "破防", r: "斬殺" }   // 任務三十三希克；任務六十五 E 改炸裂丸
};
