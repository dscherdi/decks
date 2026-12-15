<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Verwandle deine Obsidian-Notizen in Karteikarten. Keine spezielle Syntax. Kein separater Stapel zum Aufbauen." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · **Deutsch** · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Verwandle deine Obsidian-Notizen in Karteikarten. Keine spezielle Syntax. Kein separater Stapel zum Aufbauen.**

Markiere eine Notiz mit `#decks`. Jede Überschrift wird zur Vorderseite einer Karte und der Text darunter zur Rückseite. Tabellen, `==highlights==` und Bilder funktionieren genauso, und die Wiederholungen werden mit FSRS-7 geplant.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Dokumentation](https://decksmd.app/docs/) · [Website](https://decksmd.app) · [Stapel entdecken](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Versionshinweise](./release-notes/) · [Spendier mir einen Kaffee](https://www.buymeacoffee.com/dscherdil0)

**Auch auf iPhone, iPad und Android.** Die DecksMD-App öffnet denselben Vault, mit denselben Stapeln und einem einzigen Wiederholungsverlauf.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Laden im App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Jetzt bei Google Play" height="60" align="middle"></a>

## Schnellstart

1. Installiere **Decks** aus den Community-Plugins und aktiviere es.
2. Füge `#decks` in das Frontmatter einer Notiz oder als Inline-Tag ein.
3. Schreibe eine `##`-Überschrift mit einem Absatz darunter. Jede davon ist eine Karte:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## Was bedeutet "Hola"?

   Hallo.
   ```

4. Klicke auf das **Hirn-Symbol** in der Seitenleiste und dann auf **Wiederholen**.

Mehr dazu in der [Schnellstart-Anleitung](https://decksmd.app/docs/getting-started/quick-start/).

## Screenshots

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Eine Notiz und ihre Karten nebeneinander"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Deine Stapel: was fällig ist und wie gut du jeden kennst"></td>
  </tr>
  <tr>
    <td align="center">Eine Notiz und ihre Karten nebeneinander</td>
    <td align="center">Deine Stapel: was fällig ist und wie gut du jeden kennst</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Statistiken"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Eine Übungsprüfung"></td>
  </tr>
  <tr>
    <td align="center">Statistiken</td>
    <td align="center">Eine Übungsprüfung</td>
  </tr>
</table>

## Funktionen

- **[Kartenformate](https://decksmd.app/docs/cards/overview/)**: Überschriften, zweispaltige Tabellen, `==cloze==`, Bildverdeckung, [Canvas](https://decksmd.app/docs/cards/canvas/)-Karten und optionale [Inline-Karten](https://decksmd.app/docs/cards/inline/) mit eigenem Trennzeichen.
- **[Abschnittsstapel](https://decksmd.app/docs/organizing/section-decks/)**: Versieh eine einzelne Überschrift statt der ganzen Notiz mit dem Tag, dann wird nur dieser Abschnitt zu Karten.
- **[Prüfungen](https://decksmd.app/docs/exams/overview/)**: Übungsprüfungen aus denselben Notizen, mit Multiple-Choice-, Texteingabe- und Lückentextfragen sowie optionalem Zeitlimit und optionaler Bestehensgrenze.
- **[FSRS-7-Planung](https://decksmd.app/docs/reviewing/scheduling/)**, mit einem [Optimierer](https://decksmd.app/docs/reviewing/optimizer/), der auf deinem Gerät mit deinen eigenen Wiederholungen trainiert.
- **[Profile](https://decksmd.app/docs/organizing/profiles/)** und **[benutzerdefinierte Stapel](https://decksmd.app/docs/organizing/custom-decks/)**: Einstellungen pro Tag und Stapel, die aus Filtern über deinen ganzen Vault entstehen.
- **[Vorlagen](https://decksmd.app/docs/cards/templates/)**: ein Kartendesign für jede Zeile einer Tabelle.
- **[Statistiken](https://decksmd.app/docs/organizing/statistics/)**: Heatmap, Retention, Vorschau, Lernsimulation und mehr.
- **[Synchronisierung](https://decksmd.app/docs/sync/)**: Wiederhole auf mehreren Geräten über iCloud, Obsidian Sync, Dropbox oder Syncthing, und der Verlauf wird zusammengeführt.
- **[Stapelverzeichnis](https://decksmd.app/decks)**: fertige Stapel, die du mit einem Klick hinzufügst.
- **[KI-Unterstützung](https://decksmd.app/docs/ai/)** (optional): Karten generieren, überarbeiten und aufteilen.

## Umstieg von Anki oder Spaced Repetition

Importiere eine Anki-`.apkg` mit ihren Medien und ihrem Wiederholungsverlauf, oder übernimm Karten und Zeitpläne aus dem Plugin Spaced Repetition. Deine Originale werden nie verändert, und die Wiederholungen gehen dort weiter, wo sie aufgehört haben. Siehe [Import & Export](https://decksmd.app/docs/import-export/).

## Netzwerknutzung, Konten und Zahlungen

Decks funktioniert offline und sendet keine Telemetrie. Das Netzwerk nutzt es nur für diese Funktionen:

- **Stapelverzeichnis.** Zum Herunterladen eines Stapels brauchst du ein kostenloses DecksMD-Konto, mit dem du auf der Website angemeldet bist. Das Plugin ruft die Angaben und die Datei des Stapels von `decksmd.app` ab, und ein fehlendes Stapelbild über seinen Inhalts-Hash. Aus deinem Vault wird nichts gesendet. [Nutzungsbedingungen des Stapelverzeichnisses](https://decksmd.app/legal/deck-directory).
- **KI-Funktionen.** Deaktiviert, bis du einen API-Schlüssel hinzufügst oder DecksMD Pro verknüpfst, ein kostenpflichtiges Abonnement mit kostenloser Testphase. Mit deinem eigenen Schlüssel gehen Anfragen direkt an den Anbieter deiner Wahl; mit Pro an das DecksMD-Backend, das deinen Tarif und dein Kontingent lädt, wenn du die Einstellungen öffnest. Eine Anfrage enthält nur das, woran die jeweilige Funktion arbeitet, nie deinen ganzen Vault oder deinen Wiederholungsverlauf.
- **API-Schlüssel** liegen in `ai-keys.json` im Plugin-Ordner, nicht in `data.json`. Ein Dienst, der den ganzen Vault-Ordner synchronisiert, etwa iCloud Drive oder Dropbox, kopiert auch diese Datei; schließe sie dort aus, wenn du das nicht möchtest.
- **Link zur Handy-App.** Die Fußzeile des Decks-Tabs verlinkt auf die Seite der DecksMD-App. Es ist mitgelieferter Text: Um ihn anzuzeigen, wird nichts abgerufen.

Details in der [Datenschutzerklärung](https://decksmd.app/legal/privacy).

## Support

[Versionshinweise](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Übersetzungsleitfaden](./docs/TRANSLATING.md) · [Spendier mir einen Kaffee](https://www.buymeacoffee.com/dscherdil0)

## Lizenz

Decks baut auf [`@decks/core`](https://github.com/dscherdi/decks-core) auf und steht unter der **GNU Affero General Public License v3.0 oder höher**. Copyright (C) 2026 Xherdi Lika. Siehe [LICENSE](./LICENSE).
