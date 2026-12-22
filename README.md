# GranBoard Arcade

用 GranBoard 藍牙飛鏢板 + Raspberry Pi 3B + 大螢幕觸控，做出機台式的飛鏢遊戲：
大字比分、多人輪流、派對與街機玩法。玩法機制致敬機台體驗，名稱、美術與音樂皆自製。

- 規劃與里程碑：[docs/plan.md](docs/plan.md)
- 遊戲企劃與統一引擎架構：[docs/game-design.md](docs/game-design.md)
- 實作對齊檢查表：[docs/alignment-checklist.md](docs/alignment-checklist.md)
- 開發輔助 skills：[docs/skills.md](docs/skills.md)

目前可玩（優先 10 款全部）：Count Up、301/501/701、Cricket、吹氣球、排隊擂台、Random 3、Target Rush、Hot Potato、Steal、Chaos；附戰績保存與排行榜。各款對齊狀態見對齊檢查表。

## 連鏢板的三種方式

頁首「⚙ 連線設定」（或點左邊的連線狀態）可以切換，選擇會記在這台裝置上：

| 方式 | 適合 | 需要 |
| --- | --- | --- |
| 藍牙直連 | 電腦、Android 手機或平板直接玩 | Chrome 或 Edge，網址要是 https 或 localhost（iPhone / iPad 不支援 Web Bluetooth） |
| Pi 橋接 | Pi 3B 機台（kiosk 開 `http://localhost:8000` 時預設） | `bridge/bridge.py` 在跑 |
| 只用模擬鏢盤 | 沒有鏢板時測試 | 無 |

- 測試站（GitHub Pages）：<https://weiting-tw.github.io/gran-app/>，`develop` 每次更新自動部署；
  在 https 網頁上請用藍牙直連（瀏覽器不讓 https 網頁連 `ws://` 的橋接）。
- 指定橋接位址：網址加 `?bridge=ws://192.168.1.20:8765`，或在連線設定裡填。
  從別台裝置連 Pi 的橋接時，橋接預設只接受 Pi 本機的 kiosk，要在 Pi 上用
  `python3 bridge/bridge.py --host 0.0.0.0 --allow-origin <網頁網址的 origin>` 啟動。
  Origin 白名單不是認證，這樣開之後同網路的程式都連得進來，只在自家網路用（見 `bridge/README.md`）。
- 鏢板同時只能連一台裝置：用藍牙直連前，先停掉 Pi 上的橋接或關掉其他連著的 App。

## 架構

```
GranBoard 鏢板 ──BLE──► bridge/bridge.py（bleak，斷線自動重連）
                          │ WebSocket ws://<host>:8765  JSON 事件
                          ▼
                       web/ 靜態前端（Chromium kiosk，無 build step）
                          ├─ web/board/*.js       連線設定、Web Bluetooth 直連（不經橋接也能玩）、橋接 WebSocket（重連 / 心跳）
                          ├─ web/engine/core.js   回合管理（3 鏢、換人、回合、淘汰跳過、Undo replay、結束）
                          ├─ web/engine/*.js      鏢區、checkout 提示、JSDoc 型別
                          ├─ web/games/*.js       每款遊戲一個 GameDefinition（規則 + 畫面字串）
                          ├─ web/games/shared.js  多款遊戲共用：回合標籤、最高分結算、平手加賽、目標列
                          ├─ web/engine.js        入口：匯出核心並註冊所有遊戲
                          ├─ web/session.js       進行中的一局存在 localStorage，重新整理可接續
                          ├─ web/queue.js         排隊擂台（勝者續打、名人堂）
                          ├─ web/stats.js         戰績與排行榜（本機 + 橋接 SQLite）
                          ├─ web/match-log.js     戰績存檔與同步到橋接
                          ├─ web/ui/*.js          DOM 小工具、音效（cues.js、sound.js）、一次性動畫（fx.js）、主題（themes.js）
                          └─ web/app.js           畫面渲染 + 模擬鏢盤 + 把以上接起來
tests/                   引擎單元測試（node --test）
e2e/                     畫面煙霧測試（Playwright，模擬鏢盤）
bridge/tests/            橋接測試（pytest）
```

- 引擎與 UI 分離：所有狀態轉換由事件驅動（hit / miss / undo / changePlayer / selectTarget / choice），
  Undo 以事件歷史 replay 重算，可跨回合。
- 前端無框架、無 build step，720p 基準、大字、觸控大按鈕，手機、平板、桌機也能用（RWD）；
  動畫只用 CSS transform/opacity，Pi 3B 可跑。型別用 JSDoc，CI 以 `tsc --checkJs` strict 檢查
  （引擎與測試全 strict；畫面層 `web/app.js` 與 e2e 用 `tsconfig.ui.json`，除了允許隱含 any 之外同樣 strict）。
- 訊號對照表移植自 sobassy/gran-app（MIT）。

### 新增一款遊戲

1. 在 `web/games/` 新增檔案，`registerGame({...})` 實作 `GameDefinition`（見 `web/engine/types.js`）：
   `init`、`onDart`，需要時加 `onTurnStart` / `onTurnEnd` / `onRoundEnd` / `onEvent`，以及 `ranking`、`view`。
   回合推進、換人、Undo、淘汰跳過都由核心處理，遊戲不用重寫；
   常見規則（固定回合最高分勝、平手加賽、`ROUND n / m` 標籤、目標列）用 `web/games/shared.js`。
2. 在 `web/engine.js` import 該檔。
3. 在 `tests/` 用事件序列寫單元測試（`tests/helpers.mjs` 有 `hit` / `turn` / `play`）。

## 遊戲

- **Count Up**：4/8 回合累分（1–6 人），TON/180 慶祝、連續 BULL 語音，平手加賽一回合、仍平手比最高單鏢。
- **301/501/701**：倒扣（1–4 人），bust（扣過頭；Double Out 另含剩 1、未以 Double 結尾）整回合回滾，
  checkout 路線提示（≤170），15 回合上限防無限局，Straight/Double Out 與單局／先贏 2 局可選。
- **Cricket**：15–20 與 BULL 開格、溢出得分、封鎖（2–4 人，4 人可 2v2 組隊）。
- **吹氣球**：灌氣到 100，BULL 放對手的氣（2–4 人）。
- **排隊擂台**：多人排隊、勝者續打，內嵌 Count Up 4 回合、301 或吹氣球（3 人以上）。
- **Random 3**：每回合 3 個目標依序打（1–4 人），寬容模式可關。
- **Target Rush**：每鏢一個目標、連擊加分（1–4 人），進階模式會指定 Double／Triple／BULL。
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

不跑橋接也可以玩：頁面內建模擬鏢盤（右上可開關），點區塊直接注入命中；
手邊有鏢板就在連線設定選「藍牙直連」。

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

## Pi 3B 部署（重開機自動進 kiosk）

以下假設 kiosk 使用者是 `pi`、repo 放在 `~/gran-app`（Raspberry Pi OS Bookworm 桌面版）。
使用者或路徑不同時，先改 `bridge/granboard-bridge.service` 的 `User=` 與兩個 `/home/pi/gran-app` 路徑；
`deploy/gran-web.service` 用 `%h`（家目錄），只要 repo 在 `~/gran-app` 就不用改。

```bash
# 0. 套件與程式
sudo apt install -y git python3-pip bluetooth bluez chromium
git clone https://github.com/weiting-tw/gran-app ~/gran-app
cd ~/gran-app

# 1. 橋接（系統服務，開機就跑；詳見 bridge/README.md）
pip3 install --break-system-packages -r bridge/requirements.txt
sudo cp bridge/granboard-bridge.service /etc/systemd/system/
sudo systemctl enable --now granboard-bridge

# 2. 靜態頁面（使用者服務，開機就跑）
mkdir -p ~/.config/systemd/user && cp deploy/gran-web.service ~/.config/systemd/user/
systemctl --user enable --now gran-web
sudo loginctl enable-linger "$USER"

# 3. Chromium kiosk（登入桌面後自動全螢幕）
mkdir -p ~/.config/autostart && cp deploy/gran-kiosk.desktop ~/.config/autostart/
# 桌面要設成開機自動登入：sudo raspi-config → System Options → Boot / Auto Login
```

重開機後應該直接進遊戲主選單（這段要在乾淨的 Pi 上照做驗證，見 #7）。
舊版映像檔的瀏覽器指令是 `chromium-browser`，改 `deploy/gran-kiosk.desktop` 的 `Exec=` 即可。
1GB RAM 建議關閉不必要服務、適度開啟 swap。更新：`cd ~/gran-app && git pull`，
橋接改了再 `sudo systemctl restart granboard-bridge`。

## 已知限制 / 風險

- **GranBoard Lite 訊號編碼未實測（M0）**：對照表來自 gran-app，
  若 Lite 編碼不同，橋接會 log `unknown signal: <raw>` 並送出 unknown 事件，
  屆時依 log 重建對照表即可，前端與引擎不用改。
- BLE 同時只能連一個裝置：官方 App 連著時 Pi 連不上。
- 脫靶/彈鏢鏢板不回報，需觸控 Miss；誤判用 Undo 修正。
- 尚未做：LED 燈條、CUSTOM 自訂規則、觀戰螢幕、命中去抖（等 #6 實測彈跳時間）；尚未實機驗證：
  動畫在 Pi 3B 上的流暢度（#7）。

## 來源與授權

本專案 fork 自 [sobassy/gran-app](https://github.com/sobassy/gran-app)（MIT），
沿用其 GranBoard BLE 訊號對照表（現於 `bridge/segments.py`）；
原 Next.js + WebBLE 介面已移除，見 git 歷史。授權見 [LICENSE](LICENSE)。
