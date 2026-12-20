# GranBoard 機台化規劃（樹莓派 + 大螢幕觸控）

> **目前狀態（2026-12-20）**：主機確定用 **Pi 3B**；畫面層是無 build 的靜態網頁（Next.js 已移除），
> 另外支援瀏覽器藍牙直連與 GitHub Pages 測試站。下方是最初的規劃，保留做紀錄；
> 和現況不同的地方以文末「補充」段落與 [README](../README.md) 為準。
> 里程碑現況：M1 橋接、M2 可玩版、M3 排隊與吹氣球、M4 Cricket 與戰績排行榜已完成軟體部分；
> M0（Lite 編碼實測，#6）與 Pi 3B 實機驗證（#7）待硬體；LED 燈條、NFC、觀戰螢幕未做。

目標：用 GranBoard Lite（待確認）+ 樹莓派，做出鳳凰 / DARTSLIVE 機台式體驗：
大螢幕觸控選單、多人排隊輪流、派對遊戲（吹氣球等）、音效燈光、戰績保存。
玩法機制致敬，不抄 DARTSLIVE / 鳳凰的名稱、美術與音樂資產。

基礎：已 fork sobassy/gran-app（MIT）→ weiting-tw/gran-app。
該 repo 只有 WebBLE 讀取層（82 格訊號對照表）與選單骨架，遊戲頁為佔位，
價值在於 BLE 協定對照表可直接搬用。

## 架構（關鍵決策）

不用 Web Bluetooth（Pi Chromium 支援不穩、開機需手動配對）。改為三層：

1. BLE 橋接服務（Pi 常駐，Python bleak）
   - 開機自動掃描連接鏢板（service UUID 442f1570-8a00-9a28-cbe1-e1d4212d53eb）
   - 斷線自動重連；解析 82 格訊號 → 事件 {segment, section, type, value}
   - WebSocket 推事件給畫面層；同時提供模擬注入 API（無鏢板開發/測試）
2. 遊戲引擎（純邏輯狀態機，與畫面解耦，可單元測試）
   - 共用：玩家/隊伍、回合（三鏢）、拔鏢等待、Miss/Undo、換人（鏢板 RESET 鍵或觸控）
   - 每個遊戲一個 reducer：01、Cricket、Count-Up、吹氣球、排隊派對遊戲
3. 畫面層（Chromium kiosk 全螢幕，本機網頁，Next.js 沿用 fork）
   - 待機吸引畫面（attract mode）→ 觸控選遊戲/人數/玩家 → 對戰畫面 → 結算
   - 大字比分、當前玩家高亮、下一位預告；第二 HDMI 可做觀戰螢幕（比分+排隊名單）
4. 周邊（機台感來源，分期加）
   - 音效（得分/換人/勝負）、LED 燈條（得分閃爍、當前玩家顏色）
   - 攝影機玩家頭像、NFC 卡刷身分、SQLite 存戰績與排行榜
5. 系統：systemd 開機自啟橋接+網頁+kiosk；唯讀/overlay 檔案系統防斷電損壞

## 硬體清單（待確認手邊已有）

- GranBoard Lite（已有，型號待確認；無 LED、無靜音段，靠外加燈條補）
- 樹莓派：建議 Pi 5 4GB 以上（Pi 4 亦可，動畫需降規）；官方 27W 電源
- 觸控螢幕 27–32 吋（HDMI + USB 觸控）或電視+觸控框；壁掛/立架
- 喇叭（USB 或 3.5mm）、LED 燈條（WS2812B，Pi GPIO/SPI 驅動）
- 選配：USB 攝影機、NFC 讀卡機（PN532）、第二螢幕

## 遊戲清單（分期）

- 第一期（核心）：Count-Up、501（bust/checkout 提示）、2–4 人輪流
- 第二期（派對）：吹氣球（打中指定區灌氣、BULL 爆破類機制自訂）、
  隨機目標搶分、排隊模式（多人登記、輸家下場、勝者續打、下一位自動上場）
- 第三期：Cricket、Around the Clock、戰績/排行榜/NFC 玩家卡、觀戰螢幕

## 里程碑

- M0 協定驗證：Lite 連 dart.pochenlin.dev 或手機 Chrome，丟鏢確認區塊顯示正確
  （若編碼不同，需在 Pi/手機上抓原始訊號重建對照表，工期 +半天）
- M1 橋接服務：Pi 上 bleak 連鏢板、WebSocket 事件、模擬注入、斷線重連
- M2 可玩版：kiosk 畫面 + Count-Up/501 + 2–4 人 + Miss/Undo/換人 + 基本音效
- M3 機台感：待機畫面、結算動畫、LED 燈條、排隊模式、吹氣球
- M4 完整版：Cricket、戰績保存、排行榜、NFC/攝影機、觀戰螢幕、開機自啟調校

## 風險與注意

- Lite 訊號編碼未實測（M0 先驗證，再投入開發）
- 脫靶/彈鏢鏢板不回報：必須有觸控 Miss 與 Undo，且回合切換設計要順手
- BLE 同時只能連一個裝置：官方 App 連著時 Pi 連不上，使用流程需切換
- Pi 觸控螢幕選購注意 Linux 免驅動（USB HID 觸控）
- 遊戲名稱/美術/音樂自製，避免 DARTSLIVE/鳳凰資產侵權

## 待 Weiting 決定

1. 鏢板確切型號（Lite？）與 M0 驗證結果
2. 樹莓派型號（已有？Pi 4/5？記憶體？）
3. 螢幕尺寸與安裝方式（壁掛/立架、放哪個空間）
4. 第一期遊戲是否就 Count-Up + 501，或想先做派對遊戲

## 補充（2026-12-19 查價後）：Pi 現在很貴，先別急著買

- Pi 5 官方美元定價已因記憶體短缺多次調漲（2026-12-10 查核）：
  1GB US$45 / 2GB US$77.50 / **4GB US$110**（上市 US$60）/ 8GB US$175。
  台灣通路含稅運費只會更高。原本規劃寫「Pi 5 4GB 建議」，
  若手邊沒有現成的 Pi，新買 4GB 的性價比已經不好。
- 替代路線（依手邊已有硬體選，軟體架構不變）：
  1. **已有 Pi 4/5**：直接用，2GB 版跑 kiosk 需降動畫、關多餘服務，4GB 舒服。
  2. **ESP32 橋接 + 現有顯示裝置**：BLE 橋接改跑 ESP32（你 Beyblade 計分器
     已有 ESP32-S3 經驗），WebSocket 推事件；畫面用現有電視/螢幕 +
     平板或手機當觸控控制器。成本最低，但少了「一台機台」的整合感，
     且 ESP32 同時 BLE + Wi-Fi 推事件要實測穩定度。
  3. **二手迷你主機 / N100 小主機**：同價位效能與記憶體通常勝 Pi 5 4GB，
     Chromium kiosk 更順；缺點是體積、功耗、GPIO 燈條要改 USB 控制。
- 結論：M0 協定驗證不需要 Pi，先驗證 Lite 編碼；
  主機選型等確認手邊 Pi 型號（或沒有）再決定，不要先買。

## 補充（2026-12-19）：主機確認 Pi 3B，架構降規

- Weiting 確認手邊是 Raspberry Pi 3B（1GB RAM、Cortex-A53、藍牙 4.1 BLE）。
  不用買新 Pi，照原規劃走，但軟體要為 1GB RAM 設計：
  - 畫面層不用 Next.js server，改靜態匯出（static export）或輕量前端，
    Pi 上只跑靜態檔伺服器 + BLE 橋接 + Chromium kiosk
  - 動畫以 CSS transform/opacity 為主，避免大量 canvas 粒子與高解析影片；
    解析度 1080p 可跑，複雜畫面降 720p
  - Chromium 開 kiosk + 關閉不必要服務，swap 適度開啟防 OOM
  - LED 燈條走 GPIO/SPI、音效走 ALSA，負擔都低
- 若之後覺得畫面不夠順，升級路徑是換主機不換軟體（架構不變）。
- 遊戲企劃另見 game-design.md：六大類 30 款構想、優先 10 款 GDD、
  統一 Game Engine 架構（依 Weiting 提供的企劃 prompt 製作）。
