# GranBoard 機台 MVP — Count Up + 501

GranBoard Lite（待實測）+ Raspberry Pi 3B（1GB）+ 大螢幕觸控。
規劃見 `../plan.md`，遊戲 GDD 與引擎架構見 `../game-design.md`。

## 架構

```
GranBoard 鏢板 ──BLE──► bridge/bridge.py（bleak，斷線自動重連）
                          │ WebSocket ws://<host>:8765  JSON 事件
                          ▼
                       web/ 靜態前端（Chromium kiosk）
                          ├─ web/engine.js  純函式 reducer（Count Up / 501）
                          └─ web/app.js     畫面渲染 + 模擬鏢盤 + 音效
tests/engine.test.mjs    Node 單元測試
```

- 引擎與 UI 分離：所有狀態轉換由事件驅動（hit / miss / undo / changePlayer），
  Undo 以事件歷史 replay 重算，可跨回合。
- 前端無框架、無 build step，720p 基準、大字、觸控大按鈕、
  動畫只用 CSS transform/opacity，Pi 3B 可跑。
- 訊號對照表移植自 sobassy/gran-app（MIT）。

## 遊戲

- **Count Up**：8 回合累分（1–4 人），TON/180 慶祝，平手加賽一回合。
- **501**：倒扣，bust（扣過頭/剩 1/Double Out 未以 Double 結尾）整回合回滾，
  checkout 路線提示（≤170），15 回合上限防無限局，Straight/Double Out 可選。
- 共通：Miss / Undo / 換人觸控按鈕，鏢板 RESET 鍵 = 換人，
  回合結束顯示拔鏢提示，按換人進下一位。

## 一般電腦模擬測試（無鏢板）

```bash
cd mvp
python3 -m http.server 8000 -d web          # 終端機 1：靜態頁面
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
yarn lint && yarn typecheck && yarn test && yarn build

# 橋接服務
cd mvp/bridge
pip install -r requirements.txt -r requirements-dev.txt
ruff check . && pytest
```

## Pi 3B 部署

```bash
# 1. 橋接（詳見 bridge/README.md）
sudo apt install -y python3-pip bluetooth bluez chromium-browser
cd ~/granboard-arcade/mvp/bridge
pip3 install --break-system-packages -r requirements.txt
sudo cp granboard-bridge.service /etc/systemd/system/
sudo systemctl enable --now granboard-bridge

# 2. 靜態頁面（任一方式；範例用 python）
cd ~/granboard-arcade/mvp/web && python3 -m http.server 8000 &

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
- Count Up 平手加賽為「加賽到分出勝負」，未實作 GDD 的最高單鏢決勝。
