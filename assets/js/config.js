"use strict";
/* assets/js/config.js — 任務二十三純搬家拆分（原 index.html 單檔逐字搬移，零數值/邏輯修改）
   職責：全域常數 WORLD/TOWER_RANGE/NEXUS_RANGE/FOUNTAIN/LANE/MAX_LEVEL/xpToNext/DIFFS/KONG_MAX_HOLD 與兵線幾何/亂數工具；末端 initLane(200,1400,2800,200) */
/* ============================================================
   單人 MOBA 原型 — 原創 2D 俯視單線推塔
   玩家（藍） vs AI 英雄（紅）：兵線、防禦塔、主堡、技能、商店
   ============================================================ */
var WORLD = { w: 3900, h: 2080, laneY: 1040 };   // 任務六十九：放大 30% 至 3900x2080，中點 (1950,1040)
/* 任務二十等級上限 18；任務二十二後期經驗微加速（第一波 200 XP 穩升 Lv2 不變）：
   xpToNext(lv)=150+(lv-1)*50+(lv-1)^2*2，lv>=18 回 0。
   查表 150/202/258/318/382/450/522/598/678/762/850/942/1038/1138/1242/1350/1462；
   累計 Lv2=150、Lv6=1310、Lv11=4320、Lv15=8288、Lv16=9530、Lv18=12342。
   小兵/被動/擊殺經驗不變。 */
var MAX_LEVEL = 18;
function xpToNext(lv) {
  if (lv >= MAX_LEVEL) return 0;
  var k = Math.max(0, lv - 1);
  return 150 + k * 50 + k * k * 2;
}
/* 任務二十一：塔射程 262->310、主堡 250->295，根治射手塔外點塔
   （遊俠開 R 最大點塔中心距任務三十 st.r 縮小後 240+30=270 < 310-15，
   改前 240+40=280；判定見 pickAttackTarget，縮小只會需更近點塔）。
   updateTower / drawStructure 警戒圈 / damage 無兵半徑 / getEnemyTowerThreat
   皆讀此常數（經 structureRange），無寫死舊值。 */
var TOWER_RANGE = 310;
var NEXUS_RANGE = 295;
function structureRange(st) { return st && st.kind === "nexus" ? NEXUS_RANGE : TOWER_RANGE; }
/* 任務十二泉水/主堡分離：泉水（出生/回復/致命雷射防區）與主堡（可拆建築、會攻擊）座標分開。
   FOUNTAIN_R 回復圈、FOUNTAIN_ATK_R 雷射射程、FOUNTAIN_BAN_R AI 絕對禁區。 */
var FOUNTAIN_R = 105, FOUNTAIN_ATK_R = 145, FOUNTAIN_BAN_R = 215;
var FOUNTAIN_POS = {
  blue: { kind: "fountain", team: "blue", name: "泉水", x: 260, y: 1820 },   // 左下（initLane 同步）
  red:  { kind: "fountain", team: "red",  name: "泉水", x: 3640, y: 260 }     // 右上（initLane 同步）
};
/* 任務十四 LANE 兵線主軸座標系（s/d 抽象層）＋任務六十九放大 30%：
   s = 沿兵線主軸距藍泉水的距離，d = 法線偏移（d<0 左上方野區＝藍 Buff 側，d>0 右下方）。
   藍泉水 (260,1820) 左下 -> 紅泉水 (3640,260) 右上，len≈3722.63、angle≈-24.78°，
   中點 (1950,1040)；建築生成/出兵/小兵推進/updateAI 站位與夾制皆在 (s,d) 空間運算。 */
var LANE = {
  x0: 260, y0: 1820, x1: 3640, y1: 260, len: 3722.63,
  ux: 0.90796, uy: -0.41906,   // 主軸單位向量（藍泉水 -> 紅泉水）
  nx: 0.41906, ny: 0.90796,    // 法線單位向量（順時針 90 度）
  angle: -0.43242, midS: 1861.32
};
function initLane(x0, y0, x1, y1) {
  var dx = x1 - x0, dy = y1 - y0;
  var len = Math.sqrt(dx * dx + dy * dy) || 1;
  LANE.x0 = x0; LANE.y0 = y0; LANE.x1 = x1; LANE.y1 = y1;
  LANE.len = len;
  LANE.ux = dx / len; LANE.uy = dy / len;
  LANE.nx = -LANE.uy; LANE.ny = LANE.ux;   // 法線順時針：(1,0)->(0,1)，d<0 恆為上方野區
  LANE.angle = Math.atan2(dy, dx);
  LANE.midS = len * 0.5;
  // 雙泉水即兵線起終點（保留 FOUNTAIN_POS 物件的 kind/team/name，僅同步座標）
  var fb = lanePoint(0, 0), fr = lanePoint(LANE.len, 0);
  FOUNTAIN_POS.blue.x = fb.x; FOUNTAIN_POS.blue.y = fb.y;
  FOUNTAIN_POS.red.x = fr.x; FOUNTAIN_POS.red.y = fr.y;
}
function lanePoint(s, d) {
  var dd = d || 0;
  return { x: LANE.x0 + LANE.ux * s + LANE.nx * dd,
           y: LANE.y0 + LANE.uy * s + LANE.ny * dd };
}
function toLaneCoord(x, y) {
  var dx = x - LANE.x0, dy = y - LANE.y0;
  return { s: dx * LANE.ux + dy * LANE.uy,
           d: dx * LANE.nx + dy * LANE.ny };
}
// 沿 s 軸方向：pushSign 推向敵方（藍 +1 / 紅 -1）、ownSign 撤回己方（藍 -1 / 紅 +1）
function teamPushSign(team) { return team === "blue" ? 1 : -1; }
function teamOwnSign(team) { return team === "blue" ? -1 : 1; }
// 安全線夾制：目標 s 不得越過 limitS 往敵方（ownSign>0 取 max、<0 取 min）
function clampSafeS(s, limitS, ownSign) {
  return ownSign > 0 ? Math.max(s, limitS) : Math.min(s, limitS);
}
var TEAM = {
  blue: { main: "#38bdf8", dark: "#1668b8", light: "#bfe6ff", name: "蒼藍" },
  red:  { main: "#fb7185", dark: "#be123c", light: "#ffd3da", name: "緋紅" },
  neutral: { main: "#60a5fa", dark: "#1d4ed8", light: "#dbeafe", name: "野怪" }
};
function enemyOf(t) { return t === "blue" ? "red" : "blue"; }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
function distXY(x1, y1, x2, y2) { var dx = x1 - x2, dy = y1 - y2; return Math.sqrt(dx * dx + dy * dy); }
function angDiff(a, b) { var d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
function fmtTime(s) { s = Math.max(0, Math.floor(s)); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); }
var DIFFS = {
  easy:   { label: "入門", hpMul: 1, adMul: 1, skillMul: 1, goldMul: 1,
            react: 0.75, reactMin: 0.65, reactMax: 0.85, comboDelay: 0.75,
            aimErr: 0.26, dodgeChance: 0.00, dashDodge: false, aaHesitate: 0.28,
            kiteChance: 0.25, retreatBonus: 0.10, execP: 0.15, execMe: 0.55, samusCharge: 0.45 },
  normal: { label: "標準", hpMul: 1, adMul: 1, skillMul: 1, goldMul: 1,
            react: 0.42, reactMin: 0.35, reactMax: 0.50, comboDelay: 0.42,
            aimErr: 0.15, dodgeChance: 0.30, dashDodge: true,  aaHesitate: 0.10,
            kiteChance: 0.55, retreatBonus: 0.03, execP: 0.22, execMe: 0.42, samusCharge: 0.75 },
  hard:   { label: "困難", hpMul: 1, adMul: 1, skillMul: 1, goldMul: 1,
            react: 0.22, reactMin: 0.18, reactMax: 0.26, comboDelay: 0.16,
            aimErr: 0.06, dodgeChance: 0.75, dashDodge: true,  aaHesitate: 0.00,
            kiteChance: 0.85, retreatBonus: 0.00, execP: 0.30, execMe: 0.32, samusCharge: 1.00 },
  expert: { label: "地獄", hpMul: 1, adMul: 1, skillMul: 1, goldMul: 1,
            react: 0.12, reactMin: 0.10, reactMax: 0.15, comboDelay: 0.05,
            aimErr: 0.025, dodgeChance: 0.94, dashDodge: true, aaHesitate: 0.00,
            kiteChance: 1.00, retreatBonus: -0.04, execP: 0.38, execMe: 0.24, samusCharge: 1.18 }
};

var KONG_MAX_HOLD = 2.4;
/* 任務二十九：薩姆斯 Q 移除 SAMUS_MAX_HOLD 自動發射——蓄滿 1.4s 後 ratio=1 待機，
   直到放開才射（無霸體/減傷，蓄滿移速 0.75x）；KONG_MAX_HOLD=2.4 專屬森喜鋼不變 */
/* 任務二十四：底部三鍵（回城吟唱 3.0s／恢復冷卻 45s 五秒回 10% 最大生命／
   瞬移冷卻 75s 距離 96px；恢復/瞬移冷卻受訓練 cdMul、不受裝備 CDR）；
   藍 buff 野怪重生 105 -> 70s（killUnit 寫 respawnAt、小地圖倒數自動同步） */
var RECALL_DUR = 3.0, RECOVERY_CD = 45, RECOVERY_DUR = 5.0, RECOVERY_RATIO = 0.15, RECOVERY_MP_RATIO = 0.15;
var FLICKER_CD = 75, FLICKER_DIST = 96;
var JUNGLE_INITIAL_SPAWN = 15;   // 任務五十三：開局 15 秒刷新全場 6 組野怪
var BUFF_RESPAWN = 65;           // 任務五十三：藍／紅 Buff 重生 65 秒
var SMALL_CAMP_RESPAWN = 42;     // 任務五十三：小野怪重生 42 秒
var BUFF_DURATION = 50;          // 任務五十三：藍／紅 Buff 持續 50 秒
var JUNGLE_LEASH_RANGE = 380;    // 任務五十三／v1.1-e：野怪拉脫半徑（適度放大避免輕微位移重置）
var JUNGLE_LEASH_GRACE = 1.1;    // v1.1-e：超出拉脫半徑後的緩衝秒數
var KILL_CREDIT_WINDOW = 7.0;    // v1.1-f：非英雄最後一擊時，近期敵方英雄造成傷害的擊殺歸屬窗口（秒）
var JUNGLE_LEASH_HEAL_RATE = 0.22; // 任務六十一：野怪拉脫回巢每秒回血比例調回 22%/s（0.15 -> 0.22）
var BLUE_BUFF_RESPAWN = BUFF_RESPAWN;
var TOWER_HP_OUTER = 4000, TOWER_HP_INNER = 3000, NEXUS_HP = 3600;
var TOWER_BASE_DMG = 142, TOWER_DMG_PER_MIN = 9.5;   // 任務四十八：防禦塔基礎傷害上修約 +35%（105->142，每分鐘成長 7->9.5）
var TOWER_HERO_HIT_CAP = TOWER_HP_OUTER / 8;   // 任務四十七/五十九：英雄對防禦塔/主堡單次總傷害上限為外塔血量 1/8（目前 4000/8 = 500；無兵線時同步 x0.10 = 50）
var TOWER_MINION_DMG_MUL = 0.56;   // 任務五十九：防禦塔對小兵傷害倍率（原寫死 1.3 -> 0.56，配合 3 兵波讓近戰兵多扛 2–3 下）
var TOWER_NO_MINION_MUL = 0.10;    // 任務五十九/六十二：無己方小兵時英雄打塔減傷與單次上限倍率維持 0.10（為有兵時 1/10）
var PASSIVE_GOLD_PER_SEC = 9.0;    // 任務六十二：被動金錢 7.5 -> 9.0/s（每秒整數發放 9 金）
var MINION_RAMP_START = 180;       // 任務六十二：小兵於 3 分鐘（180s）起每分鐘強化
var MINION_RAMP_HP_PER_MIN = 0.14; // 3 分鐘後每分鐘 +14% 血量（上限 2.4x）
var MINION_RAMP_AD_PER_MIN = 0.16; // 3 分鐘後每分鐘 +16% 攻擊（上限 2.5x）
var MINION_RAMP_STRUCT_PER_MIN = 0.20; // 3 分鐘後每分鐘對建築增傷 +20%（上限 2.4x）
var MINION_HP_SCALE_CAP = 2.4;
var MINION_AD_SCALE_CAP = 2.5;
var MINION_STRUCT_MUL_CAP = 2.4;
var FINALE_TIME = 300;             // 任務六十二：5 分鐘進入決戰時刻加速出兵（21s -> 15s）
var RESPAWN_BASE = 5;
var RESPAWN_PER_LV = 1.4;
var RESPAWN_TIME_RAMP_START = 180; // 3 分鐘後隨對局時間額外拉長復活時間
var RESPAWN_PER_MIN_AFTER = 1.8;
var RESPAWN_MAX = 42;
var ITEM_SELL_RATIO = 0.7;   // 任務五十一：裝備出售退還購買價比例（70%）
var PARTICLE_CAP_DESKTOP = 120, PARTICLE_CAP_PHONE = 75;
var LOCKSTEP_HZ = 30;                 // 任務五十八：幀同步邏輯頻率（實測不順可集中切回 20）
var LOCKSTEP_STEP_DT = 1 / LOCKSTEP_HZ;
var LOCKSTEP_INPUT_DELAY = 3;         // 任務五十八：3 幀 ≈ 100ms 輸入緩衝（20Hz 時可改 2）
var LOCKSTEP_CHECKSUM_INTERVAL = 60;  // 每 60 幀（2.0 秒）核對一次同步 checksum
var RENDER_TELEPORT_SNAP = 150;       // 視覺插值瞬移門檻：單幀位移 > 150px 直接對齊不插值
initLane(260, 1820, 3640, 260);   // 任務六十九：左下->右上斜向放大 30%，len≈3722.63、angle≈-24.78°

/* 任務五十三/六十九：斜向地圖 180° 點對稱野區配置（藍側 3 組＋紅側 180° 鏡像 3 組） */
var JUNGLE_CAMP_TYPES = {
  blue:  { label: "藍 Buff", icon: "🔵", r: 30, hp: 1350, hpPerMin: 55, hpPerRespawn: 200, ad: 38, adPerRespawn: 4, atkCd: 1.10, speed: 110, gold: 130, xp: 145, healPct: 0, healFlat: 240, respawn: BUFF_RESPAWN,       buff: "blue" },
  red:   { label: "紅 Buff", icon: "🔴", r: 30, hp: 1350, hpPerMin: 55, hpPerRespawn: 200, ad: 42, adPerRespawn: 4, atkCd: 1.05, speed: 112, gold: 130, xp: 145, healPct: 0, healFlat: 240, respawn: BUFF_RESPAWN,       buff: "red"  },
  small: { label: "小野怪",  icon: "🌿", r: 21, hp: 580,  hpPerMin: 26, hpPerRespawn: 85,  ad: 16, adPerRespawn: 2, atkCd: 1.15, speed: 105, gold: 75,  xp: 85,  healPct: 0, healFlat: 140, respawn: SMALL_CAMP_RESPAWN, buff: null   }
};
var JUNGLE_CAMPS = (function () {
  var defs = [
    { id: "blue_blue",  side: "blue", campType: "blue",  s: 1390, d: -455 },
    { id: "blue_small", side: "blue", campType: "small", s: 950,  d: -385 },
    { id: "blue_red",   side: "blue", campType: "red",   s: 1390, d: 455  }
  ];
  var list = [];
  defs.forEach(function (c) {
    var p1 = lanePoint(c.s, c.d);
    list.push({ id: c.id, side: c.side, campType: c.campType, s: c.s, d: c.d, x: p1.x, y: p1.y });
    var ms = LANE.len - c.s, md = -c.d;
    var p2 = lanePoint(ms, md);
    list.push({ id: c.id.replace("blue_", "red_"), side: "red", campType: c.campType, s: ms, d: md, x: p2.x, y: p2.y });
  });
  return list;
})();

// 任務六十六：技能分級硬直表（秒；施法後鎖定移動與普攻，0 表示幾乎無硬直或自有前搖/位移）
var SKILL_CAST_LOCKS = {
  "ranged:q": 0,    "ranged:w": 0.15, "ranged:e": 0,    "ranged:r": 0,
  "melee:q":  0.15, "melee:w":  0.08, "melee:e":  0,    "melee:r":  0,
  "mage:q":   0.14, "mage:w":   0.15, "mage:e":   0,    "mage:r":   0.28,
  "tank:q":   0.16, "tank:w":   0,    "tank:e":   0,    "tank:r":   0,
  "assassin:q": 0.14, "assassin:w": 0.16, "assassin:e": 0, "assassin:r": 0,
  "kong:q":   0,    "kong:w":   0,    "kong:e":   0,    "kong:r":   0,
  "peach:q":  0.14, "peach:w":  0,    "peach:e":  0,    "peach:r":  0,
  "samus:q":  0.15, "samus:w":  0,    "samus:e":  0.14, "samus:r":  0.25,
  "fox:q":    0,    "fox:w":    0,    "fox:e":    0,    "fox:r":    0.28,
  "sheik:q":  0.12, "sheik:w":  0,    "sheik:e":  0.15, "sheik:r":  0.25
};

// v1.1-k：普攻硬直／後搖（秒；前後期一致固定 0.175s，技能與瞬移可取消後搖）
var ATK_LOCK_BASE = 0.175;
var ATK_LOCK_MIN = 0.175;
var ATK_LOCK_MAX = 0.175;
function calcAttackLock(atkSpd) {
  var cd = 1 / Math.max(0.4, atkSpd || 1);
  return Math.min(ATK_LOCK_BASE, cd * 0.72);
}

// v1.1-k：無方向輸入普攻自動追擊參數（純確定性，不影響 PRNG）
var ATK_CHASE_EXTRA = 180;     // 射程外延伸觸發追擊半徑（attackRange + 180px）
var ATK_CHASE_LEASH = 270;     // 追擊中目標最大拉開容許距離（attackRange + 270px）
var ATK_CHASE_MAX_DUR = 1.8;   // 單次點擊普攻最長追擊秒數（按住普攻時刷新）
