# 行程集錦 ・ Travel Journal

收藏走過的旅程，也能當攻略分享給朋友的靜態網站。可直接雙擊 `index.html`，以 `file://` 開啟；也可部署到 GitHub Pages。頁面本身不需要建置，但字型、Leaflet、地圖圖磚與 PDF 產生套件來自外部服務，使用相關功能時仍需連上網路。

## 功能

- **日本旅遊成就**：47 都道府縣、日本100名城＋續百名城（共200城）與星野飯店達成率；可展開名單、區分已達成／已規劃／待確認並連回行程。計算及維護規則見 [成就指南](docs/ACHIEVEMENTS.md)。
- **首頁**：即將出發的行程在最上面，其餘依年份排列；可用關鍵字與國家篩選。下方有足跡地圖與旅遊成就。
- **行程詳情**：只有「行前準備（未出發才有）、每日行程、交通住宿、地圖」四塊。景點與美食收在當天，點開才看；走過的行程不顯示行前提醒。
- **地圖**：首頁足跡地圖、行程路線地圖。
- **可分享連結**：每趟行程有獨立 hash 網址，例如 `index.html#/trip/tohoku-2026`。
- **行程圖與旅遊書**：`mapArt` 可加入本機行程圖；行程頁可下載行程圖及產生 PDF 旅遊書。
- **旅行模式**：旅行期間打開行程會直接進入當天。`#/trip/<id>/travel` 或 `#/trip/<id>/travel/<Day>` 直接開啟旅行模式；瀏覽器返回鍵會先關閉旅行模式或行程圖檢視。旅行模式內有「今日隨身卡」（行程打卡、交通、今晚住宿、待確認），並同時顯示當地與台灣時間。
- **時區單一來源**：首頁狀態、D-N 出發倒數、旅行模式與成就計算都使用 `TravelMode.tripClock()`（依目的地時區判定今天）；分頁跨日時自動重繪。
- **出發前待確認**：勾選以穩定 ID 存在本機（舊版文字格式自動遷移），不含任何文字。
- **離線瀏覽（PWA）**：經 HTTP(S) 開啟時註冊 `sw.js`，快取網頁本體、版本化 JS/CSS 與 `data/*.js`，看過的行程圖也會快取；OpenStreetMap 圖磚一律不快取，離線時地圖區顯示提示與重試鈕。

## 檔案結構

```text
index.html        # 靜態 SPA、畫面與行程渲染邏輯
data/trips.js     # 所有行程資料，匯出為 window.TRIPS
data/maintenance.js # 行程圖版本、資料查核來源與快照紀錄
img/              # mapArt 使用的本機行程圖；img/thumbs/ 為首頁縮圖
trip-maintenance.js # 網頁與 CLI 共用的快照和狀態判定
tools/maintenance.cjs # 維護紀錄 CLI
tools/compose_map.cjs # 行程圖疊字工具（無字插圖 + 版面設定 → img/）
tools/make_thumbs.cjs # 產生首頁縮圖（新增或更換行程圖後執行）
map-art/          # 行程圖原料：bases/ 無字插圖、layouts/ 版面設定（不部署）
map-prompts/      # 各版行程圖的產圖提示詞
pdf-book.js       # PDF 分頁、產生與下載邏輯
pdf-book.css      # PDF 固定頁面排版
travel-mode.js    # 旅行模式、tripClock 共用時鐘、路由解析與座標導航
trip-todo.js      # 出發前待確認的穩定 ID、遷移與儲存
sw.js             # Service Worker（預快取清單由 tools/version_assets.py 產生）
manifest.webmanifest, icons/  # PWA 安裝資訊與圖示
```

`index.html` 可直接讀取同目錄檔案，因此不必啟動伺服器即可瀏覽。地圖使用 Leaflet 與 OpenStreetMap 標準圖磚，不需要 API key。

含行程圖的 PDF 需從 HTTP(S) 下載；若直接雙擊 HTML，請依維護指南啟動本機預覽後再匯出。

## 新增一趟旅程

編輯 `data/trips.js`，參考 `tohoku-2026` 在 `window.TRIPS` 陣列新增一筆。主要欄位如下：

- 基本資料：`id`、`title`、`subtitle`、`country`、`region`、`year`、`dateLabel`、`dateStart`、`dateEnd`、`status`
- 顯示資料：`themes`、`tagline`、`flight`、`stay[]`、`pass`、`days[]`、`spots[]`、`food[]`、`budget[]`、`notes[]`
- 地圖資料：`mapCenter: [lat, lng]`、`mapZoom`，以及每個景點的 `latlng: [lat, lng]` 與 `day`
- `food[].day`：這一餐在第幾天，會顯示在當天；不填則歸到「其他在地美食」
- 行程圖：選填 `mapArt`，使用 `img/` 下的本機圖片，例如 `img/tohoku-2026.jpg`；加入後執行 `node tools/make_thumbs.cjs` 產生首頁縮圖
- 行前資訊（只在出發前顯示）：`weather`、`notes`、`info`。`apps` 欄位仍可保留但不再顯示，可放字串或 `{name, note}`；`weather` 可放字串或 `{month, temp, rain, note}`
- 自訂資訊卡：建議使用 `info: [{title, items}]`，其中 `title` 是字串，`items` 是字串陣列。舊資料的頂層 `tips` 格式仍受支援，新資料請優先使用 `info`

修改後執行：

```bash
python3 -B validate_trips.py
python3 -B -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.test.cjs
```

行程資料或圖片更新後，也要查看維護狀態：

```bash
node tools/maintenance.cjs status
```

行程圖版本確認與景點、餐廳、交通、預算等資料的來源查核會寫入 `data/maintenance.js`。請先人工確認內容，再用 CLI 建立紀錄；詳細參數與狀態說明見維護指南。

完整的資料檢查、瀏覽器驗證、PDF 驗收與發布步驟請見 [維護指南](docs/MAINTENANCE.md)。

## 部署到 GitHub Pages

正式發布使用 `.github/workflows/pages.yml`。GitHub repo 的 **Settings → Pages → Source** 應設為 **GitHub Actions**；推送至 `master` 後，工作流程會先驗證，再只上傳網站執行所需檔案。只有使用者明確要求發布時才推送 `master`。
