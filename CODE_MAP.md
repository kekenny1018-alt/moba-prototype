# CODE_MAP — 1v1 類 MOBA 網頁遊戲原型

> 基準：`v1.0.0`（`?v=71`、`dev` 分支起點 `d13058a`）。修改前先查此索引再用搜尋局部讀取，避免整檔重讀。

## 一句話架構
純 HTML5 Canvas + 原生 JS 的 1v1 斜向單線推塔（`3900×2080`、10 英雄、35 大裝＋13 散件、180° 對稱野區、30Hz PeerJS Lockstep 幀同步）；雙 remote：`origin`（正式站 `main`）／`test`（測試站 `dev:main`），平時於 `dev` 分支開發。

## 檔案載入順序與職責總覽
| 檔案 | 行數 | 職責 |
|---|---:|---|
| `index.html` | 518 | 頁面結構、HUD／大廳／選角／商店／訓練場 DOM、資源 `?v=71` |
| `assets/css/style.css` | 1932 | 全版面樣式、`layout-phone`／`layout-tablet` 獨立排版、直向旋轉與安全區 |
| `assets/js/config.js` | 184 | 全域常數、`WORLD`/`LANE` 幾何、塔／野區／兵線／Lockstep 參數、硬直表 |
| `assets/js/data.js` | 300 | 靜態資料：`ITEMS`、`REC_ORDER`、`ARCHETYPES`、技能標籤、AI 點技序 |
| `assets/js/state.js` | 672 | 全域狀態 `G`、裝備買賣合成、技能點、確定性亂數、英雄／建築／野怪生成 |
| `assets/js/combat.js` | 3798 | 傷害／控制／被動、普攻與智慧瞄準、全英雄施法、彈體／AOE／塔／泉水／野怪 |
| `assets/js/ai.js` | 926 | 小兵 AI、AI 買裝與點技、防禦塔威脅／技能預警閃避、英雄 AI 決策機 |
| `assets/js/render.js` | 3327 | 離屏地圖快取、鏡頭、血條／徽章、頭像與旋轉配件、技能特效、瞄準指示、小地圖 |
| `assets/js/net.js` | 701 | PeerJS 房主制連線、30Hz Lockstep 輸入緩衝與 checksum、60 秒盲選協定 |
| `assets/js/ui.js` | 3288 | 輸入／拖曳瞄準／浮動搖桿、HUD／商店／三頁大廳、主迴圈／`resize`、`MOBA_DEBUG` |

## 各 JS 檔關鍵區塊與行號速查

### `assets/js/config.js` (184)
- `WORLD` / `xpToNext` / `TOWER_RANGE` / `NEXUS_RANGE` / `structureRange`: L8–27
- `FOUNTAIN_R` / `FOUNTAIN_POS` / `LANE` / `initLane` / `lanePoint` / `toLaneCoord`: L30–75
- `enemyOf` / `clamp` / `dist` / `distXY` / `angDiff` / `fmtTime`: L81–86
- `DIFFS`（入門/標準/困難/地獄四檔 AI 參數）: L87–104
- 三鍵／野區／防禦塔／兵線／Lockstep 常數: L112–147
- `JUNGLE_CAMP_TYPES` / `JUNGLE_CAMPS`（180° 點對稱 6 組）: L150–170
- `SKILL_CAST_LOCKS`（技能分級施法後搖表）: L173–184

### `assets/js/data.js` (300)
- `ITEMS`（13 散件＋35 大裝）: L15–73
- `REC_ORDER`（全 10 英雄推薦出裝，首件統一鞋）: L74–87
- `ARCHETYPES`（10 英雄屬性／被動／QWER 定義，全數 `basicType: "phys"`）: L89–273
- `skillDef` / `AI_SKILL_ORDER` / `isMeleeLike` / `isRangedLike` / `SKILL_TAGS`: L274–300

### `assets/js/state.js` (672)
- 裝備買賣與推薦：`getItemPurchaseInfo` L10、`recalcHeroItems` L34、`purchaseItem` L61、`sellItemPrice` L73、`sellItem` L77、`recommendedItems` L91
- 技能點與倍率：`skillRankOf` L187、`canLevelSkill` L188、`levelUpSkill` L197、`skillRankMul` L213、`skillBaseCd` L217
- 確定性亂數與狀態：`G` L231、`initGameRng` L232、`nextRand` L237、`newGameState` L245
- 英雄屬性：`makeHero` L266、`heroStats` L363、`refreshHero` L442、`basicDamageOf` L455、`enemyUnitsOf` L459、`hasSuperArmor` L467、`resetPassiveState` L470
- 世界／建築／經濟／出兵：`makeStructure` L501、`makeMonster` L514、`setupWorld` L535、`nexusOf`/`towersOf`/`structureInvulnerable`/`frontStructure` L565–581、`gainGold`/`gainXp` L582–609、`spawnWave` L610、`setLevel` L659

### `assets/js/combat.js` (3798)
- 控場／減傷／裝備被動工具: L6–117（`effectiveReduction` L34、`applySlow` L66、`applyStun` L82、`applySleep` L94）
- 英雄被動輔助（莉安格/薩姆斯/火狐/希克/碧姬）: L118–401
- 回血／護盾／殘影／粒子／浮字: L402–465
- 底部三鍵：`castRecall` L475、`castRecovery` L487、`computeFlickerTarget` L508、`castFlicker` L515
- 核心結算：`damage` L558–969、`killUnit` L970–1148
- 建築與野怪：`nearestEnemyUnit` L1149、`moveToward` L1163、`towerStackMul` L1177、`updateTower` L1186、`updateFountains` L1245、`updateMonster` L1267
- 普攻與索敵：`pickAttackTarget` L1325、`knockbackUnit` L1371、`basicAttack` L1399–1569
- 智慧瞄準與蓄力：`smartSkillAim` L1572、`kongStartCharge`/`kongReleaseCharge` L1693–1738、`samusStartCharge`/`samusReleaseCharge` L1749–1813
- 施法與更新：`applyCastLock` L1814、`yoneEReturn` L1820、`castSkill` L1850–2428、`peachCompleteR` L2483、`updatePickups` L2514、`updateProjectiles` L2536、`updateAoes` L2954、`updateHeroCommon` L3008、`separateUnits` L3768

### `assets/js/ai.js` (926)
- `aiSpendSkillPoints` L4、`updateMinion` L16–88、`aiBuy` L89–105
- `getEnemyTowerThreat` L111、`pickAiEnemyHero` L142、`findEnemyWarningThreat` L152
- `updateAI`（四檔難度行為、推塔優先、順路打野、閃避預警、放招）: L195–926

### `assets/js/render.js` (3327)
- 鏡頭與基礎 UI 繪製：`updateCamera` L4、`hpBarColor` L68、`drawBar` L77、`drawHeroHpTicks` L107、`drawLevelHexBadge` L134
- 離屏地圖快取：`MAP_CACHE` L175、`ensureMapCache` L186、`drawMapStatic` L212、`drawMapDynamic` L390、`drawMap` L413
- 單位繪製：`drawStructure` L441、`drawUnitStatus` L598、`drawMinion` L631、`drawMonster` L699
- 頭像與配件：`HERO_PROPS_CONFIG` L840、`bakeOffscreenImage` L860、`getHeroSprite`/`getPropSprite` L896–925、`getSamusMuzzleWorld` L996、`getFoxMuzzleWorld` L1005、`drawHeroProp` L1014、`drawHeroToken` L1044、`drawHeroVectorBody` L1132、`drawHeroPreviewCanvas` L1593、`drawHero` L1659
- 預警／瞄準／主繪製：`drawKongTelegraphs` L2034、`drawAttackRange` L2179、`drawAimIndicator` L2197、`applyRenderInterp` L2393、`render` L2426、`drawMinimap` L3248

### `assets/js/net.js` (701)
- `window.NET`（連線狀態/房間/Lockstep）: L7–53
- Lockstep 工具：`resetLockstep` L133、`queueEvent` L263、`commitLocalTurn` L279、`consumeTurn` L329、`verifyChecksum` L345、`recordLocalChecksum` L362
- 封包與連線：`handleData` L368、`bindHostConnection` L465、`createRoom` L496、`joinRoom` L574、`leaveRoom` L645
- 60 秒盲選協定：`setLocalPick` L656、`enterBlindPick` L662、`lockBlindPick` L678、`triggerPickTimeout` L695、`startOnlineMatch` L701

### `assets/js/ui.js` (3288)
- 版面／音效／訊息：`layoutModeFor` L21、`applyLayoutMode` L26、`beep`/`sfx` L50–76、`announce`/`toast`/`feed` L79–107、`enqueueKillBanner` L116
- HUD／冷卻／三鍵：`applyCdVisual` L158、`updateSkillRankUI` L228、`playerUtil` L404、`updateUtilBar` L485、`updateStatusBar` L514、`updateNetHudBadge` L575、`updateRespawnBar` L596、`updateHUD` L631、`renderQuickRec` L671、`buyQuick` L701
- 瞄準與搖桿：`playerAim` L732、`defaultAim` L739、`aimFromDrag` L772、`startAim` L818、`updateAimDrag` L917、`endAim` L950、`isInShopSafeZone` L1109、`initFloatingJoystickEvents` L1125
- 三頁大廳／選角／生命週期：`showMenuView` L1482、`openHeroSelect` L1494、`renderHeroSelect` L1687、`startGame` L1812、`startOnlineGame` L1844、`restartGame`/`toMenu`/`openPause`/`endGame` L1891–1980
- 商店與訓練場：`renderShopDetail` L2083、`renderShop` L2310、`sellPlayerItem` L2350、`buyItem` L2376、`openShop`/`closeShop` L2408–2437、`trainAction` L2497
- 主迴圈與 Lockstep 步進：`updatePlayer` L2615、`stepHeroByTurn` L2634、`computeLockstepChecksum` L2735、`updateLockstepTick` L2758、`emitLocalLockstepTurn` L2788、`stepOnlineLockstep` L2812、`update` L2851、`updateFx` L2890、`resize` L2913、`scheduleResize` L2962、`loop` L2990
- 連線房間 UI 與除錯：`startPickCountdown` L3025、`renderOnlineRoom` L3046、`window.MOBA_DEBUG` L3165

## 新功能與模組拆分原則
- 後續較大的新模組（如史詩野怪、草叢、視野系統、配對房間／觀戰、5v5 多路地圖）**優先獨立成新 JS 檔**（在 `index.html` 按依賴順序載入），不要繼續往 `combat.js`、`render.js`、`ui.js` 無限堆疊。
- 新增單位／狀態／護盾／鎖定邏輯時維持以陣營／單位陣列操作，保留未來擴充 5v5 的彈性。
