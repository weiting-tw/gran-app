# GranBoard Arcade

用 GranBoard 藍牙飛鏢板 + Raspberry Pi 3B + 大螢幕觸控，做出機台式的飛鏢遊戲：
大字比分、多人輪流、派對與街機玩法。玩法機制致敬機台體驗，名稱、美術與音樂皆自製。

- 規劃與里程碑：[docs/plan.md](docs/plan.md)
- 遊戲企劃與統一引擎架構：[docs/game-design.md](docs/game-design.md)
- 實作對齊檢查表：[docs/alignment-checklist.md](docs/alignment-checklist.md)
- 開發輔助 skills：[docs/skills.md](docs/skills.md)

目前可玩（優先 10 款全部）：Count Up、301/501/701、Cricket、吹氣球、排隊擂台、Random 3、Target Rush、Hot Potato、Steal、Chaos；附戰績保存與排行榜。各款對齊狀態見對齊檢查表。

## 架構

```
GranBoard 鏢板 ──BLE──► bridge/bridge.py（bleak，斷線自動重連）
                          │ WebSocket ws://<host>:8765  JSON 事件
                          ▼
                       web/ 靜態前端（Chromium kiosk，無 build step）
                          ├─ web/engine/core.js   回合管理（3 鏢、換人、回合、淘汰跳過、Undo replay、結束）
                          ├─ web/engine/*.js      鏢區、checkout 提示、JSDoc 型別
                          ├─ web/games/*.js       每款遊戲一個 GameDefinition（規則 + 畫面字串）
                          ├─ web/engine.js        入口：匯出核心並註冊所有遊戲
                          └─ web/app.js           畫面渲染 + 模擬鏢盤 + 音效
tests/                   引擎單元測試（node --test）
e2e/                     畫面煙霧測試（Playwright，模擬鏢盤）
bridge/tests/            橋接測試（pytest）
```

- 引擎與 UI 分離：所有狀態轉換由事件驅動（hit / miss / undo / changePlayer / selectTarget / choice），
  Undo 以事件歷史 replay 重算，可跨回合。
- 前端無框架、無 build step，720p 基準、大字、觸控大按鈕、
  動畫只用 CSS transform/opacity，Pi 3B 可跑。型別用 JSDoc，CI 以 `tsc --checkJs` strict 檢查。
- 訊號對照表移植自 sobassy/gran-app（MIT）。

### 新增一款遊戲

1. 在 `web/games/` 新增檔案，`registerGame({...})` 實作 `GameDefinition`（見 `web/engine/types.js`）：
   `init`、`onDart`，需要時加 `onTurnStart` / `onTurnEnd` / `onRoundEnd` / `onEvent`，以及 `ranking`、`view`。
   回合推進、換人、Undo、淘汰跳過都由核心處理，遊戲不用重寫。
2. 在 `web/engine.js` import 該檔。
3. 在 `tests/` 用事件序列寫單元測試（`tests/helpers.mjs` 有 `hit` / `turn` / `play`）。

## 遊戲

- **Count Up**：4/8 回合累分（1–6 人），TON/180 慶祝，平手加賽一回合、仍平手比最高單鏢。
- **301/501/701**：倒扣（1–4 人），bust（扣過頭；Double Out 另含剩 1、未以 Double 結尾）整回合回滾，
  checkout 路線提示（≤170），15 回合上限防無限局，Straight/Double Out 可選。
- **Cricket**：15–20 與 BULL 開格、溢出得分、封鎖（2–4 人）。
- **吹氣球**：灌氣到 100，BULL 放對手的氣（2–4 人）。
- **排隊擂台**：多人排隊、勝者續打，內嵌 Count Up 4 回合或 301（3 人以上）。
- **Random 3**：每回合 3 個目標依序打（1–4 人）。
- **Target Rush**：每鏢一個目標、連擊加分（1–4 人）。
- **Hot Potato**：打中指定區傳炸彈，倒數歸零出局（3–6 人）。
- **Steal**：Double / Triple 偷首富的分（2–4 人）。
- **Chaos**：每回合一張規則卡（2–6 人）。
- 共通：Miss / Undo / 換人觸控按鈕，鏢板 RESET 鍵 = 換人（未投滿 3 鏢要再按一次確認），
  回合結束顯示拔鏢提示，按換人進下一位；重新整理或當機後可「繼續上一局」；
  每局成績存本機並同步到橋接的 SQLite，主選單有排行榜。

## 一般電腦模擬測試（無鏢板）

```bash
yarn dev                                     # 終端機 1：靜態頁面（= python3 -m http.server 8000 --bind 127.0.0.1 -d web）
pip install websockets                       # 終端機 2（只需模擬時）
python3 bridge/bridge.py --simulate          # stdin 輸入 T20 / BULL / RESET 注入
# 瀏覽器開 http://localhost:8000
```

不跑橋接也可以玩：頁面內建模擬鏢盤（右上可開關），點區塊直接注入命中。
橋接未連線時頁首會顯示「橋接未連線（模擬模式可用）」。

單元測試與檢查（CI 在每個 PR 上都會跑同一套）：

```bash
# repo 根目錄
yarn install --frozen-lockfile
yarn lint && yarn typecheck && yarn test
npx playwright install chromium && yarn e2e   # 畫面煙霧測試

# 橋接服務
cd bridge
pip install -r requirements.txt -r requirements-dev.txt
ruff check . && pytest
```

## Pi 3B 部署

```bash
# 1. 橋接（詳見 bridge/README.md）
sudo apt install -y python3-pip bluetooth bluez chromium-browser
cd ~/gran-app/bridge
pip3 install --break-system-packages -r requirements.txt
sudo cp granboard-bridge.service /etc/systemd/system/
sudo systemctl enable --now granboard-bridge

# 2. 靜態頁面（任一方式；範例用 python）
cd ~/gran-app/web && python3 -m http.server 8000 --bind 127.0.0.1 &

# 3. Chromium kiosk
chromium-browser --kiosk --noerrdialogs --disable-infobars \
  --disable-session-crashed-bubble --autoplay-policy=no-user-gesture-required \
  http://localhost:8000
```

開機自啟 kiosk 可放進 `~/.config/autostart/` 或 systemd user service；
1GB RAM 建議關閉不必要服務、適度開啟 swap，畫面卡頓時降 720p。

## 已知限制 / 風險

- **GranBoard Lite 訊號編碼未實測（M0）**：對照表來自 gran-app，
  若 Lite 編碼不同，橋接會 log `unknown signal: <raw>` 並送出 unknown 事件，
  屆時依 log 重建對照表即可，前端與引擎不用改。
- BLE 同時只能連一個裝置：官方 App 連著時 Pi 連不上。
- 脫靶/彈鏢鏢板不回報，需觸控 Miss；誤判用 Undo 修正。
- 尚未做：戰績保存/排行榜、LED 燈條、排隊模式、吹氣球（M3 之後）。

## 來源與授權

本專案 fork 自 [sobassy/gran-app](https://github.com/sobassy/gran-app)（MIT），
沿用其 GranBoard BLE 訊號對照表（現於 `bridge/segments.py`）；
原 Next.js + WebBLE 介面已移除，見 git 歷史。授權見 [LICENSE](LICENSE)。
