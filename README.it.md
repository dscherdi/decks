<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Trasforma le tue note di Obsidian in flashcard. Nessuna sintassi speciale. Nessun mazzo separato da costruire." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · **Italiano** · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Trasforma le tue note di Obsidian in flashcard. Nessuna sintassi speciale. Nessun mazzo separato da costruire.**

Aggiungi il tag `#decks` a una nota. Ogni intestazione diventa il fronte di una carta e il testo sottostante il retro. Tabelle, `==highlights==` e immagini funzionano allo stesso modo, e i ripassi vengono pianificati con FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentazione](https://decksmd.app/docs/) · [Sito web](https://decksmd.app) · [Esplora i mazzi](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Note di rilascio](./release-notes/) · [Offrimi un caffè](https://www.buymeacoffee.com/dscherdil0)

**Anche su iPhone, iPad e Android.** L'app DecksMD apre lo stesso vault, con gli stessi mazzi e un'unica cronologia di ripasso.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Scarica su App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponibile su Google Play" height="60" align="middle"></a>

## Avvio rapido

1. Installa **Decks** dai Plugin della Community e abilitalo.
2. Aggiungi `#decks` al frontmatter di una nota, oppure come tag nel testo.
3. Scrivi un'intestazione `##` con un paragrafo sotto. Ognuna è una carta:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## Cosa significa "Hola"?

   Ciao.
   ```

4. Clicca sull'**icona del cervello** nella barra laterale e premi **Ripassa**.

Altro nella [guida all'avvio rapido](https://decksmd.app/docs/getting-started/quick-start/).

## Screenshot

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Una nota e le sue carte, fianco a fianco"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="I tuoi mazzi: cosa è da ripassare e quanto conosci ciascuno"></td>
  </tr>
  <tr>
    <td align="center">Una nota e le sue carte, fianco a fianco</td>
    <td align="center">I tuoi mazzi: cosa è da ripassare e quanto conosci ciascuno</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Statistiche"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Un esame di prova"></td>
  </tr>
  <tr>
    <td align="center">Statistiche</td>
    <td align="center">Un esame di prova</td>
  </tr>
</table>

## Funzionalità

- **[Formati delle carte](https://decksmd.app/docs/cards/overview/)**: intestazioni, tabelle a due colonne, `==cloze==`, occlusione d'immagine, carte [canvas](https://decksmd.app/docs/cards/canvas/) e [carte in linea](https://decksmd.app/docs/cards/inline/) opzionali con un delimitatore a tua scelta.
- **[Mazzi di sezione](https://decksmd.app/docs/organizing/section-decks/)**: tagga una sola intestazione invece dell'intera nota, e solo quella sezione viene trasformata in carte.
- **[Esami](https://decksmd.app/docs/exams/overview/)**: esami di prova dalle stesse note, con domande a scelta multipla, a risposta scritta e a completamento, e con limite di tempo e punteggio di superamento opzionali.
- **[Pianificazione FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**, con un [ottimizzatore](https://decksmd.app/docs/reviewing/optimizer/) che si allena sui tuoi ripassi, sul tuo dispositivo.
- **[Profili](https://decksmd.app/docs/organizing/profiles/)** e **[mazzi personalizzati](https://decksmd.app/docs/organizing/custom-decks/)**: impostazioni per tag e mazzi costruiti con filtri su tutto il tuo vault.
- **[Modelli](https://decksmd.app/docs/cards/templates/)**: un unico design di carta per ogni riga di una tabella.
- **[Statistiche](https://decksmd.app/docs/organizing/statistics/)**: heatmap, ritenzione, previsione, simulazione dello studio e altro ancora.
- **[Sincronizzazione](https://decksmd.app/docs/sync/)**: ripassa su più dispositivi tramite iCloud, Obsidian Sync, Dropbox o Syncthing, e la cronologia viene unita.
- **[Directory dei mazzi](https://decksmd.app/decks)**: mazzi pronti che aggiungi con un clic.
- **[Assistenza IA](https://decksmd.app/docs/ai/)** (opzionale): genera, riscrivi e dividi le carte.

## Migrazione da Anki o Spaced Repetition

Importa un `.apkg` di Anki con i suoi media e la cronologia di ripasso, oppure migra carte e pianificazioni dal plugin Spaced Repetition. I tuoi originali non vengono mai modificati e i ripassi riprendono da dove li avevi lasciati. Vedi [Importazione ed esportazione](https://decksmd.app/docs/import-export/).

## Uso della rete, account e pagamenti

Decks funziona offline e non invia telemetria. Usa la rete solo per queste funzioni:

- **Directory dei mazzi.** Per scaricare un mazzo serve un account DecksMD gratuito, con l'accesso effettuato sul sito web. Il plugin scarica i dettagli e il file del mazzo da `decksmd.app`, e un'immagine del mazzo mancante tramite l'hash del suo contenuto. Nulla del tuo vault viene inviato. [Termini della directory dei mazzi](https://decksmd.app/legal/deck-directory).
- **Funzioni IA.** Disattivate finché non aggiungi una chiave API o colleghi DecksMD Pro, un abbonamento a pagamento con prova gratuita. Con la tua chiave, le richieste vanno direttamente al provider che scegli; con Pro, al backend di DecksMD, che carica il tuo piano e la tua quota quando apri le impostazioni. Una richiesta contiene solo ciò su cui lavora quella funzione, mai l'intero vault o la cronologia di ripasso.
- **Le chiavi API** sono conservate in `ai-keys.json` nella cartella del plugin, non in `data.json`. Un servizio che sincronizza l'intera cartella del vault, come iCloud Drive o Dropbox, copia anche quel file; escludilo lì se non lo vuoi.
- **Link all'app per telefono.** Il piè di pagina della scheda Decks rimanda alla pagina dell'app DecksMD. È testo incluso nel plugin: per mostrarlo non viene scaricato nulla.

Dettagli nell'[informativa sulla privacy](https://decksmd.app/legal/privacy).

## Supporto

[Note di rilascio](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Guida alla traduzione](./docs/TRANSLATING.md) · [Offrimi un caffè](https://www.buymeacoffee.com/dscherdil0)

## Licenza

Decks è basato su [`@decks/core`](https://github.com/dscherdi/decks-core) ed è rilasciato sotto la **GNU Affero General Public License v3.0 o successiva**. Copyright (C) 2026 Xherdi Lika. Vedi [LICENSE](./LICENSE).
