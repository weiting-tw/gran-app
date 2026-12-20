# GranBoard BLE 橋接服務

把 GranBoard 鏢板的 BLE 命中訊號轉成 WebSocket JSON 事件，給 kiosk 前端。
訊號對照表（`segments.py`，83 筆：80 格 + BULL + DBL BULL + RESET 鍵）
移植自 sobassy/gran-app（MIT）的 `services/granboard.ts` / `boardinfo.ts`。

## 事件格式

```json
{"type":"hit","segment":"TRP_20","section":20,"segType":"triple","value":60,"shortName":"T20","raw":"51-46-52-64","ts":0}
{"type":"changePlayer","segment":"RESET_BUTTON","shortName":"RESET"}
{"type":"board","connected":true}
{"type":"unknown","raw":"1-2-3-4"}
```

前端也可送 `{"type":"inject","shortName":"T20"}` 注入假命中（模擬測試）。

戰績（SQLite，`stats.py`，預設 `~/.local/share/granboard/stats.db`，可用 `--db` 改）：

```json
{"type":"saveMatch","match":{"id":"...","game":"countup","board":"countup-8","title":"Count Up 8 回合","playedAt":0,"players":[{"name":"A","rank":1,"won":true,"score":300,"label":"300"}]}}
{"type":"history"}
```

分別回 `{"type":"matchSaved","id":"..."}` 與 `{"type":"history","records":[...]}`（最近存進來的 1000 場，依 `playedAt` 排序）。
`matchSaved` 只在紀錄確實寫進資料庫後才回。

處理不了的訊息一律回 `{"type":"matchRejected","reason":"...","id":"..."}`（有 match id 才帶 `id`），**連線不會斷**，後面的正常紀錄照常同步：

| reason | 意思 |
|---|---|
| `invalid` | 紀錄格式或數值不合法（見下方檢查） |
| `badJson` | 不是 JSON，或巢狀太深 |
| `binary` | 送了 binary frame（只收文字） |
| `rateLimited` | 這條連線送太快 |
| `error` | 橋接內部錯誤（會寫 log） |

戰績檢查：

- `playedAt` 是毫秒時間戳，必須是整數、介於 1970-01-01 與 2100-01-01 之間。Pi 沒網路校時開機可能停在過去（甚至 1970），所以 1970 之後的過去時間都接受；只有在 Pi 自己的時鐘看起來已校時（晚於 2026-01-01）時，才拒收比 Pi 時間超前 24 小時以上的紀錄。
- 分數必須是有限數字（不收 `NaN` / `Infinity`），絕對值不超過 10⁹；字串必須能存成 UTF-8。
- 回給瀏覽器的 JSON 一律不含 `NaN` / `Infinity`。啟動時會清掉舊版可能存進去的壞紀錄（非有限數字、`playedAt` 超出範圍、無法解析），清掉幾筆會寫在 log。
- 超過 20,000 場時依**寫入順序**淘汰最舊的，時間戳造假的紀錄擠不掉新紀錄。

## 安全性

- 預設只聽 `127.0.0.1`：kiosk 和橋接在同一台 Pi，網路上其他裝置連不進來。
- 只接受 kiosk 頁面來源（`http://localhost:8000`、`http://127.0.0.1:8000`）的瀏覽器連線，其他網站的頁面就算在同一個網路也連不上。
- 接實體鏢板時不接受 `inject`，只有 `--simulate` 才能注入假命中。
- 單一訊息上限 64 KB、同時最多 16 個連線、每條連線限速（瞬間 600 則、之後每秒 20 則，足夠前端重連時補送整批本機戰績）；戰績同一個 id 只存第一次（不能改寫過去的成績），最多保留 20,000 場。
- 資料庫查詢在背景執行緒跑，大量 `history` 請求不會卡住鏢板命中的轉發。
- 要讓手機或第二台螢幕連進來：`python3 bridge.py --host 0.0.0.0 --allow-origin http://<pi-ip>:8000`，靜態頁面也要改聽 `0.0.0.0`。這樣同網路的人都能看到並送訊息，只建議在自己家用。
- **Origin 白名單不是認證。** 它只擋「別的網站的頁面」透過瀏覽器連進來；不是瀏覽器的程式（Python、curl、wscat）可以不帶或偽造 `Origin` 標頭。開 `--host 0.0.0.0` 時，同網路的任何程式都能連進來看命中、讀戰績、送 `saveMatch`。橋接目前沒有 token 驗證，請只在信任的網路（自家 Wi-Fi）這樣開，不要接在公共或公司網路上。

## Pi 3B 安裝與啟動

```bash
sudo apt update && sudo apt install -y python3-pip bluetooth bluez
cd ~/gran-app/bridge
pip3 install --break-system-packages -r requirements.txt
python3 bridge.py            # 掃描連接鏢板，斷線自動重連
```

注意：BLE 同時只能連一個裝置，官方 App 連著鏢板時 Pi 連不上，先關 App。

連線行為：

- 預設連第一台廣播 GranBoard 服務的鏢板。連上後 log 會印出它的位址，例如
  `connected to AA:BB:CC:DD:EE:FF ... use --address AA:BB:CC:DD:EE:FF`。附近有別台 GranBoard 時，
  用 `python3 bridge.py --address AA:BB:CC:DD:EE:FF` 綁定這一台（systemd 就加在 unit 的 `ExecStart` 後面）。
- 連線＋訂閱整段 15 秒逾時：BlueZ 卡住時會寫 log 並重試，不會默默停著。斷線由 bleak 的
  `disconnected_callback` 通知，立刻廣播 `{"type":"board","connected":false}` 並重連。
- 廣播走單一佇列依序送出，每個客戶端每則 2 秒內送不出去就斷開它，一個不讀訊息的客戶端不會拖慢其他人。
- 對照表沒有的訊號（`unknown`）限速：每秒約 1 則（瞬間 5 則），多的只計數，下一則 log 會附「+N more suppressed」。
- 命中沒有去抖（debounce），等 #6 實機量測彈跳時間再決定。

## 模擬模式（無鏢板）

```bash
python3 bridge.py --simulate
# stdin 輸入 T20 / D16 / 5 / BULL / DBULL / RESET 即注入命中
```

## systemd 開機自啟

```bash
sudo cp granboard-bridge.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now granboard-bridge
journalctl -u granboard-bridge -f   # 看連線與命中 log
```

路徑與使用者依實際部署調整 unit 內的 `User` / `WorkingDirectory`。
