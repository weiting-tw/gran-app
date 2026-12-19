# 遊戲類型對齊檢查表

目的：把企劃的遊戲類型放進 repo，逐項檢查實作是否對齊企劃。
企劃全文見 [game-design.md](game-design.md)，專案規劃見 [plan.md](plan.md)。

## 分類對照

上游 repo 原選單分類（app/page.tsx，已隨 Next.js 模板移除）與企劃六大類的對應：

| 上游選單 | 企劃分類 | 說明 |
|---|---|---|
| 01 | CLASSIC | 301/501 |
| Cricket | CLASSIC | Cricket |
| Practice | SKILL | 練習/技巧挑戰 |
| Party | PARTY + ARCADE | 派對與街機娛樂 |
| Match | BATTLE | 對戰競技 |
| AI | （企劃外） | 電腦對手，後期評估 |
| β-BETA | CUSTOM | 自訂規則實驗區 |

新架構（Pi 3B 靜態前端）選單直接採企劃六大類：
CLASSIC / BATTLE / ARCADE / PARTY / SKILL / CUSTOM。

## 優先 10 款實作對齊狀態

| 遊戲 | 分類 | 階段 | 狀態 |
|---|---|---|---|
| Count Up | CLASSIC | M2 MVP | 已對齊（待實機） |
| 501（301/501/701） | CLASSIC | M2 MVP | 已對齊（待實機） |
| 吹氣球 Balloon Pop | ARCADE | M3 | 已實作（待實機） |
| 排隊擂台 Queue King | PARTY | M3 | 已實作（待實機） |
| Cricket | CLASSIC | M3.5 | 未開始 |
| Random 3 | SKILL | M3.5 | 未開始 |
| Target Rush | ARCADE | M4 | 未開始 |
| Hot Potato | PARTY | M4 | 未開始 |
| Steal | BATTLE | M4 | 未開始 |
| Chaos | PARTY | M4 | 未開始 |

## 每款遊戲完成定義（對齊檢查）

- [ ] 規則與 game-design.md 的 GDD 一致（人數、回合、計分、勝敗、結束條件）
- [ ] Miss / Undo / 換人（觸控 + 鏢板 RESET 鍵）可用
- [ ] 模擬注入可完整跑完一局，單元測試覆蓋計分與勝敗
- [ ] Pi 3B 720p 畫面流暢，動畫只用 CSS transform/opacity
- [ ] 斷線凍結不丟分，重連後可繼續

## 逐款對齊紀錄

### Count Up / 301・501・701

- [x] 規則與 GDD 一致：Count Up 1–6 人、4/8 回合、平手加賽一回合後比最高單鏢；01 系列 1–4 人、Straight/Double Out、bust 回滾、15 回合上限
- [x] Miss / Undo / 換人可用；未投滿 3 鏢按換人（觸控或鏢板 RESET）需再按一次確認，未投的補 Miss
- [x] 模擬注入可完整跑完一局；單元測試覆蓋計分、bust、勝敗、平手決勝；Playwright 畫面測試跑完整局
- [ ] Pi 3B 720p 畫面流暢（待實機；動畫只用 transform/opacity）
- [x] 斷線凍結不丟分：每次輸入存本機（設定 + 事件歷史），重新整理或 kiosk 當掉後主選單可「繼續上一局」；鏢板斷線時畫面凍結提示，重連自動繼續（待實機驗證 BLE 斷線）

### 吹氣球 Balloon Pop

- [x] 規則與 GDD-4 一致：2–4 人、初始 10 目標 100、每回合換灌氣區（全員相同、不連續重複）、指定區 +10/+20/+30、其他區加個位數、BULL −25 / DBULL −50 選對手、≤0 爆破淘汰、三鏢全中大灌氣 +10、12 回合上限比大小
- [x] Miss / Undo / 換人可用；Undo 可退回爆破與選人；攻擊選人 10 秒沒選自動打最大氣球
- [x] 單元測試覆蓋灌氣、大灌氣、吹滿獲勝、攻擊選人、爆破跳過、回合上限；隨機以 seed 產生，Undo / 繼續上一局重播結果一致
- [ ] Pi 3B 720p 畫面流暢（待實機；氣球用 transform scale）
- [x] 斷線凍結不丟分（共用機制）
- [ ] 美術待補：爆破碎片動畫、鏢盤示意圖高亮灌氣區（目前以大字標示）

### 排隊擂台 Queue King

- [x] 規則與 GDD-5 一致：至少 3 人登記、前兩位上場、勝者留場輸家排隊尾、平手算挑戰者勝、連勝 3 場擂主王冠、連勝 5 場強制下場進名人堂、可隨時登記與移除
- [x] 內嵌遊戲：Count Up 4 回合或 301，擂台層只接收勝負；結算頁顯示下一場，8 秒後自動開始（可按「下一場」跳過）；結束擂台顯示總戰績
- [x] 單元測試覆蓋輪替、平手、王冠、名人堂、加入與離開；Playwright 跑完一場對決
- [ ] Pi 3B 720p 畫面流暢（待實機）
- [x] 斷線凍結不丟分：擂台名單另存本機，對決中的局走共用的「繼續上一局」
- [ ] 待補：玩家頭像色選擇、觀戰螢幕（第二 HDMI，M4 之後）
