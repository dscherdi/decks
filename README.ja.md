<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Obsidianのノートをフラッシュカードに。特別な構文は不要。個別のデッキを作成する必要もありません。" width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · **日本語**

**Obsidianのノートをフラッシュカードに。特別な構文は不要。個別のデッキを作成する必要もありません。**

ノートに `#decks` のタグを付けます。各見出しがカードの表面に、その下のテキストが裏面になります。テーブル、`==highlights==`、画像も同じように機能し、復習は FSRS-7 でスケジュールされます。

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[ドキュメント](https://decksmd.app/docs/) · [ウェブサイト](https://decksmd.app) · [デッキを探す](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [リリースノート](./release-notes/) · [開発者を支援 (Buy me a coffee)](https://www.buymeacoffee.com/dscherdil0)

**iPhone、iPad、Android にも対応。** DecksMD アプリは同じ Vault を開きます。デッキも同じで、復習履歴も一つです。

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="App Store からダウンロード" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Google Play で手に入れよう" height="60" align="middle"></a>

## クイックスタート

1. コミュニティプラグインから **Decks** をインストールし、有効化します。
2. ノートのフロントマター、またはインラインタグとして `#decks` を追加します。
3. `##` の見出しを書き、その下に段落を書きます。それぞれが 1 枚のカードになります：

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## 「Hola」とはどういう意味ですか？

   こんにちは。
   ```

4. リボンにある **脳のアイコン** をクリックし、**復習を始める** を押します。

詳しくは [クイックスタートガイド](https://decksmd.app/docs/getting-started/quick-start/) を参照してください。

## スクリーンショット

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="ノートとそのカードを並べて表示"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="デッキ一覧：今日の復習と各デッキの習熟度"></td>
  </tr>
  <tr>
    <td align="center">ノートとそのカードを並べて表示</td>
    <td align="center">デッキ一覧：今日の復習と各デッキの習熟度</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="統計"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="模擬試験"></td>
  </tr>
  <tr>
    <td align="center">統計</td>
    <td align="center">模擬試験</td>
  </tr>
</table>

## 機能

- **[カードのフォーマット](https://decksmd.app/docs/cards/overview/)**：見出し、2 列のテーブル、`==cloze==`、画像の穴埋め、[canvas](https://decksmd.app/docs/cards/canvas/) カード、そして独自の区切り文字を使う任意の [インラインカード](https://decksmd.app/docs/cards/inline/)。
- **[セクションデッキ](https://decksmd.app/docs/organizing/section-decks/)**：ノート全体ではなく 1 つの見出しにタグを付けると、そのセクションだけがカードになります。
- **[試験](https://decksmd.app/docs/exams/overview/)**：同じノートから作る模擬試験。選択式、入力式、穴埋め問題に対応し、任意で制限時間と合格点も設定できます。
- **[FSRS-7 によるスケジュール管理](https://decksmd.app/docs/reviewing/scheduling/)**。あなた自身の復習をもとにデバイス上でトレーニングする [オプティマイザー](https://decksmd.app/docs/reviewing/optimizer/) 付き。
- **[プロファイル](https://decksmd.app/docs/organizing/profiles/)** と **[カスタムデッキ](https://decksmd.app/docs/organizing/custom-decks/)**：タグごとの設定と、Vault 全体からフィルターで作るデッキ。
- **[テンプレート](https://decksmd.app/docs/cards/templates/)**：表のすべての行に使える 1 つのカードデザイン。
- **[統計](https://decksmd.app/docs/organizing/statistics/)**：ヒートマップ、定着率、予測、学習シミュレーションなど。
- **[同期](https://decksmd.app/docs/sync/)**：iCloud、Obsidian Sync、Dropbox、Syncthing を通じて複数のデバイスで復習でき、履歴はマージされます。
- **[デッキディレクトリ](https://decksmd.app/decks)**：ワンクリックで追加できる既製のデッキ。
- **[AI アシスト](https://decksmd.app/docs/ai/)**（任意）：カードの生成、書き直し、分割。

## Anki または Spaced Repetition から移行する

Anki の `.apkg` をメディアと復習履歴ごとインポートするか、Spaced Repetition プラグインからカードとスケジュールを移行できます。元のファイルが変更されることはなく、復習は中断したところから再開されます。[インポートとエクスポート](https://decksmd.app/docs/import-export/) を参照してください。

## ネットワークの使用、アカウント、支払い

Decks はオフラインで動作し、テレメトリーを送信しません。ネットワークを使うのは次の機能だけです：

- **デッキディレクトリ。** デッキのダウンロードには、ウェブサイトでサインインした無料の DecksMD アカウントが必要です。プラグインはデッキの詳細とファイルを `decksmd.app` から取得し、欠けているデッキ画像はそのコンテンツハッシュで取得します。Vault の内容は何も送信されません。[デッキディレクトリ利用規約](https://decksmd.app/legal/deck-directory)。
- **AI 機能。** API キーを追加するか、無料トライアル付きの有料サブスクリプションである DecksMD Pro を連携するまでは無効です。自分のキーを使う場合、リクエストは選んだプロバイダーに直接送られます。Pro の場合は DecksMD のバックエンドに送られ、設定を開いたときにはプランと利用枠もバックエンドから読み込まれます。リクエストに含まれるのはその機能が扱う内容だけで、Vault 全体や復習履歴が含まれることはありません。
- **API キー** はプラグインフォルダーの `ai-keys.json` に保存され、`data.json` には保存されません。iCloud Drive や Dropbox のように Vault フォルダー全体を同期するサービスは、このファイルもコピーします。それを望まない場合は、そのサービス側で除外してください。
- **スマホアプリへのリンク。** Decks タブのフッターには DecksMD アプリのページへのリンクがあります。これはプラグインに同梱されたテキストで、表示のために何かを取得することはありません。

詳細は [プライバシーポリシー](https://decksmd.app/legal/privacy) をご覧ください。

## サポート

[リリースノート](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [翻訳ガイド](./docs/TRANSLATING.md) · [開発者を支援 (Buy me a coffee)](https://www.buymeacoffee.com/dscherdil0)

## ライセンス

Decks は [`@decks/core`](https://github.com/dscherdi/decks-core) の上に構築されており、**GNU Affero General Public License v3.0 以降** の下でライセンスされています。Copyright (C) 2026 Xherdi Lika. [LICENSE](./LICENSE) を参照してください。
