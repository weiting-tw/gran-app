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
| 吹氣球 Balloon Pop | ARCADE | M3 | 未開始 |
| 排隊擂台 Queue King | PARTY | M3 | 未開始 |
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
