<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — 將您的 Obsidian 筆記變成閃卡 (Flashcards)。無需特殊語法，無需建立單獨的牌組。" width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · **繁體中文** · [日本語](./README.ja.md)

**將您的 Obsidian 筆記變成閃卡 (Flashcards)。無需特殊語法，無需建立單獨的牌組。**

用 `#decks` 標記一篇筆記。每個標題都會變成卡片的正面，其下方的文字則變成背面。表格、`==highlights==` 標記與圖片也以同樣的方式運作，複習由 FSRS-7 排程。

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[文件](https://decksmd.app/docs/) · [網站](https://decksmd.app) · [探索牌組](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [版本說明](./release-notes/) · [贊助我一杯咖啡](https://www.buymeacoffee.com/dscherdil0)

**也支援 iPhone、iPad 與 Android。** DecksMD 應用程式會開啟同一個儲存庫，使用同樣的牌組與同一份複習歷史。

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="從 App Store 下載" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="從 Google Play 下載" height="60" align="middle"></a>

## 快速入門

1. 從社群外掛程式中安裝 **Decks** 並啟用。
2. 在筆記的 frontmatter 中新增 `#decks`，或將其作為行內標籤新增。
3. 寫一個 `##` 標題，並在其下方寫一段內文。每個這樣的標題都是一張卡片：

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## "Hola" 是什麼意思？

   你好。
   ```

4. 點擊側邊欄中的 **大腦圖示**，然後點擊 **開始複習**。

更多內容請見[快速入門指南](https://decksmd.app/docs/getting-started/quick-start/)。

## 螢幕截圖

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="筆記與它的卡片並排顯示"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="你的牌組：待複習的內容與各牌組的熟練度"></td>
  </tr>
  <tr>
    <td align="center">筆記與它的卡片並排顯示</td>
    <td align="center">你的牌組：待複習的內容與各牌組的熟練度</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="統計"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="練習考試"></td>
  </tr>
  <tr>
    <td align="center">統計</td>
    <td align="center">練習考試</td>
  </tr>
</table>

## 功能

- **[卡片格式](https://decksmd.app/docs/cards/overview/)**：標題、雙欄表格、`==cloze==` 填空、圖片遮罩、[Canvas](https://decksmd.app/docs/cards/canvas/) 卡片，以及可選用、使用你自訂分隔符號的[行內卡片](https://decksmd.app/docs/cards/inline/)。
- **[段落牌組](https://decksmd.app/docs/organizing/section-decks/)**：只標記一個標題而非整篇筆記，只有該段落會變成卡片。
- **[考試](https://decksmd.app/docs/exams/overview/)**：以同樣的筆記進行練習考試，題型包括選擇題、輸入題與填空題，並可選擇設定時間限制與及格分數。
- **[FSRS-7 排程](https://decksmd.app/docs/reviewing/scheduling/)**，並附有[最佳化工具](https://decksmd.app/docs/reviewing/optimizer/)，在你的裝置上根據你自己的複習紀錄進行訓練。
- **[設定檔](https://decksmd.app/docs/organizing/profiles/)** 與 **[自訂牌組](https://decksmd.app/docs/organizing/custom-decks/)**：依標籤設定，以及透過篩選條件從整個儲存庫中組成的牌組。
- **[範本](https://decksmd.app/docs/cards/templates/)**：為表格的每一列套用同一種卡片設計。
- **[統計](https://decksmd.app/docs/organizing/statistics/)**：熱力圖、留存率、預測、學習模擬等。
- **[同步](https://decksmd.app/docs/sync/)**：透過 iCloud、Obsidian Sync、Dropbox 或 Syncthing 在多台裝置上複習，複習歷史會合併。
- **[牌組目錄](https://decksmd.app/decks)**：一鍵即可加入的現成牌組。
- **[AI 協助](https://decksmd.app/docs/ai/)**（可選）：產生、改寫與拆分卡片。

## 從 Anki 或 Spaced Repetition 遷移

匯入 Anki 的 `.apkg`，連同其中的媒體與複習紀錄；或從 Spaced Repetition 外掛遷移卡片與排程資訊。你的原始檔案永遠不會被更動，複習會從上次停下的地方繼續。請參閱[匯入與匯出](https://decksmd.app/docs/import-export/)。

## 網路使用、帳號與付款

Decks 可離線運作，不傳送任何遙測資料。它只在下列功能中使用網路：

- **牌組目錄。** 下載牌組需要一個免費的 DecksMD 帳號，並在網站上登入。外掛會從 `decksmd.app` 取得牌組的詳細資訊與檔案，並依內容雜湊值取得缺少的牌組圖片。不會傳送你儲存庫中的任何內容。[牌組目錄條款](https://decksmd.app/legal/deck-directory)。
- **AI 功能。** 在你加入 API 金鑰或連結 DecksMD Pro（一項提供免費試用的付費訂閱）之前都是關閉的。使用自己的金鑰時，請求會直接傳送到你選擇的供應商；使用 Pro 時，請求會傳送到 DecksMD 後端，開啟設定時也會從該後端載入你的方案與額度。每個請求只包含該功能所處理的內容，絕不包含你的整個儲存庫或複習歷史。
- **API 金鑰** 存放在外掛資料夾中的 `ai-keys.json`，而非 `data.json`。同步整個儲存庫資料夾的服務（例如 iCloud Drive 或 Dropbox）也會複製該檔案；若你不希望如此，請在該服務中將其排除。
- **手機應用程式連結。** Decks 分頁的頁尾連結到 DecksMD 應用程式的頁面。這段文字內建於外掛中：顯示它時不會擷取任何內容。

詳情請見[隱私權政策](https://decksmd.app/legal/privacy)。

## 支援

[版本說明](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [翻譯指南](./docs/TRANSLATING.md) · [贊助我一杯咖啡](https://www.buymeacoffee.com/dscherdil0)

## 授權

Decks 建構於 [`@decks/core`](https://github.com/dscherdi/decks-core) 之上，採用 **GNU Affero General Public License v3.0 或更新版本** 授權。Copyright (C) 2026 Xherdi Lika. 請參閱 [LICENSE](./LICENSE)。
