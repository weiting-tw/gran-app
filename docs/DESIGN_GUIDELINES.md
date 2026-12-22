# GranBoard Arcade — 視覺與 RWD 設計規範

適用專案：**GranBoard Arcade（投鏢大挑戰）**  
線上網址：https://weiting-tw.github.io/gran-app/  
適用環境：桌面瀏覽器、Raspberry Pi Kiosk（`localhost:8000` / `ws://localhost:8765`）、平板與手機（直向／橫向）

---

## 1. 品牌視覺定位

深邃街機／電子競技夜景風格（Dark Esports Arcade），以**高對比深海藍底色**搭配**霓虹珊瑚紅與街機金強調色**，兼顧客廳遠距大螢幕辨識度與手機近距觸控體驗。

- **光影質感**：柔和放射漸層背景、細緻靛藍透視網格與霓虹邊光，避免過度刺眼的多彩霓虹混雜。
- **空間原則**：主要文字、分數卡與遊戲卡片下方必須維持乾淨、低干擾的深藍負空間。

---

## 2. 色彩系統（Design Tokens）

```css
:root {
  /* 背景與表面 */
  --bg-base: #0b1026;
  --bg-glow: #1d2b53;
  --surface-header: rgba(0, 0, 0, 0.35);
  --surface-modal: #141b45;
  --surface-card: linear-gradient(160deg, #2a3577, #141b45);
  --surface-player: rgba(255, 255, 255, 0.06);
  --surface-player-active: rgba(255, 255, 255, 0.12);

  /* 邊框與次要互動 */
  --border-accent: #5b6abf;
  --btn-secondary: #232c5c;

  /* 語意強調色 */
  --accent-primary: #ff5252; /* 當前輪到玩家、紅心命中、主要高亮 */
  --accent-status-warn: #7f1d1d; /* 模擬模式標籤 */
  --accent-gold: #ffd740; /* 回合數、獎勵、獎盃、連擊強調 */
  --text-primary: #ffffff;
}
```

### 語意使用規則

| 色碼 | 用途 | 禁用情境 |
| --- | --- | --- |
| `#0B1026` / `#1D2B53` | 全域背景、放射光暈與深色素材底色 | 不用於高警告文字 |
| `#5B6ABF` | 卡片外框、次要按鈕、透視網格線 | 不取代主行動按鈕高亮 |
| `#FF5252` | 當前輪到玩家框線、紅心／關鍵操作高亮 | 不大面積鋪滿整個頁面背景 |
| `#FFD740` | 回合標籤（`ROUND`）、獎盃、高分／連擊 | 不用於次要說明文字（避免喧賓奪主） |

---

## 3. 排印與文字規範（Typography）

- **字體家族**：`"Noto Sans TC", "PingFang TC", sans-serif`
- **字重階層**：
  - 標題／分數／主要按鈕：`700`（Bold）
  - 內文／說明／標籤：`400`（Regular）
- **數字防跳動**：所有分數、回合數、最高單鏢、連擊與倒數計時**必須**加上：
  ```css
  font-variant-numeric: tabular-nums;
  ```
- **斷行與孤字防護**：
  - 遊戲卡片的英文主標與中文副標建議**分兩行顯示**，或以 `display: inline-block` 包住中文詞組，避免出現 `Target Rush 目 / 標快閃`、`Hot Potato 熱馬 / 鈴薯` 等斷詞問題。
  - 標題與短說明加上 `text-wrap: balance;`。
  - 介面中的網址（如 `http://localhost:8000`）以 `<code>` 包裹並設定 `white-space: nowrap;`，避免從通訊協定中間折行。

---

## 4. RWD 斷點與版面規範

### 斷點總表

| 視窗條件 | 裝置情境 | 卡片欄數 | 對戰頁（`#screen-game`）配置 |
| --- | --- | --- | --- |
| `>= 901px` | 桌面 / Pi Kiosk | `auto-fill, minmax(280px, 1fr)`（1280px 下滿排 3 欄） | 雙欄 Grid（左分數、右模擬鏢盤），底部按鈕跨欄置中 |
| `521px – 900px` | 平板直向 | 固定 2 欄 | 垂直堆疊 |
| `<= 520px` | 手機直向 | 單欄（1 欄） | 垂直堆疊，按鈕高度 ≥ `44px` |
| `max-height: 520px` + `landscape` | 手機橫向矮螢幕 | 依寬度自適應 | 左右並排，隱藏 `.sim-title`，鏢盤高度 ≤ `70vh` |

### 關鍵 CSS 基準

```css
/* 安全區域與最大內容寬度 */
.screen {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px max(16px, env(safe-area-inset-right))
           max(24px, env(safe-area-inset-bottom))
           max(16px, env(safe-area-inset-left));
  box-sizing: border-box;
}

/* 卡片網格：消除 1280px 下 2+1 孤兒換行 */
.game-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}

.game-card {
  width: 100%;
  min-width: 0;
  min-height: 120px;
}

/* 桌面版對戰頁平衡 */
@media (min-width: 901px) {
  #screen-game.active {
    display: grid;
    grid-template-columns: minmax(360px, 1fr) minmax(380px, 460px);
    grid-template-rows: auto 1fr auto;
    align-items: center;
    gap: 24px 40px;
  }
  #game-controls {
    grid-column: 1 / -1;
    justify-content: center;
  }
}

/* 手機直向觸控最小高度 */
@media (max-width: 520px) {
  .game-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  header button,
  #game-controls button,
  .small-btn {
    min-height: 44px;
  }
  #sim-board,
  .sim-board svg {
    width: min(340px, 92vw);
    height: auto;
  }
}

/* 手機橫向矮螢幕壓縮 */
@media (max-height: 520px) and (orientation: landscape) {
  #screen-game.active {
    display: grid;
    grid-template-columns: 1fr minmax(220px, 42vw);
    align-items: center;
    gap: 8px 16px;
  }
  .sim-title {
    display: none;
  }
  #sim-board,
  .sim-board svg {
    max-height: 70vh;
    width: auto;
  }
}
```

---

## 5. 視覺素材整合規範

建議統一存放於 `assets/` 目錄：

| 檔名 | 比例 | 用途與放置規則 |
| --- | --- | --- |
| `assets/hero-desktop.jpg` | `16:9` | 桌面／橫向主視覺背景（鏢盤靠右，左中留白給標題與卡片） |
| `assets/hero-mobile.jpg` | `9:16` | 手機直向主視覺背景（鏢盤靠底，上中留白給 UI） |
| `assets/app-icon.jpg` | `1:1` | 導覽列 Logo（取代 `🎯` emoji）、Favicon、PWA 圖示 |
| `assets/trophy-badge.png` | `1:1` | 透明背景；`#screen-board` 排行榜標題／空狀態與 `#screen-result` 結算視覺 |
| `assets/bg-ingame.jpg` | `16:9` | 遊戲中背景（`body.in-game`，進 `#screen-game` 時切換） |

### 雙版本背景切換 CSS

```css
body {
  background-color: var(--bg-base);
  background-image:
    radial-gradient(at 50% 30%, rgba(29, 43, 83, 0.55), rgba(11, 16, 38, 0.85)),
    url("./assets/hero-desktop.jpg");
  background-size: cover;
  background-position: right center;
  background-repeat: no-repeat;
  background-attachment: fixed;
}

@media (max-width: 768px) and (orientation: portrait) {
  body {
    background-image:
      linear-gradient(180deg, rgba(11, 16, 38, 0.55), rgba(11, 16, 38, 0.72)),
      url("./assets/hero-mobile.jpg");
    background-position: center bottom;
    background-attachment: scroll; /* 避免 iOS Safari fixed 抖動 */
  }
}
```

---

## 6. 新增素材與遊戲模式的 Do / Don't

### Do（必須遵守）
- 新增遊戲模式卡片插圖或背景時，統一沿用 `#0B1026`～`#1D2B53` 深藍底色與 `#5B6ABF` / `#FF5252` / `#FFD740` 霓虹邊光。
- 背景類素材一律保留主要 UI 區的安全負空間，並疊加半透明漸層確保文字對比度。
- 所有可點擊按鈕在手機直向尺寸下保持 `min-height: 44px`。

### Don't（避免事項）
- 不要在生成或匯入的背景插圖中內嵌文字或浮水印。
- 不要使用純白或粉彩亮色底圖破壞整體街機夜景氛圍。
- 不要在響應式卡片上寫死固定像素寬度（如 `width: 380px`）。
- 不要讓技術網址或短標籤在通訊協定／單詞中間強制折行。

---

## 7. 動畫

- 只動 `transform`／`opacity`；不動 `width`、`top`、`filter`、`box-shadow`，不用全螢幕 canvas。發光框用靜態 `box-shadow` 加 `opacity` 脈動。
- 一次性動畫寫在 `web/ui/fx.js`；遊戲只送 `{ kind: 'animation', id }`，不碰 DOM。持續的狀態（可收尾、快爆了）用 `view.mood` 對應玩家卡的 CSS class。
- 畫面更新只改有變的節點，不整塊重建，否則 transition 不會播。
- 動畫不能等待、不能擋點擊；支援 `prefers-reduced-motion`。
- 三個大時刻每款遊戲都有，由 `web/app.js` 統一觸發，遊戲不用自己送：上靶（`impact`）、回合結束與換人（`turnTotal`、`band`）、結算（`champion`）。強弱依 `web/ui/moments.js` 分級：單倍 < 雙倍 < 三倍、BULL < DBULL；回合 60／100／140／180 分。

### 音效

- 全部用 Web Audio 合成，沒有音檔。每個音效是 `web/ui/cues.js` 裡的一串音符（純資料），由 `web/ui/sound.js` 播放。
- 分級和動畫一致：越好的鏢或回合，音越多越長；同一回合第 2、3 鏢音高略升；每個座位換人的音高不同。
- 總輸出經過限幅器，疊在一起也不破音。`e2e/sound.spec.mjs` 會把每個音效算成 `.wav` 放進 CI artifact。

### 主題

- 一個主題＝`web/ui/themes.js` 的一筆（名稱、音色 `sound`、動畫 `motion`）＋ `web/style.css` 的一個 `[data-theme="<id>"]` 區塊（顏色與背景圖）。
- 顏色一律用 token，不在元件裡寫死色碼；半透明用 `rgb(var(--ink) / .5)` 這種寫法。
- 預設主題是 `arcade`（第 2 節的色彩）。另有 `neon` 霓虹街機、`pixel` 復古像素、`pub` 英式酒吧。在主選單的 🎨 換，選擇存在 `localStorage`。
- 主題只換樣子：版面、字級與按鈕位置各主題相同；文字對比由 `tests/moments.test.mjs` 檢查。

---

## 8. PR 驗收清單

- [ ] `1280×937` 與 `1440×900`：遊戲卡片無 `2 + 1` 孤兒換行、無水平捲軸、對戰頁左右平衡
- [ ] `768×1024`：平板直向穩定 2 欄，對戰頁不溢位
- [ ] `390×844`：手機直向單欄、按鈕高度 ≥ `44px`、底部鏢盤背景未被裁切
- [ ] `844×390`：手機橫向可同時顯示分數與模擬鏢盤
- [ ] `#conn` 連線設定視窗內的 URL 不從 `http://` 中途斷行
- [ ] 模擬鏢盤點擊計分、`MISS`、`UNDO`、`換人 ▶` 與遊戲切換功能正常
