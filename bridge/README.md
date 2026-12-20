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

分別回 `{"type":"matchSaved","id":"..."}`（格式不對回 `matchRejected`）與 `{"type":"history","records":[...]}`（最近 1000 場）。

## 安全性

- 預設只聽 `127.0.0.1`：kiosk 和橋接在同一台 Pi，網路上其他裝置連不進來。
- 只接受 kiosk 頁面來源（`http://localhost:8000`、`http://127.0.0.1:8000`）的瀏覽器連線，其他網站的頁面就算在同一個網路也連不上。
- 接實體鏢板時不接受 `inject`，只有 `--simulate` 才能注入假命中。
- 單一訊息上限 64 KB、同時最多 16 個連線；戰績同一個 id 只存第一次（不能改寫過去的成績），最多保留 20,000 場。
- 要讓手機或第二台螢幕連進來：`python3 bridge.py --host 0.0.0.0 --allow-origin http://<pi-ip>:8000`，靜態頁面也要改聽 `0.0.0.0`。這樣同網路的人都能看到並送訊息，只建議在自己家用。

## Pi 3B 安裝與啟動

```bash
sudo apt update && sudo apt install -y python3-pip bluetooth bluez
cd ~/gran-app/bridge
pip3 install --break-system-packages -r requirements.txt
python3 bridge.py            # 掃描連接鏢板，斷線自動重連
```

注意：BLE 同時只能連一個裝置，官方 App 連著鏢板時 Pi 連不上，先關 App。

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
