<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Kthe shënimet e tua të Obsidian në karta (flashcards). Asnjë sintaksë e veçantë. Asnjë pako e veçantë për të krijuar." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · **Shqip** · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Kthe shënimet e tua të Obsidian në karta (flashcards). Asnjë sintaksë e veçantë. Asnjë pako e veçantë për të krijuar.**

Etiketo një shënim me `#decks`. Çdo titull bëhet pjesa e përparme e një karte dhe teksti poshtë tij pjesa e pasme. Tabelat, `==highlights==` dhe imazhet funksionojnë në të njëjtën mënyrë, dhe përsëritjet planifikohen me FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Dokumentacioni](https://decksmd.app/docs/) · [Uebfaqja](https://decksmd.app) · [Eksploro pakot](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Shënimet e versionit](./release-notes/) · [Më bli një kafe](https://www.buymeacoffee.com/dscherdil0)

**Edhe në iPhone, iPad dhe Android.** Aplikacioni DecksMD hap të njëjtën kasafortë, me të njëjtat pako dhe një historik të vetëm përsëritjesh.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Shkarkoje në App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Shkarkoje në Google Play" height="60" align="middle"></a>

## Fillim i shpejtë

1. Instalo **Decks** nga Shtojcat e Komunitetit (Community Plugins) dhe aktivizoje.
2. Shto `#decks` në frontmatter të një shënimi ose si etiketë brenda tekstit.
3. Shkruaj një titull `##` me një paragraf poshtë tij. Secili është një kartë:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## Çfarë do të thotë "Hola"?

   Përshëndetje.
   ```

4. Kliko te **ikona e trurit** në shiritin anësor dhe shtyp **Fillo përsëritjen**.

Më shumë në [udhëzuesin e fillimit të shpejtë](https://decksmd.app/docs/getting-started/quick-start/).

## Pamje nga ekrani

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Një shënim dhe kartat e tij, krah për krah"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Pakot e tua: çfarë duhet përsëritur dhe sa mirë e njeh secilën"></td>
  </tr>
  <tr>
    <td align="center">Një shënim dhe kartat e tij, krah për krah</td>
    <td align="center">Pakot e tua: çfarë duhet përsëritur dhe sa mirë e njeh secilën</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Statistikat"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Një provim praktik"></td>
  </tr>
  <tr>
    <td align="center">Statistikat</td>
    <td align="center">Një provim praktik</td>
  </tr>
</table>

## Veçoritë

- **[Formatet e kartave](https://decksmd.app/docs/cards/overview/)**: tituj, tabela me dy kolona, `==cloze==`, mbulim imazhesh, karta [canvas](https://decksmd.app/docs/cards/canvas/) dhe [karta në rresht](https://decksmd.app/docs/cards/inline/) opsionale me ndarësin tënd.
- **[Pako seksionesh](https://decksmd.app/docs/organizing/section-decks/)**: etiketo një titull të vetëm në vend të gjithë shënimit, dhe vetëm ai seksion bëhet karta.
- **[Provimet](https://decksmd.app/docs/exams/overview/)**: provime praktike nga të njëjtat shënime, me zgjedhje të shumëfishtë, përgjigje të shkruara dhe plotësim boshllëqesh, si dhe një kufi kohor dhe një prag kalimi opsionalë.
- **[Planifikim me FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**, me një [optimizues](https://decksmd.app/docs/reviewing/optimizer/) që trajnohet me përsëritjet e tua, në pajisjen tënde.
- **[Profilet](https://decksmd.app/docs/organizing/profiles/)** dhe **[pakot e personalizuara](https://decksmd.app/docs/organizing/custom-decks/)**: cilësime për çdo etiketë dhe pako të ndërtuara nga filtra në të gjithë kasafortën.
- **[Shabllonet](https://decksmd.app/docs/cards/templates/)**: një dizajn karte për çdo rresht të një tabele.
- **[Statistikat](https://decksmd.app/docs/organizing/statistics/)**: harta e nxehtësisë, mbajtja mend, parashikimi, simulimi i studimit dhe më shumë.
- **[Sinkronizimi](https://decksmd.app/docs/sync/)**: përsërit në disa pajisje përmes iCloud, Obsidian Sync, Dropbox ose Syncthing, dhe historiku bashkohet.
- **[Drejtoria e pakove](https://decksmd.app/decks)**: pako të gatshme që i shton me një klikim.
- **[Ndihma me IA](https://decksmd.app/docs/ai/)** (opsionale): krijo, rishkruaj dhe ndaj karta.

## Po vjen nga Anki ose Spaced Repetition

Importo një `.apkg` të Anki-t me mediat dhe historikun e përsëritjeve, ose migro kartat dhe planifikimet nga shtojca Spaced Repetition. Origjinalet e tua nuk ndryshohen kurrë, dhe përsëritjet vazhdojnë aty ku i le. Shih [Importimi dhe eksportimi](https://decksmd.app/docs/import-export/).

## Përdorimi i rrjetit, llogaritë dhe pagesat

Decks funksionon pa internet dhe nuk dërgon telemetri. Rrjetin e përdor vetëm për këto veçori:

- **Drejtoria e pakove.** Shkarkimi i një pakoje kërkon një llogari falas DecksMD, me hyrje në uebfaqe. Shtojca merr të dhënat dhe skedarin e pakos nga `decksmd.app`, dhe një imazh pakoje që mungon sipas hash-it të përmbajtjes së tij. Asgjë nga kasaforta jote nuk dërgohet. [Kushtet e drejtorisë së pakove](https://decksmd.app/legal/deck-directory).
- **Veçoritë e IA-së.** Të çaktivizuara derisa të shtosh një çelës API ose të lidhësh DecksMD Pro, një abonim me pagesë me provë falas. Me çelësin tënd, kërkesat shkojnë drejtpërdrejt te ofruesi që zgjedh; me Pro, te backend-i i DecksMD, i cili ngarkon planin dhe kuotën tënde kur hap cilësimet. Një kërkesë mbart vetëm atë me të cilën punon ajo veçori, kurrë gjithë kasafortën ose historikun e përsëritjeve.
- **Çelësat API** ruhen në `ai-keys.json` në dosjen e shtojcës, jo në `data.json`. Një shërbim që sinkronizon gjithë dosjen e kasafortës, si iCloud Drive ose Dropbox, e kopjon edhe atë skedar; përjashtoje atje nëse nuk e dëshiron këtë.
- **Lidhja me aplikacionin e telefonit.** Fundi i skedës Decks lidhet me faqen e aplikacionit DecksMD. Është tekst i përfshirë në shtojcë: asgjë nuk shkarkohet për ta shfaqur.

Detaje te [politika e privatësisë](https://decksmd.app/legal/privacy).

## Mbështetja

[Shënimet e versionit](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Udhëzuesi i përkthimit](./docs/TRANSLATING.md) · [Më bli një kafe](https://www.buymeacoffee.com/dscherdil0)

## Licenca

Decks është ndërtuar mbi [`@decks/core`](https://github.com/dscherdi/decks-core) dhe licencohet sipas **GNU Affero General Public License v3.0 ose më vonë**. Copyright (C) 2026 Xherdi Lika. Shih [LICENSE](./LICENSE).
