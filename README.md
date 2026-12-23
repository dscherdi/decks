<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Turn your Obsidian notes into flashcards. No special syntax. No separate deck to build." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

**English** · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Turn your Obsidian notes into flashcards. No special syntax. No separate deck to build.**

Tag a note with `#decks`. Each heading becomes the front of a card and the text below it the back. Tables, `==highlights==` and images work the same way, and reviews are scheduled with FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentation](https://decksmd.app/docs/) · [Website](https://decksmd.app) · [Explore decks](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Release notes](./release-notes/) · [Buy me a coffee](https://www.buymeacoffee.com/dscherdil0)

**Also on iPhone, iPad and Android.** The DecksMD app opens the same vault, with the same decks and one review history.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Download on the App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Get it on Google Play" height="60" align="middle"></a>

## Quick start

1. Install **Decks** from Community Plugins and enable it.
2. Add `#decks` to a note's frontmatter, or as an inline tag.
3. Write a `##` heading with a paragraph under it. Each one is a card:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## What does "Hola" mean?

   Hello.
   ```

4. Click the **brain icon** in the ribbon and press **Start reviewing**.

More in the [quick start guide](https://decksmd.app/docs/getting-started/quick-start/).

## Screenshots

<p align="center">
  <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="A note and its cards, side by side">
  <br>
  <em>A note and its cards, side by side</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Your decks, what's due and how well you know each">
  <br>
  <em>Your decks, what's due and how well you know each</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/ai-notebook.png" alt="An AI notebook: ask about a PDF and make cards from it">
  <br>
  <em>An AI notebook: ask about a PDF and make cards from it</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Statistics">
  <br>
  <em>Statistics</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="A practice exam">
  <br>
  <em>A practice exam</em>
</p>

## Features

- **[Card formats](https://decksmd.app/docs/cards/overview/)**: headings, two-column tables, `==cloze==`, image occlusion, [canvas](https://decksmd.app/docs/cards/canvas/) cards and optional [inline cards](https://decksmd.app/docs/cards/inline/) with your own delimiter.
- **[Section decks](https://decksmd.app/docs/organizing/section-decks/)**: tag one heading instead of the whole note, and only that section becomes cards.
- **[Exams](https://decksmd.app/docs/exams/overview/)**: practice exams from the same notes, with multiple choice, typed answers and fill-in-the-blank, and an optional time limit and pass score.
- **[FSRS-7 scheduling](https://decksmd.app/docs/reviewing/scheduling/)**, with an [optimizer](https://decksmd.app/docs/reviewing/optimizer/) that trains on your own reviews, on your device.
- **[Study goals](https://decksmd.app/docs/reviewing/study-goals/)**: set a date or a level for a deck, folder or tag, and see how much to study each day.
- **[Profiles](https://decksmd.app/docs/organizing/profiles/)** and **[custom decks](https://decksmd.app/docs/organizing/custom-decks/)**: settings per tag, and decks built from filters across your vault.
- **[Templates](https://decksmd.app/docs/cards/templates/)**: one card design for every row of a table.
- **[Statistics](https://decksmd.app/docs/organizing/statistics/)**: heatmap, retention, forecast, study simulation and more.
- **[Sync](https://decksmd.app/docs/sync/)**: review on several devices through iCloud, Obsidian Sync, Dropbox or Syncthing, and the history merges.
- **[Decks library](https://decksmd.app/decks)**: ready-made decks you add in one click.
- **[AI assistance](https://decksmd.app/docs/ai/)** (optional): generate, rewrite and split cards.

## Coming from Anki or Spaced Repetition

Import an Anki `.apkg` with its media and review history, or migrate cards and schedules from the Spaced Repetition plugin. Your originals are never changed, and reviews resume where they left off. See [Import & export](https://decksmd.app/docs/import-export/).

## Network use, accounts and payments

Decks works offline and sends no telemetry. It uses the network only for these features:

- **Decks library.** Downloading a deck needs no account. The plugin fetches the deck's details and file from `decksmd.app`, and a missing deck image by its content hash. Nothing from your vault is sent. [Decks library terms](https://decksmd.app/legal/deck-directory).
- **AI features.** Off until you add an API key or link DecksMD Pro, which is paid with prepaid credits; new accounts start with free credits. With your own key, requests go straight to the provider you choose; with Pro, to the DecksMD backend, which loads your credit balance when you open the settings. A request carries only what that feature works on, never your whole vault or review history.
- **API keys** are kept in `ai-keys.json` in the plugin folder, not in `data.json`. A service that syncs the whole vault folder, such as iCloud Drive or Dropbox, copies that file too; exclude it there if you don't want that.
- **Link to the phone app.** The Decks tab's footer links to the DecksMD app's page. It is bundled text: nothing is fetched to show it.

Details in the [privacy policy](https://decksmd.app/legal/privacy).

## Support

[Release notes](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Translation guide](./docs/TRANSLATING.md) · [Buy me a coffee](https://www.buymeacoffee.com/dscherdil0)

## License

Decks is built on [`@decks/core`](https://github.com/dscherdi/decks-core) and licensed under the **GNU Affero General Public License v3.0 or later**. Copyright (C) 2026 Xherdi Lika. See [LICENSE](./LICENSE).
