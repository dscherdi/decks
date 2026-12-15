<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — 将您的 Obsidian 笔记变成抽认卡（Flashcards）。无需特殊语法，无需建立单独的牌组。" width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · **中文** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**将您的 Obsidian 笔记变成抽认卡（Flashcards）。无需特殊语法，无需建立单独的牌组。**

用 `#decks` 标记一篇笔记。每个标题都会变成卡片的正面，其下方的文字变成背面。表格、`==highlights==` 高亮和图片也以同样的方式工作，复习由 FSRS-7 调度。

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[文档](https://decksmd.app/docs/) · [网站](https://decksmd.app) · [探索牌组](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [版本说明](./release-notes/) · [赞助我一杯咖啡](https://www.buymeacoffee.com/dscherdil0)

**也支持 iPhone、iPad 和 Android。** DecksMD 应用会打开同一个仓库，使用同样的牌组和同一份复习历史。

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="从 App Store 下载" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="从 Google Play 下载" height="60" align="middle"></a>

## 快速入门

1. 从社区插件库安装 **Decks** 并启用。
2. 在笔记的 frontmatter 中添加 `#decks`，或将其作为内联标签添加。
3. 写一个 `##` 标题，并在其下方写一段正文。每个这样的标题都是一张卡片：

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## "Hola" 是什么意思？

   你好。
   ```

4. 点击侧边栏中的 **大脑图标**，然后点击 **开始复习**。

更多内容见[快速入门指南](https://decksmd.app/docs/getting-started/quick-start/)。

## 截图

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="笔记和它的卡片并排显示"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="你的牌组：待复习的内容和每个牌组的掌握程度"></td>
  </tr>
  <tr>
    <td align="center">笔记和它的卡片并排显示</td>
    <td align="center">你的牌组：待复习的内容和每个牌组的掌握程度</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="统计"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="练习考试"></td>
  </tr>
  <tr>
    <td align="center">统计</td>
    <td align="center">练习考试</td>
  </tr>
</table>

## 功能

- **[卡片格式](https://decksmd.app/docs/cards/overview/)**：标题、双列表格、`==cloze==` 填空、图片遮挡、[Canvas](https://decksmd.app/docs/cards/canvas/) 卡片，以及可选的、使用你自己分隔符的[行内卡片](https://decksmd.app/docs/cards/inline/)。
- **[章节牌组](https://decksmd.app/docs/organizing/section-decks/)**：只标记一个标题而不是整篇笔记，只有该章节会变成卡片。
- **[考试](https://decksmd.app/docs/exams/overview/)**：用同样的笔记进行练习考试，题型包括选择题、输入题和填空题，并可选设置时间限制和及格分数。
- **[FSRS-7 调度](https://decksmd.app/docs/reviewing/scheduling/)**，并附带一个[优化器](https://decksmd.app/docs/reviewing/optimizer/)，在你的设备上根据你自己的复习记录进行训练。
- **[配置文件](https://decksmd.app/docs/organizing/profiles/)** 和 **[自定义牌组](https://decksmd.app/docs/organizing/custom-decks/)**：按标签设置，以及通过筛选条件从整个仓库中组建的牌组。
- **[模板](https://decksmd.app/docs/cards/templates/)**：为表格的每一行使用同一种卡片设计。
- **[统计](https://decksmd.app/docs/organizing/statistics/)**：热力图、记忆率、预测、学习模拟等。
- **[同步](https://decksmd.app/docs/sync/)**：通过 iCloud、Obsidian Sync、Dropbox 或 Syncthing 在多台设备上复习，复习历史会合并。
- **[牌组目录](https://decksmd.app/decks)**：一键即可添加的现成牌组。
- **[AI 辅助](https://decksmd.app/docs/ai/)**（可选）：生成、改写和拆分卡片。

## 从 Anki 或 Spaced Repetition 迁移

导入 Anki 的 `.apkg`，连同其中的媒体和复习记录；或者从 Spaced Repetition 插件迁移卡片和调度信息。你的原始文件永远不会被改动，复习会从上次中断的地方继续。参见[导入与导出](https://decksmd.app/docs/import-export/)。

## 网络使用、账号和付款

Decks 可以离线使用，不发送任何遥测数据。它只在以下功能中使用网络：

- **牌组目录。** 下载牌组需要一个免费的 DecksMD 账号，并在网站上登录。插件会从 `decksmd.app` 获取牌组的详细信息和文件，并按内容哈希获取缺失的牌组图片。你仓库中的任何内容都不会被发送。[牌组目录条款](https://decksmd.app/legal/deck-directory)。
- **AI 功能。** 在你添加 API 密钥或关联 DecksMD Pro（一项提供免费试用的付费订阅）之前处于关闭状态。使用你自己的密钥时，请求会直接发送到你选择的提供商；使用 Pro 时，请求会发送到 DecksMD 后端，打开设置时也会从该后端加载你的套餐和额度。每个请求只包含该功能所处理的内容，绝不包含你的整个仓库或复习历史。
- **API 密钥** 保存在插件文件夹中的 `ai-keys.json` 里，而不是 `data.json` 中。同步整个仓库文件夹的服务（例如 iCloud Drive 或 Dropbox）也会复制该文件；如果你不希望这样，请在该服务中将其排除。
- **手机应用链接。** Decks 标签页的页脚链接到 DecksMD 应用的页面。这段文字随插件内置：显示它时不会获取任何内容。

详情见[隐私政策](https://decksmd.app/legal/privacy)。

## 支持

[版本说明](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [翻译指南](./docs/TRANSLATING.md) · [赞助我一杯咖啡](https://www.buymeacoffee.com/dscherdil0)

## 许可证

Decks 构建于 [`@decks/core`](https://github.com/dscherdi/decks-core) 之上，采用 **GNU Affero General Public License v3.0 或更高版本** 授权。Copyright (C) 2026 Xherdi Lika. 详见 [LICENSE](./LICENSE)。
