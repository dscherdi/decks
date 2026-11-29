<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Trasforma le tue note di Obsidian in flashcard. Nessuna sintassi speciale. Nessun mazzo separato da costruire." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · **Italiano** · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Trasforma le tue note di Obsidian in flashcard. Nessuna sintassi speciale. Nessun mazzo separato da costruire.**

> **Novità — [Decks Pro](https://decksmd.app/pricing/)** · Genera schede dai tuoi appunti, dai PDF e dalle diapositive scansionate senza configurare una chiave API. Provalo gratis: circa 100 schede o 10 pagine di PDF, senza carta. Tutto il resto di Decks resta gratuito e la tua chiave API continua a funzionare.

> **Ora su iPhone, iPad e Android — [DecksMD](https://decksmd.app/mobile/)** · Il tuo vault, le tue carte, sul telefono — lo stesso markdown, ripassabile ovunque.
>
> <a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Scarica su App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponibile su Google Play" height="60" align="middle"></a>

Aggiungi il tag `#decks` a un file. Ogni intestazione `##` diventa il fronte di una carta; il testo sottostante diventa il retro. Le tabelle, l'occlusione d'immagine e le evidenziazioni `==cloze==` funzionano allo stesso modo. La pianificazione è gestita da FSRS-6, il moderno algoritmo di ripetizione dilazionata (spaced repetition).

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentazione](https://decksmd.app/docs/) · [Sito web](https://decksmd.app) · [Esplora i mazzi](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Note di rilascio](./release-notes/) · [Offrimi un caffè](https://www.buymeacoffee.com/dscherdil0)

## Perché Decks

- **Le tue note sono già il mazzo.** Tagga un file: ogni intestazione al livello che scegli diventa un fronte e il testo sottostante diventa un retro. Se vieni da Anki, non c'è nulla da scrivere due volte.
- **Quattro formati, nessuna sintassi da imparare.** Intestazioni, tabelle a due colonne, occlusione d'immagine e spazi vuoti `==cloze==` a partire dalle evidenziazioni che già usi.
- **Modalità esame.** Sessioni d'esame con voto, con domande a scelta multipla, a risposta scritta e cloze.
- **Pianificazione nativa FSRS.** Tre profili (Standard / Intensivo / Allenato), target di ritenzione per tag, nessun fardello legato a SM-2.
- **Ottimizzazione dell'algoritmo.** L'ottimizzatore in un clic allena i pesi di FSRS sulla base della tua cronologia di ripasso: una pianificazione migliore per la tua specifica curva dell'oblio, tutto elaborato localmente (client-side).
- **Vera sincronizzazione multi-dispositivo.** Il database si unisce automaticamente tramite iCloud/Dropbox: ripassa su telefono e desktop, senza perdere lo storico.
- **Pensato per il mobile.** Interfaccia di ripasso ottimizzata per il touch, consapevole delle "safe-area", testata quotidianamente sugli smartphone.

## Avvio rapido in 60 secondi

1. Installa **Decks** dai Plugin della Community e abilitalo.
2. Apri qualsiasi nota. Aggiungi `#decks` nel suo frontmatter o come tag nel testo.
3. Scrivi un'intestazione `##`, poi un paragrafo sotto di essa. Ripeti l'operazione per tutte le carte che desideri:

   ```markdown
   ---
   tags: [decks/inglese]
   ---

   ## Cosa significa "Hola" in inglese?

   Hello.

   ## Come si dice "Grazie" in inglese?

   Thank you.
   ```

4. Clicca sull'**icona del cervello** nella barra laterale per aprire il pannello di Decks. Clicca sul tuo file. Inizia a ripassare.

Il nome del file diventa il nome del mazzo. Le carte si sincronizzano automaticamente quando salvi la nota.

## Formati delle carte

Decks supporta quattro modi per scrivere le carte. Scegli quello che meglio si adatta al tuo modo di prendere appunti.

<details>
<summary><b>Intestazione + paragrafo</b> — il formato predefinito. Ogni intestazione al livello configurato (H2 per impostazione predefinita) è un fronte; il corpo sottostante è il retro.</summary>

```markdown
---
tags: [decks/inglese]
---

## Cosa significa "Hola" in inglese?

Hello.

## Come si dice "Grazie" in inglese?

Thank you.
```

Il nome del file diventa il nome del mazzo. Il livello di intestazione è configurabile per profilo (H2 per impostazione predefinita). Le intestazioni di livello superiore a quello configurato non diventano carte: vengono mantenute come percorso breadcrumb (es. `Capitolo 1 > Sezione 2`) allegato a ogni carta per il contesto.

Aggiungi **note** opzionali a una carta intestazione+paragrafo con un commento di Obsidian (`%%un suggerimento%%`) ovunque nel corpo, o dopo un separatore `---` alla fine. Le note vengono mostrate su richiesta (tasto **N**) durante il ripasso.

</details>

<details>
<summary><b>Tabelle</b> — tabelle markdown a due colonne, con una colonna opzionale per le note.</summary>

```markdown
## Concetti

| Domanda               | Risposta                                              |
| --------------------- | ----------------------------------------------------- |
| Cos'è la fotosintesi? | Il processo usato dalle piante per convertire la luce |
| Definisci la gravità  | La forza che attrae gli oggetti l'uno verso l'altro   |
```

- Prima colonna = fronte, seconda colonna = retro. La riga di intestazione viene ignorata.
- Le tabelle devono trovarsi direttamente sotto un'intestazione (senza altri paragrafi intermedi).
- Aggiungi una terza colonna "Note" per suggerimenti/mnemotecniche da visualizzare premendo **N** durante il ripasso.

</details>

<details>
<summary><b>Spazi vuoti (Cloze)</b> — evidenzia il testo con <code>==testo==</code> per oscurarlo.</summary>

```markdown
## Il sistema solare

Il ==Sole== è la stella al centro del nostro sistema solare. Il pianeta più vicino è ==Mercurio==, e il più grande è ==Giove==.
```

Ogni testo evidenziato diventa una carta. Durante il ripasso, lo spazio vuoto attivo viene mostrato come `[...]`; tocca per rivelarlo. Funziona anche all'interno delle celle di una tabella. Ci sono due modalità di contesto per profilo (nascondi o mostra gli altri spazi vuoti). Abilitato di default.

</details>

<details>
<summary><b>Occlusione d'immagine</b> — nascondi regioni di un'immagine e ricorda cosa c'è sotto. Due modi: interattivo (disegnare riquadri) o un elenco numerato.</summary>

**Interattivo (consigliato).** Esegui il comando **«Crea occlusione immagine al cursore»**, scegli un'immagine, poi disegna i riquadri direttamente nell'editor. Inserisci una risposta in Markdown/LaTeX per ogni riquadro, oppure lascialo vuoto per nascondere solo un'etichetta già presente nell'immagine. Viene salvato come un blocco di codice `decks-occlusion` autonomo (le coordinate sono in percentuale, quindi si adatta a qualsiasi dispositivo):

````markdown
```decks-occlusion
image: "[[heart.png]]"
version: 2
masks:
  - id: m1
    x: 12.5
    y: 30
    w: 18
    h: 9.5
    answer: "**Ventricolo** sinistro"
  - id: m2
    x: 55
    y: 22
    w: 14
    h: 8
    answer: ""
```
````

Ogni riquadro è una carta. Durante il ripasso, il riquadro è nascosto sul fronte e rivelato sul retro (con la sua risposta); nella vista di lettura vedi il diagramma completamente etichettato. Modificabile in qualsiasi momento dal pulsante **Modifica** del blocco o dal gestore delle carte.

**Elenco numerato (semplice).** Anche un'immagine incorporata seguita da un elenco numerato funziona:

```markdown
## Ossa del braccio

![[arm_bones.png]]

1. ==Omero==
2. ==Radio==
3. ==Ulna==
```

Ogni elemento dell'elenco è una carta; l'immagine viene mostrata sul fronte e l'elemento corrispondente viene oscurato sul retro.

Entrambi si basano sugli spazi vuoti (cloze), quindi cloze deve essere abilitato nel profilo e il blocco deve trovarsi sotto un'intestazione analizzata.

</details>

<details>
<summary><b>Altro: formato titolo, carte inverse, tag per carta</b></summary>

**Formato titolo** — il nome del file diventa il fronte, l'intero file diventa il retro. Imposta "Titolo" come livello di intestazione nel tuo profilo.

**Carte inverse** — aggiungi `reverse: true` nel frontmatter di un file per generare automaticamente una copia invertita di ogni carta. I progressi vengono monitorati separatamente per ogni direzione.

**Tag per carta** — aggiungi `#tag` direttamente nelle intestazioni (es. `## Cos'è la fotosintesi? #piante #scienza`). I tag vengono rimossi dal fronte visualizzato, mostrati come "chip" durante il ripasso ed ereditati dalle righe delle tabelle e dalle carte inverse. Crea "mazzi filtro" che includono ogni carta con un determinato tag in tutto il tuo vault.

</details>

### Mazzi canvas

Crea carte su un file Canvas di Obsidian (`.canvas`) anziché su un file Markdown. Ogni canvas nella cartella configurata diventa un mazzo; ogni nodo di testo viene analizzato con gli stessi quattro formati di carta sopra. Configura tramite **Impostazioni → Mazzi canvas**: cartella ed etichetta (predefinita `#decks/canvas`). "Vai alla sorgente" durante il ripasso apre il canvas e seleziona il nodo di origine. Alla prima installazione (o aggiornamento) viene creato automaticamente un `Decks — Inizia con canvas.canvas` nella cartella `Canvas decks/`.

**Carte spaziali (Spatial cards)**: collega i nodi di testo con delle frecce — ogni freccia diventa una carta: il nodo di partenza è il fronte (domanda), il nodo di arrivo è il retro (risposta), e l'etichetta della freccia è un suggerimento opzionale. Funzionano catene (A → B → C), relazioni uno-a-molti e molti-a-uno; i nodi non collegati vengono comunque analizzati con i quattro formati sopra. Dettagli in **[decksmd.app/docs/cards/canvas/](https://decksmd.app/docs/cards/canvas/)**.

![Canvas Spatial Cards Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/canvas_spatial_cards_demo.gif)

## Modelli

Renderizza le righe di una tabella tramite un design di carta che crei una sola volta. Scrivilo in HTML/CSS o
Markdown, inserisci i segnaposto `{{Column}}` e collegalo alle tue tabelle con un tag: un modello dà stile a
ogni riga corrispondente.

```decks-html-front
<ruby>{{Word}}<rt>{{Reading}}</rt></ruby>
```

In **Impostazioni → Modelli** scegli una cartella, poi assegna lo stesso tag al file del modello e
all'intestazione della tabella: fatto. I modelli supportano le facce fronte/retro/note in HTML o Markdown,
vengono renderizzati in un ambiente isolato, sanificato e consapevole del tema, ed espongono variabili CSS
(`--padding`, `--align`, `--bg`, …) per il pieno controllo del layout — da comode carte di lettura a design
personalizzati a tutto campo. Le tabelle senza un modello corrispondente usano le colonne normali.

Vedi **[decksmd.app/docs/cards/templates/](https://decksmd.app/docs/cards/templates/)** per la guida completa ed esempi.

## Mazzi d'esame

Esegui un mazzo come esame con voto: un insieme di domande estratte a cui rispondere in un'unica sessione,
in qualsiasi ordine, con un riepilogo dei risultati — e, facoltativamente, un limite di tempo e un punteggio
di superamento — alla fine. Gli esami si abilitano per profilo e aggiungono un solo formato di scrittura:
un'intestazione seguita da un elenco di attività diventa una carta a scelta multipla.

```markdown
## Quale elemento è un gas nobile?

- [ ] Ossigeno
- [x] Argon
- [ ] Azoto
```

`- [x]` contrassegna un'opzione corretta; spuntandone più di una, la domanda diventa a selezione multipla.

- Tagga una nota con il sottotag `exams` del tuo tag dei mazzi (per impostazione predefinita `#decks/exams`)
  per usare il profilo preinstallato **Exams**, oppure attiva **Domande d'esame** in qualsiasi profilo.
- Avvia dal menu del mazzo (**⋮ → Inizia esame**) o cliccando su un mazzo d'esame; una finestra di
  configurazione mostra il numero di domande e ti permette di regolare le impostazioni dell'esame.
- Oltre alla scelta multipla, le carte intestazione-risposta e le righe delle tabelle vengono poste come
  domande a risposta scritta, e le carte cloze mostrano la frase con le evidenziazioni trasformate in spazi
  da compilare.
- Le risposte scritte vengono valutate in modo esatto, con tolleranza per i piccoli errori di battitura o in
  autovalutazione; i valori predefiniti dell'esame (numero di domande, limite di tempo, punteggio di
  superamento, mescolamento, momento del feedback, etichette delle opzioni) risiedono nel profilo.
- Gli esami completati vengono salvati nel database del plugin, si uniscono tra i dispositivi e sono inclusi
  nei backup.

Un mazzo "Esame demo" che mostra ogni formato di domanda viene creato alla prima installazione (o tramite il
comando **Crea mazzo d'esame demo**).

Vedi **[decksmd.app/docs/exams/overview/](https://decksmd.app/docs/exams/overview/)** per le regole di scrittura complete.

## Pianificazione personalizzata

FSRS viene fornito con impostazioni predefinite logiche che funzionano benissimo fin da subito. Una volta accumulate circa 100 revisioni, puoi allenare i 21 pesi dell'algoritmo sulla tua cronologia e ottenere pianificazioni personalizzate per la tua specifica curva dell'oblio, proprio come fa Anki per desktop, ma tutto in locale, senza server e senza telemetria.

**Impostazioni → Ottimizzazione dell'algoritmo → Ottimizza parametri.** L'allenamento richiede pochi secondi per mazzi tipici; vedrai un confronto "log-loss" (prima e dopo). Clicca su "Applica" per usare i pesi allenati o "Scarta" per mantenere le impostazioni predefinite.

## Migrazione da Spaced Repetition

Usi già il plugin **Spaced Repetition**? Puoi passare a Decks **senza perdere le tue carte o la cronologia delle ripetizioni** — e continuare le ripetizioni esattamente da dove le avevi lasciate.

Apri il migratore dalla barra degli strumenti del pannello dei mazzi (l'icona del cubo) oppure esegui il comando **"Migrate from Spaced Repetition plugin"**.

**Le tue note originali non vengono mai toccate.** La migrazione è additiva: scrive nuovi file in una cartella di destinazione che scegli tu (rispecchiando la tua struttura) e lascia le note di origine esattamente come sono. Rieseguire il migratore si limita a sovrascrivere i file che ha generato.

**Come funziona**

1. **Scegli una cartella di origine** da analizzare (oppure lasciala vuota per analizzare l'intero vault) e una cartella di destinazione per l'output. Decks trova ogni nota con carte legacy — su riga singola (`Front :: Back`), invertite (`Front ::: Back`), su più righe (`?` / `??`), cloze (`==…==` / `{{…}}`) — e le ripetizioni dell'intera nota (il tag `#review`).
2. **Ogni nota viene suddivisa in due file puliti.** Un **mazzo di flashcard** (`<Nota> (Flashcard)`) contiene le carte estratte nel formato standard di Decks, mentre una **nota leggibile** conserva il testo — con la sintassi delle carte *normalizzata* in testo normale (`::` / `:::` diventano " — ", `?` / `??` uniscono domanda e risposta e le cloze `==…==` / `{{…}}` vengono ripristinate alla loro risposta). I separatori che hai configurato vengono rispettati, quindi funziona anche se li hai personalizzati. Nulla viene rimosso — la tua nota di lettura resta completa.
3. **I file vengono collegati tra loro nel frontmatter.** La nota leggibile riceve una proprietà `Flashcard` che punta al suo mazzo e una proprietà `Nota di origine` che rimanda all'originale; anche il mazzo riceve una proprietà `Nota di origine`. Se una nota usa già uno di quei nomi di proprietà, il migratore lo sovrascrive invece di creare un duplicato. I tuoi tag vengono preservati — il tag base legacy (es. `#flashcards`) viene tradotto nel tag Decks che hai configurato.
4. **Le carte invertite diventano due carte.** Una carta `Front ::: Back` viene espansa in una carta diretta e una carta invertita nello **stesso** file del mazzo, così ogni direzione viene pianificata in modo indipendente.
5. **La struttura annidata viene appiattita in contesto.** SR tratta le intestazioni superiori e gli elenchi puntati annidati come contesto di una carta. Decks cattura l'intero percorso nel fronte della carta — ad esempio una `Function :: Powerhouse` profondamente annidata diventa `Cell Anatomy > Mitochondria > … > Function` — visualizzato al singolo livello di intestazione del tuo profilo (un H1 isolato che è il titolo della nota viene omesso). Scegli qualsiasi livello tramite i profili preinstallati **Heading 1–6**.
6. **L'instradamento automatico intelligente sceglie il layout migliore.** Le carte brevi su riga singola diventano righe in una **tabella** compatta (niente scorrimento infinito per il vocabolario); le carte su più righe — con blocchi di codice, elenchi o formule matematiche — diventano **intestazioni** così che la loro formattazione sopravviva. Puoi forzare *tutte intestazioni* o *tutte tabelle* nella finestra di dialogo.
7. **Anche le ripetizioni dell'intera nota vengono migrate.** Le note che hai ripetuto nella loro interezza (il tag `#review`) diventano carte Decks in **modalità titolo** (nome del file = fronte, intera nota = retro) sotto un profilo dedicato `…/review`. La loro pianificazione viene letta dal frontmatter `sr-*` della nota o dal suo marcatore a fine file.
8. **Il tuo stato di pianificazione viene tradotto in FSRS-6.** Decks legge i metadati legacy `<!--SR:-->` — SM-2 (`due, interval, ease`) o già FSRS — e li mappa in uno stato di stabilità/difficoltà/scadenza. Le carte invertite mantengono **due cronologie separate** (lettura vs. richiamo), esattamente come le memorizzava il plugin originale.
9. **Un log di ripetizione viene scritto per ogni carta migrata**, così nel momento in cui le carte compaiono in Decks sono già in scadenza alla data corretta con l'intervallo corretto — riprendi, non ricominci.

Scegli un profilo nella finestra di dialogo (o usa quello predefinito) — il suo livello di intestazione e le sue impostazioni di pianificazione vengono applicati ai mazzi migrati.

## Migrazione da Anki

Passi da Anki? Puoi portare l'intera collezione in Decks **senza perdere carte, media o cronologia di ripasso** — e continuare a studiare con FSRS-6.

In Anki, esporta il mazzo (o l'intera collezione) come **`.apkg`** (**File → Esporta**, formato *Pacchetto mazzo Anki*, con **Includi media** e **Includi informazioni di pianificazione** spuntati). Poi apri l'importatore dalla barra degli strumenti del pannello mazzi o esegui il comando **«Import from Anki»**, scegli il file e una cartella di destinazione e importa. Funzionano sia gli export `.apkg` vecchi sia quelli nuovi (compressi).

**La tua collezione di Anki non viene mai toccata.** L'import è additivo: scrive nuovi file in una cartella di destinazione a tua scelta, annidata sotto il tag `#decks/anki`, e lascia il `.apkg` di origine com'è. Reimportare lo stesso file sovrascrive i file generati e aggiorna i loro media — puoi quindi rieseguirlo quando vuoi.

**Come funziona**

1. **Scegli il `.apkg` e una cartella di destinazione.** Decks lo decomprime in memoria, legge la collezione Anki incorporata (formato vecchio o il nuovo compresso) e copia ogni file multimediale referenziato in una cartella `media/` del tuo vault. La gerarchia originale dei mazzi Anki (`Genitore::Figlio`) è mantenuta come cartelle.
2. **Ogni tipo di nota diventa una carta Decks pulita.** Le note di base passano automaticamente tra una **tabella** compatta e le **intestazioni**; le **cloze** diventano evidenziazioni `==…==` — incluse le cloze dentro MathJax `$…$`; le note **multicampo / con modello** ricevono un modello generato automaticamente; e le carte di **occlusione immagine** di Anki arrivano come occlusione nativa di Decks.
3. **Media, matematica e tag vengono mantenuti.** Audio e immagini sono incorporati e vengono riprodotti/renderizzati in ripasso; le immagini mantengono la dimensione originale; LaTeX/MathJax è preservato; i tag di Anki vengono raggruppati e ordinati in sezioni leggibili.
4. **Il tuo stato di pianificazione è tradotto in FSRS-6.** Data di scadenza, intervallo e facilità di ogni carta — più la sua intera cronologia di ripasso di Anki — sono mappati su uno stato stabilità/difficoltà/scadenza e scritti come registro di ripasso, così le carte appaiono **già in scadenza alla data giusta con l'intervallo giusto**. Riprendi, non ricominci.
5. **I mazzi grandi e ricchi di media restano fluidi.** Un mazzo grande viene suddiviso automaticamente in file limitati e organizzati in sottocartelle — per numero di carte e numero di media incorporati — così un mazzo con migliaia di clip audio si apre comunque velocemente in Obsidian. I mazzi più piccoli restano un singolo file.
6. **Lo vedi accadere.** Una barra di avanzamento segue ogni fase — lettura della collezione, scrittura dei mazzi, copia dei media, sincronizzazione e import della cronologia di ripasso — così anche un import grande non sembra mai bloccato.

Scegli un profilo nella finestra (o usa quello predefinito): il suo livello di intestazione e le impostazioni di pianificazione vengono applicati ai mazzi importati, annidati sotto il tag `#decks/anki`.

## Note di rilascio e Supporto

- Le **Note di rilascio** per ogni versione si trovano in [`release-notes/`](./release-notes/).
- **Partecipa su Discord** — [unisciti al server](https://discord.com/channels/686053708261228577/1497268419861418035).
- **Sostieni lo sviluppo** — [Offrimi un caffè](https://www.buymeacoffee.com/dscherdil0).
- **Guida alla traduzione** - [Guida alla traduzione](./docs/TRANSLATING.md).

## Assistenza IA (opzionale)

Funzioni IA opzionali, **disattivate finché non aggiungi una chiave del provider in Impostazioni → IA**:

- **Genera** — crea carte da un prompt (e note/immagini opzionali) e salvale in un nuovo file o in un mazzo esistente come intestazione+paragrafo, tabella o canvas.
- **Rielabora** una carta o un'intera selezione, oppure **dividi** una carta in più carte — rivedi ogni modifica prima di applicarla.

Usa la tua chiave per OpenAI, Anthropic (Claude), Google (Gemini) o un endpoint compatibile con OpenAI/locale. Le chiavi sono salvate localmente in `ai-keys.json` e non vengono mai scritte in `data.json`, quindi non lasciano il dispositivo tramite la sincronizzazione. Nulla viene inviato a un provider se non avvii un'azione; ogni richiesta contiene solo un prompt integrato su come funziona Decks, le tue istruzioni e il contenuto di quell'azione.

![Decks AI Generator](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_ai_generate.gif)

## Basato su

Decks è basato su **[`@decks/core`](https://github.com/dscherdi/decks-core)** — il motore open source (AGPL-3.0) che implementa il parsing, la pianificazione FSRS, la sincronizzazione e l'orchestrazione IA. Il plugin è il guscio specifico per Obsidian che lo avvolge.

## Licenza

Questo progetto è rilasciato sotto la **GNU Affero General Public License v3.0 o successiva**
(AGPL-3.0-or-later).

In breve: sei libero di usare, modificare e distribuire questo software. Tuttavia, se lo modifichi e
distribuisci le tue modifiche — o lo modifichi e lo offri agli utenti tramite una rete — devi rendere il tuo
codice sorgente modificato pubblicamente disponibile sotto la stessa licenza AGPL-3.0.

Copyright (C) 2026 Xherdi Lika. Vedi il file [LICENSE](./LICENSE) per il testo completo.

---

> Questa traduzione è una bozza — correzioni e suggerimenti sono benvenuti nell'issue tracker.
