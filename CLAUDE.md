# 旅遊書維護規則

日本等地行程集錦的靜態網站，公開在 https://nctuwanglin.github.io/travel-journal/ 。用繁體中文溝通與寫內容。詳細流程看 `docs/MAINTENANCE.md`，成就規則看 `docs/ACHIEVEMENTS.md`，動手前先讀相關段落。

## 公開資料的界線（最重要）

這個 repo 和網站都是公開的，commit 訊息、PR 說明和舊紀錄也看得到。以下內容不可寫入任何檔案、commit 或 PR：

- 待確認清單。使用者私下追蹤；發現待確認的事，在對話中告訴使用者即可。
- 個人訂位細節：訂位代號、票種與人數組合、房型與入住人數、扣款日期。
- 孩子年齡、聯絡方式、證件資料、任何金鑰或密碼。

使用者貼來的訂位信或截圖，只取行程需要的部分（日期、時間、地點、班次、飯店名稱）。不確定能不能公開就先問。

## 內容原則

- 目標是「清晰明瞭、不複雜」：同一項資訊只出現一次，沒有幫助的不放，會影響行動的條件要保留。
- 不猜值。時間、票價、班次以官方來源或使用者提供的資料為準。
- 只改使用者要求的行程與欄位，不順手改寫或重新格式化其他內容。
- 行程資料只改 `data/trips.js`。日本行程有新增或更換地點時，同步更新 `data/achievement-visits.js`。
- 行程的 `status` 要改成「旅遊回憶」（影響成就達成），必須由使用者確認，不可因日期已過就自行更改。

## 行程圖

- 行程一改，`node tools/maintenance.cjs status` 就會把該趟的圖標為 `stale`。
- 插圖只能在使用者的電腦上產生，雲端做不到。雲端改完行程後保留 `stale`，並告訴使用者圖上哪些字已經不符。
- `record-map --confirm-aligned` 只有在實際看過圖片、逐日核對一致後才能執行。
- `map-art/layouts/` 有版面設定的行程，改行程文字後測試可能失敗：同步修改設定，再用 `tools/compose_map.cjs` 重新疊字（需要 Playwright 的 Chromium 與 Google Fonts）。環境做不到就停下來告訴使用者，不要刪測試或加 `free` 避開檢查。

## 改完必做

先更新資產版本（會改寫 `index.html` 與 `sw.js` 的版本碼，不要手改），再跑檢查：

```bash
python3 tools/version_assets.py .
python3 -B validate_trips.py
python3 -B -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.test.cjs
node tools/maintenance.cjs status
```

改到畫面、樣式或 PDF 時，再跑 `npm ci`、`npx playwright install chromium`、`npm run test:browser`。沒跑成的檢查要明說，不可當作通過。

## 發布

- 推送或合併到 `master` 就會自動發布到公開網站。只有使用者在當次對話明確同意，才可以推送或合併；先前的同意不延續到新的修改。
- 雲端請在新分支工作並開 PR，說明改了什麼，等使用者同意再合併。
- 開工前先抓最新的 `master`。不要強制推送，也不要改寫歷史。
- commit 使用 GitHub 的 noreply 信箱，不要用私人信箱。
- 發布後確認 GitHub Actions 成功，並核對線上內容，再回報完成。
