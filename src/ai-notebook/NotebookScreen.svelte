<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { Menu, TFile, type App } from "obsidian";
  import {
    I18n,
    citedNumber,
    sourceTitle,
    type AiCitedCard,
    type AiNotebookSource,
    type DeckSourceCard,
  } from "@decks/core";
  import type { IDatabaseService } from "../database/DatabaseFactory";
  import type { AiGeneratorOptions } from "../components/ai-generator-types";
  import { NotebookController } from "./notebook.svelte";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookSeed } from "./seed";
  import SourcesPanel from "./SourcesPanel.svelte";
  import ChatPanel from "./ChatPanel.svelte";
  import StudioPanel, { type StudioForm } from "./StudioPanel.svelte";
  import SetView from "./SetView.svelte";
  import CoverageView from "./CoverageView.svelte";
  import QuestionsView from "./QuestionsView.svelte";
  import OptionsSheet from "./OptionsSheet.svelte";
  import AddSourceSheet from "./AddSourceSheet.svelte";
  import CardPeek from "./CardPeek.svelte";
  import DeckPickSheet from "./DeckPickSheet.svelte";
  import SourceSheet from "./SourceSheet.svelte";
  import SaveSheet from "./SaveSheet.svelte";
  import ShortSheet from "./ShortSheet.svelte";
  import type { ShortRun } from "./short";
  import CardView from "./CardView.svelte";
  import CreditPill from "./CreditPill.svelte";
  import OneAtATime from "./OneAtATime.svelte";
  import ReaderOverlay from "./ReaderOverlay.svelte";
  import { ConfirmModal } from "../components/ConfirmModal";
  import { icon, type RenderMarkdown } from "./ui";

  interface Props {
    app: App;
    db: IDatabaseService;
    svc: AiGeneratorOptions;
    sessionId: string | null;
    seed: NotebookSeed | null;
    renderMarkdown: RenderMarkdown;
    onBack: () => void;
    onStored: (id: string) => void;
  }

  const {
    app,
    db,
    svc,
    sessionId,
    seed,
    renderMarkdown,
    onBack,
    onStored,
  }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  let root = $state<HTMLElement | null>(null);
  const nb = new NotebookController(app, db, svc, () => root?.doc);

  let width = $state(0);
  const wide = $derived(width >= 1000);

  type Tab = "sources" | "chat" | "studio";
  let tab = $state<Tab>("chat");
  type StudioView =
    | { kind: "list" }
    | { kind: "set"; id: string }
    | { kind: "coverage" }
    | { kind: "questions" };
  let studio = $state<StudioView>({ kind: "list" });
  let form = $state<StudioForm | null>(null);
  let short = $state<ShortRun | null>(null);
  let adding = $state(false);
  /** The deck picker, with whether its Back returns to the add sheet. */
  let picking = $state<{ fromSheet: boolean } | null>(null);
  /** A deck's card, opened from a citation or the deck's list. */
  let cited = $state.raw<{
    id: string;
    key: string;
    n: number;
    anchor: HTMLElement | null;
  } | null>(null);
  let sourceOpen = $state<AiNotebookSource | null>(null);
  let saving = $state<string | null>(null);
  let card = $state<{ setId: string; rowId: string } | null>(null);
  let oneByOne = $state<string | null>(null);
  let reading = $state<{
    source: AiNotebookSource;
    page: number;
    mark: boolean;
  } | null>(null);
  let renaming = $state<string | null>(null);

  const title = $derived(nb.titleOr(t.untitled));
  const openSet = $derived(
    studio.kind === "set" ? nb.setById(studio.id) : undefined
  );
  /** The options take the Studio column where there is one, and a sheet elsewhere. */
  const formInColumn = $derived(wide && form !== null);
  /** Set, coverage and options keep their actions in a bar on the bottom edge, so their column does not scroll. */
  const docked = $derived(studio.kind !== "list" || formInColumn);
  const studioBadge = $derived(
    nb.sets.filter((set) => nb.saveable(set).length > 0).length +
      (nb.run ? 1 : 0)
  );
  const unsaved = $derived(
    nb.session.rows.filter((r) => !r.saved && r.keep).length
  );
  const summary = $derived(
    [
      nb.sources.length === 0
        ? t.fromTopic
        : nb.sources.length === nb.ticked.length
          ? I18n.format(t.sourceCount, { count: nb.sources.length })
          : I18n.format(t.tickedOf, {
              ticked: nb.ticked.length,
              count: nb.sources.length,
            }),
      nb.savedCount > 0
        ? I18n.format(t.savedCount, { count: nb.savedCount })
        : null,
    ]
      .filter(Boolean)
      .join(" · ")
  );

  let observer: ResizeObserver | null = null;
  onMount(() => {
    if (root) {
      observer = new ResizeObserver(() => (width = root?.clientWidth ?? 0));
      observer.observe(root);
      width = root.clientWidth;
    }
    void nb.credits?.refresh();
    void start();
  });

  // What the ticked sources come to, for the estimates.
  $effect(() => {
    if (!nb.credits?.metered) return;
    for (const source of nb.ticked) {
      if (
        nb.store.get(source.key).status === "ready" &&
        !nb.readingFor([source])
      )
        void nb.measure(source);
    }
  });

  onDestroy(() => {
    observer?.disconnect();
    nb.release();
  });

  async function start(): Promise<void> {
    try {
      if (sessionId) await nb.open(sessionId);
      // A note's or deck's own AI actions return to the notebook made over it.
      const reused =
        sessionId || !seed || seed.from || seed.pdfPath
          ? false
          : seed.note
            ? await nb.openNoteNotebook(seed.note)
            : seed.deck
              ? await nb.openDeckNotebook(seed.deck)
              : false;
      if (seed)
        await applySeed(
          reused ? { ...seed, note: undefined, deck: undefined } : seed
        );
    } catch (e) {
      console.warn("Decks: could not open the notebook", e);
    }
    if (tab === "chat" && nb.sources.length === 0)
      tab = seed?.from === "topic" ? "studio" : "sources";
  }

  async function applySeed(s: NotebookSeed): Promise<void> {
    if (s.from === "note" || s.from === "pdf" || s.from === "photos")
      adding = true;
    if (s.from === "topic") form = "flashcards";
    if (s.note) await nb.addNote(s.note);
    if (s.deck) await nb.addDeck(s.deck);
    if (s.pdfPath) {
      const file = app.vault.getAbstractFileByPath(s.pdfPath);
      if (file instanceof TFile)
        await nb.addPdf(await app.vault.readBinary(file), file.name, file.path);
    }
    const source = nb.sources[nb.sources.length - 1];
    if (s.do === "misses" && source) {
      nb.start({
        id: "misses",
        sourceKey: source.key,
        pages: s.pages ?? [],
        terms: s.terms ?? [],
      });
      tab = "studio";
    } else if (s.do === "cards" && nb.ticked.length > 0) {
      await nb.credits?.refresh();
      // With credits the options open instead, which show what the run takes.
      if (nb.credits?.metered) form = "flashcards";
      else
        nb.start({
          id: "flashcards",
          amount: "standard",
          sources: nb.ticked.map((x) => x.key),
        });
      tab = "studio";
    } else if (s.do === "gaps") {
      studio = { kind: "coverage" };
      tab = "studio";
    } else if (s.do === "passage" && source && s.passage) {
      nb.start({
        id: "passage",
        sourceKey: source.key,
        page: null,
        text: s.passage,
      });
      tab = "studio";
    } else if (s.focusSet) {
      studio = { kind: "set", id: s.focusSet };
      tab = "studio";
    }
  }

  // A notebook gets its id on the first write; the tab remembers it so a restart reopens it.
  let told: string | null = null;
  $effect(() => {
    const id = nb.session.id;
    if (!id || id === told || id === sessionId) return;
    told = id;
    onStored(id);
  });

  function showSet(id: string): void {
    form = null;
    studio = { kind: "set", id };
    if (!wide) tab = "studio";
  }

  function openCard(setId: string, rowId: string): void {
    if (nb.setById(setId)) card = { setId, rowId };
  }

  /** The card goes to the chat's message box, where the change is asked for. */
  function changeInChat(
    setId: string,
    row: StagedRow,
    n: number,
    total: number
  ): void {
    nb.attachCard({ setId, rowId: row.id, n, total });
    card = null;
    if (!wide) tab = "chat";
  }

  function showCoverage(): void {
    form = null;
    studio = { kind: "coverage" };
    if (!wide) tab = "studio";
  }

  function showQuestions(): void {
    studio = { kind: "questions" };
    if (!wide) tab = "studio";
  }

  function read(sourceKey: string | null, page = 1, mark = false): void {
    const source =
      nb.sources.find((x) => x.key === sourceKey) ??
      nb.sources.find((x) => x.kind === "pdf");
    if (source?.kind === "pdf" && nb.store.doc(source.key))
      reading = { source, page, mark };
  }

  function openCited(card: AiCitedCard, anchor: HTMLElement): void {
    cited = { id: card.id, key: card.key, n: citedNumber(card), anchor };
  }

  /** The card's number goes to the message box, where the question is typed. */
  function askAboutCited(): void {
    if (!cited) return;
    nb.askAboutCard({ id: cited.id, key: cited.key, n: cited.n });
    cited = null;
    sourceOpen = null;
    if (!wide) tab = "chat";
  }

  function explainCards(key: string, cards: readonly DeckSourceCard[]): void {
    nb.tick(key);
    sourceOpen = null;
    if (!wide) tab = "chat";
    void nb.ask(I18n.format(t.askMissed, { count: cards.length }), {
      cards: cards.map((c) => c.id),
    });
  }

  /** Sources with that page: PDFs using it first, then any long enough; notes by their sections. */
  function pageTargets(page: number): AiNotebookSource[] {
    const inUse = (s: AiNotebookSource): boolean =>
      s.kind === "pdf"
        ? nb.store.doc(s.key) !== null && nb.store.pagesInUse(s).includes(page)
        : s.kind === "note" && nb.store.noteUnits(s).length >= page;
    const inRange = (s: AiNotebookSource): boolean =>
      s.kind === "pdf" && (nb.store.doc(s.key)?.numPages ?? 0) >= page;
    for (const has of [inUse, inRange]) {
      const ticked = nb.ticked.filter(has);
      if (ticked.length > 0) return ticked;
      const any = nb.sources.filter(has);
      if (any.length > 0) return any;
    }
    return [];
  }

  function openAt(source: AiNotebookSource, page: number): void {
    if (source.kind === "pdf") {
      read(source.key, page, true);
      return;
    }
    const heading = nb.store.noteUnits(source)[page - 1]?.heading;
    void app.workspace
      .openLinkText(heading ? `${source.ref}#${heading}` : source.ref, "", "tab")
      .catch(console.error);
  }

  /** A cited page: opens its source there, or asks which source when several have it. */
  function openPage(page: number, anchor: HTMLElement): void {
    const targets = pageTargets(page);
    if (targets.length <= 1) {
      if (targets[0]) openAt(targets[0], page);
      return;
    }
    const menu = new Menu();
    menu.addItem((item) =>
      item.setTitle(I18n.format(t.openPageIn, { page })).setIsLabel(true)
    );
    for (const source of targets) {
      menu.addItem((item) =>
        item
          .setTitle(sourceTitle(source))
          .setIcon(source.kind === "pdf" ? "file-text" : "file")
          .onClick(() => openAt(source, page))
      );
    }
    const box = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: box.left, y: box.bottom + 4 });
  }

  function openMenu(event: MouseEvent): void {
    const menu = new Menu();
    if (nb.sources.some((x) => x.kind === "pdf")) {
      menu.addItem((item) =>
        item
          .setTitle(t.readPdf)
          .setIcon("book-open")
          .onClick(() => read(null))
      );
    }
    menu.addItem((item) =>
      item
        .setTitle(t.menuRename)
        .setIcon("pencil")
        .onClick(() => (renaming = title))
    );
    menu.addItem((item) =>
      item
        .setTitle(t.menuClearChat)
        .setIcon("eraser")
        .setDisabled(!nb.chat.some((c) => c.kind === "question"))
        .onClick(() =>
          new ConfirmModal(app, {
            title: t.menuClearChat,
            message: t.clearChatConfirm,
            confirmText: t.clearChatAction,
            isDanger: true,
            onConfirm: () => nb.clearChat(),
          }).open()
        )
    );
    menu.addItem((item) =>
      item
        .setTitle(t.menuArchive)
        .setIcon("archive")
        .onClick(async () => {
          const id = await nb.session.ensureStored(db).catch(() => null);
          if (id)
            await db
              .updateAiSession(id, { archived: true }, { touch: false })
              .catch(() => {});
          onBack();
        })
    );
    menu.addItem((item) =>
      item
        .setTitle(I18n.format(t.menuClear, { count: unsaved }))
        .setIcon("trash-2")
        .setDisabled(unsaved === 0)
        .onClick(() => nb.clearUnsaved())
    );
    menu.showAtMouseEvent(event);
  }
</script>

<svelte:window
  onkeydown={(e) => e.key === "Escape" && (renaming = null)}
/>

{#snippet studioContent()}
  {#if form && formInColumn}
    <OptionsSheet
      {nb}
      {form}
      panel
      onClose={() => (form = null)}
      onCoverage={showCoverage}
      onShort={(run) => (short = run)}
    />
  {:else if studio.kind === "set" && openSet}
    <SetView
      {nb}
      set={openSet}
      {renderMarkdown}
      onBack={() => (studio = { kind: "list" })}
      onCard={(row) => (card = { setId: openSet.id, rowId: row.id })}
      onOneByOne={() => (oneByOne = openSet.id)}
      onSave={() => (saving = openSet.id)}
      onShort={(run) => (short = run)}
    />
  {:else if studio.kind === "coverage"}
    <CoverageView {nb} {renderMarkdown} onBack={() => (studio = { kind: "list" })} />
  {:else if studio.kind === "questions"}
    <QuestionsView
      {nb}
      onBack={() => (studio = { kind: "list" })}
      onMade={() => (studio = { kind: "list" })}
      onShort={(run) => (short = run)}
    />
  {:else}
    <StudioPanel
      {nb}
      heading={wide}
      onForm={(f) => (form = f)}
      onQuestions={showQuestions}
      onOpenSet={showSet}
      onCoverage={showCoverage}
      onShort={(run) => (short = run)}
    />
  {/if}
{/snippet}

<div class="decks-nb" class:decks-nb-wide={wide} bind:this={root}>
  <header class="decks-nb-head">
    <div class="decks-nb-headrow">
      <button
        class="decks-nb-round"
        type="button"
        aria-label={I18n.t.dashboard.back}
        onclick={onBack}
      >
        <span use:icon={"chevron-left"}></span>
      </button>
      {#if wide}
        <span class="decks-nb-title" dir="auto">{title}</span>
        <span class="decks-nb-meta">{summary}</span>
      {/if}
      <span class="decks-nb-flex"></span>
      <CreditPill credits={nb.credits} />
      <button
        class="decks-nb-round"
        type="button"
        aria-label={t.notebookOptions}
        onclick={openMenu}
      >
        <span use:icon={"more-vertical"}></span>
      </button>
    </div>
    {#if !wide}
      <div class="decks-nb-title" dir="auto">{title}</div>
      <div class="decks-nb-meta">{summary}</div>
      <div class="decks-nb-seg decks-nb-switch" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "sources"}
          onclick={() => (tab = "sources")}>{t.sources}</button
        >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "chat"}
          onclick={() => (tab = "chat")}>{t.chat}</button
        >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "studio"}
          onclick={() => (tab = "studio")}
        >
          {t.studio}{studioBadge > 0 ? ` · ${studioBadge}` : ""}
        </button>
      </div>
    {/if}
  </header>

  {#if wide}
    <div class="decks-nb-columns">
      <aside class="decks-nb-panel decks-nb-col-sources">
        <SourcesPanel
          {nb}
          heading
          onAdd={() => (adding = true)}
          onAddDeck={() => (picking = { fromSheet: false })}
          onSource={(x) => (sourceOpen = x)}
        />
      </aside>
      <main class="decks-nb-panel decks-nb-col-chat">
        <ChatPanel
          {nb}
          {renderMarkdown}
          heading
          onOpenSet={showSet}
          onOpenPage={openPage}
          onOpenCited={openCited}
          onOpenCard={openCard}
        />
      </main>
      <aside class="decks-nb-panel decks-nb-col-studio">
        <div
          class="decks-nb-col-scroll"
          class:decks-nb-col-pad={docked}
          class:decks-nb-col-docked={docked}
        >
          {@render studioContent()}
        </div>
      </aside>
    </div>
  {:else}
    <div
      class="decks-nb-body"
      class:decks-nb-body-chat={tab === "chat"}
      class:decks-nb-body-docked={tab === "studio" && docked}
    >
      {#if tab === "sources"}
        <SourcesPanel
          {nb}
          onAdd={() => (adding = true)}
          onAddDeck={() => (picking = { fromSheet: false })}
          onSource={(x) => (sourceOpen = x)}
        />
      {:else if tab === "chat"}
        <ChatPanel
          {nb}
          {renderMarkdown}
          onOpenSet={showSet}
          onOpenPage={openPage}
          onOpenCited={openCited}
          onOpenCard={openCard}
        />
      {:else}
        {@render studioContent()}
      {/if}
    </div>
  {/if}
  {#if nb.error && !saving && !card}
    <div class="decks-nb-errorline">{nb.error}</div>
  {/if}

  {#if reading}
    <ReaderOverlay
      {nb}
      source={reading.source}
      startPage={reading.page}
      markStartPage={reading.mark}
      onClose={() => (reading = null)}
      onCards={() => {
        reading = null;
        card = null;
        studio = { kind: "list" };
        if (!wide) tab = "studio";
      }}
      onAsked={() => {
        reading = null;
        card = null;
        if (!wide) tab = "chat";
      }}
    />
  {/if}
  {#if oneByOne}
    {@const set = nb.setById(oneByOne)}
    {#if set}
      <OneAtATime
        {nb}
        {set}
        {renderMarkdown}
        onClose={() => (oneByOne = null)}
        onEdit={(row) => (card = { setId: set.id, rowId: row.id })}
      />
    {/if}
  {/if}
  {#if form && !formInColumn}
    <OptionsSheet
      {nb}
      {form}
      onClose={() => !short && (form = null)}
      onCoverage={showCoverage}
      onShort={(run) => (short = run)}
    />
  {/if}
  {#if short && nb.credits}
    {@const pdf = (short.pages ?? 0) > 0 ? short.source : undefined}
    <ShortSheet
      credits={nb.credits}
      run={short}
      onChoosePages={pdf ? () => (sourceOpen = pdf) : undefined}
      onClose={() => (short = null)}
    />
  {/if}
  {#if adding}
    <AddSourceSheet
      {nb}
      onDeck={() => {
        adding = false;
        picking = { fromSheet: true };
      }}
      onClose={() => (adding = false)}
    />
  {/if}
  {#if picking}
    {@const { fromSheet } = picking}
    <DeckPickSheet
      {nb}
      onBack={() => {
        picking = null;
        adding = fromSheet;
      }}
      onClose={() => (picking = null)}
    />
  {/if}
  {#if sourceOpen}
    {@const open = sourceOpen}
    <SourceSheet
      {nb}
      source={open}
      onClose={() => !cited && (sourceOpen = null)}
      onCard={(x) =>
        (cited = { id: x.id, key: open.key, n: x.n, anchor: null })}
      onExplain={(cards) => explainCards(open.key, cards)}
      onRead={(key) => {
        sourceOpen = null;
        read(key);
      }}
    />
  {/if}
  {#if cited}
    {#key cited}
      <CardPeek
        {nb}
        card={cited}
        n={cited.n}
        anchor={cited.anchor}
        {renderMarkdown}
        onClose={() => (cited = null)}
        onAsk={askAboutCited}
        onBrowse={(x) => svc.showCard({ id: x.id, deckId: x.deckId })}
      />
    {/key}
  {/if}
  {#if saving}
    {@const set = nb.setById(saving)}
    {#if set}<SaveSheet
        {nb}
        {set}
        {title}
        onClose={() => (saving = null)}
      />{/if}
  {/if}
  {#if card}
    {@const set = nb.setById(card.setId)}
    {#if set}
      {#key card.rowId}
        <CardView
          {nb}
          {set}
          rowId={card.rowId}
          {renderMarkdown}
          onClose={() => (card = null)}
          onOpenPage={openAt}
          onChange={(row, n, total) => changeInChat(set.id, row, n, total)}
        />
      {/key}
    {/if}
  {/if}
  {#if renaming !== null}
    <div
      class="decks-nb-scrim"
      role="presentation"
      onclick={(e) => e.target === e.currentTarget && (renaming = null)}
    >
      <form
        class="decks-nb-sheet"
        onsubmit={(e) => {
          e.preventDefault();
          nb.rename(renaming ?? "");
          renaming = null;
        }}
      >
        <div class="decks-nb-grab"></div>
        <h3 class="decks-nb-sheet-title">{t.renamePrompt}</h3>
        <input
          class="decks-nb-field"
          type="text"
          bind:value={renaming}
          aria-label={t.renamePrompt}
        />
        <button class="decks-nb-btn decks-nb-btn-primary" type="submit"
          >{t.renameSave}</button
        >
        <button
          class="decks-nb-btn"
          type="button"
          onclick={() => (renaming = null)}>{t.cancel}</button
        >
      </form>
    </div>
  {/if}
</div>

<style>
  .decks-nb {
    padding: 10px 14px 0;
  }

  .decks-nb-wide {
    padding: 12px 12px 12px;
  }

  .decks-nb-head {
    flex: none;
  }

  .decks-nb-headrow {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
  }

  .decks-nb-wide .decks-nb-headrow {
    padding: 0 4px 12px;
  }

  .decks-nb-flex {
    flex: 1;
  }

  .decks-nb-title {
    margin-top: 8px;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
  }

  .decks-nb-wide .decks-nb-title {
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .decks-nb-switch {
    margin: 12px 0 14px;
  }

  .decks-nb-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 16px;
  }

  .decks-nb-body-chat {
    overflow: hidden;
    padding-bottom: 0;
  }

  .decks-nb-body-docked {
    overflow: hidden;
    display: flex;
    flex-direction: column;
    margin: 0 calc(-1 * var(--decks-nb-edge));
    padding: 0 var(--decks-nb-edge);
  }

  .decks-nb-columns {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: var(--decks-nb-gap);
  }

  .decks-nb-col-sources {
    width: 264px;
    flex: none;
    overflow-y: auto;
  }

  .decks-nb-col-chat {
    flex: 1;
    min-width: 0;
    position: relative;
    display: flex;
    flex-direction: column;
  }

  .decks-nb-col-studio {
    width: 340px;
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .decks-nb-col-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 12px;
  }

  .decks-nb-col-pad {
    padding: 12px 12px 0;
  }

  .decks-nb-col-docked {
    --decks-nb-edge: 12px;
    --decks-nb-dock-bg: var(--background-primary);
    --decks-nb-card-bg: var(--background-secondary);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding-bottom: 0;
  }

  .decks-nb-errorline {
    color: var(--text-error);
    font-size: var(--font-ui-small);
    padding: 6px 4px;
  }
</style>
