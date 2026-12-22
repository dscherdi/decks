<script lang="ts">
  import {
    I18n,
    allIds,
    cardListLine,
    cardPlace,
    chapterFacts,
    conceptsByPage,
    deckReadLine,
    missedMost,
    pickState,
    sourceTitle,
    togglePick,
    type AiNotebookSource,
    type ChapterFacts,
    type ChapterNode,
    type DeckSourceCard,
  } from "@decks/core";
  import { TFile } from "obsidian";
  import { openVaultPdf } from "../utils/pdf-open";
  import type { NotebookController } from "./notebook.svelte";
  import { sourceIcon } from "./source-icon";
  import { icon, plainLine } from "./ui";

  interface Props {
    nb: NotebookController;
    source: AiNotebookSource;
    onClose: () => void;
    onRead: (sourceKey: string) => void;
    /** Opens a card of a deck. */
    onCard: (card: DeckSourceCard) => void;
    onExplain: (cards: readonly DeckSourceCard[]) => void;
  }

  const { nb, source, onClose, onRead, onCard, onExplain }: Props = $props();
  const gen = I18n.t.modals.aiGenerator;
  const t = gen.notebook;
  const loaded = $derived(nb.store.get(source.key));
  const live = $derived(nb.sources.find((s) => s.key === source.key) ?? source);
  const inVault = $derived(
    nb.app.vault.getAbstractFileByPath(source.ref) instanceof TFile
  );

  const selected = $derived(new Set(live.selectedIds));
  const chapters = $derived(
    source.kind === "pdf" && loaded.status === "ready" ? loaded.chapters : []
  );
  const cardsByPage = $derived(nb.cardsByPage(live));
  const read = $derived.by(() => {
    const coverage = nb.coverageOf(live);
    return {
      cardsByPage,
      sourcedPages: new Set(nb.store.pagesInUse(live)),
      extracted: coverage.extracted,
      conceptsPerPage: conceptsByPage(coverage.concepts),
    };
  });
  const chosen = $derived(
    chapters.filter((c) => pickState(c, selected) !== "off").length
  );
  const cards = $derived(
    Object.values(cardsByPage).reduce((n, c) => n + c, 0)
  );
  const summary = $derived.by(() => {
    if (loaded.status !== "ready") return "";
    if (deck) return deckReadLine(deck);
    return source.kind === "pdf"
      ? [
          t.kindPdf,
          I18n.format(t.wholePdf, { count: loaded.numPages }),
          I18n.format(t.setCount, { count: cards }),
        ].join(" · ")
      : "";
  });

  // --- A deck's cards ---
  const DECK_ROWS = 100;
  const deck = $derived(source.kind === "deck" ? nb.store.deck(source.key) : null);
  const missed = $derived(
    deck ? missedMost(deck.cards).sort((a, b) => a.n - b.n) : []
  );
  const severalDecks = $derived(
    new Set(deck?.cards.map((c) => c.deckId)).size > 1
  );
  const pictures = $derived(deck?.cards.filter((c) => c.picture).length ?? 0);
  let showAll = $state(false);
  let limit = $state(DECK_ROWS);
  const onlyMissed = $derived(missed.length > 0 && !showAll);
  const listed = $derived(onlyMissed ? missed : (deck?.cards ?? []));

  /** Chapters fold their sections until opened. */
  let opened = $state<Set<string>>(new Set());
  function fold(id: string): void {
    const next = new Set(opened);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    opened = next;
  }

  interface Row {
    node: ChapterNode;
    depth: number;
  }

  function visible(nodes: ChapterNode[], depth = 0): Row[] {
    return nodes.flatMap((node) => [
      { node, depth },
      ...(opened.has(node.id) ? visible(node.children, depth + 1) : []),
    ]);
  }

  const rows = $derived(visible(chapters));

  function pagesOf(node: ChapterNode): string {
    return node.startPage === node.endPage
      ? I18n.format(gen.reader.selectionPage, { page: node.startPage })
      : I18n.format(t.pagesShort, {
          range: `${node.startPage}–${node.endPage}`,
        });
  }

  function metaOf(node: ChapterNode, facts: ChapterFacts, depth: number): string {
    const parts = [pagesOf(node)];
    if (facts.nothingToAsk) parts.push(t.nothingToAsk);
    else if (facts.pages.every((p) => !cardsByPage[p])) parts.push(t.noCardsYet);
    if (depth === 0 && facts.sections > 0) {
      parts.push(
        pickState(node, selected) === "partial"
          ? I18n.format(t.sectionsChosen, {
              chosen: facts.sectionsChosen,
              total: facts.sections,
            })
          : I18n.format(t.sectionCount, { count: facts.sections })
      );
    }
    return parts.join(" · ");
  }

  function openNote(): void {
    void nb.app.workspace.openLinkText(source.ref, "", "tab");
    onClose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onClose()} />

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div
    class="decks-nb-sheet"
    role="dialog"
    aria-modal="true"
    aria-labelledby="decks-nb-src-title"
  >
    <div class="decks-nb-grab"></div>
    <div class="decks-nb-src-head">
      <span class="decks-nb-src-plate" aria-hidden="true"
        ><span
          use:icon={source.kind === "note" ? "sticky-note" : sourceIcon(source)}
        ></span></span
      >
      <div class="decks-nb-src-heading">
        <h3
          id="decks-nb-src-title"
          class="decks-nb-sheet-title decks-nb-src-title"
          dir="auto"
        >
          {sourceTitle(source)}
        </h3>
        {#if summary}<span class="decks-nb-meta">{summary}</span>{/if}
      </div>
      <button class="decks-nb-btn decks-nb-src-done" type="button" onclick={onClose}
        >{t.done}</button
      >
    </div>

    {#if source.kind === "pdf" && loaded.status === "ready"}
      {#if chapters.length > 0}
        <div class="decks-nb-src-chapters">
          <div class="decks-nb-section-head">
            <h4 class="decks-nb-section-title">
              {gen.pdfChapters} · {I18n.format(t.chosenOf, {
                chosen,
                total: chapters.length,
              })}
            </h4>
            <span class="decks-nb-src-tools">
              <button
                class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                type="button"
                onclick={() => nb.setPages(source.key, new Set(allIds(chapters)))}
                >{t.chooseAll}</button
              >
              <button
                class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                type="button"
                onclick={() => nb.setPages(source.key, new Set())}
                >{t.chooseNone}</button
              >
            </span>
          </div>
          <div class="decks-nb-group decks-nb-src-list">
            {#each rows as { node, depth } (node.id)}
              {@const state = pickState(node, selected)}
              {@const facts = chapterFacts(node, selected, read)}
              <div
                class="decks-nb-src-row decks-nb-src-depth-{Math.min(depth, 3)}"
                class:decks-nb-src-muted={facts.nothingToAsk && state === "off"}
              >
                <button
                  class="decks-nb-src-pick"
                  type="button"
                  role="checkbox"
                  aria-checked={state === "partial" ? "mixed" : state === "on"}
                  onclick={() =>
                    nb.setPages(source.key, togglePick(node, selected, chapters))}
                >
                  <span
                    class="decks-nb-src-box"
                    class:decks-nb-src-box-on={state !== "off"}
                    aria-hidden="true"
                  >
                    {#if state === "on"}<span use:icon={"check"}
                      ></span>{:else if state === "partial"}<span
                        use:icon={"minus"}
                      ></span>{/if}
                  </span>
                  <span class="decks-nb-src-text">
                    <span
                      class="decks-nb-src-name"
                      class:decks-nb-src-name-sub={depth > 0}
                      dir="auto">{node.title}</span
                    >
                    <span class="decks-nb-meta"
                      >{metaOf(node, facts, depth)}</span
                    >
                  </span>
                </button>
                {#if depth === 0 && facts.covered && facts.covered.covered > 0}
                  <span class="decks-nb-src-frac"
                    >{facts.covered.covered}/{facts.covered.total}</span
                  >
                {/if}
                {#if node.children.length > 0}
                  <button
                    class="decks-nb-src-fold"
                    type="button"
                    aria-expanded={opened.has(node.id)}
                    aria-label={I18n.format(
                      opened.has(node.id) ? t.hideSections : t.showSections,
                      { title: node.title }
                    )}
                    onclick={() => fold(node.id)}
                    ><span
                      class="decks-nb-flip"
                      use:icon={opened.has(node.id)
                        ? "chevron-down"
                        : "chevron-right"}
                    ></span></button
                  >
                {:else}
                  <span class="decks-nb-src-fold-space"></span>
                {/if}
              </div>
            {/each}
          </div>
          <p class="decks-nb-meta decks-nb-src-lead">
            {chosen === 0 ? t.wholeWhenNone : t.chaptersLead}
          </p>
        </div>
      {/if}
      <div class="decks-nb-src-actions">
        <button class="decks-nb-btn" type="button" onclick={() => onRead(source.key)}>
          <span use:icon={"book-open"}></span>
          {t.readPdf}
        </button>
        {#if inVault}
          <button
            class="decks-nb-btn"
            type="button"
            onclick={() => void openVaultPdf(nb.app, source.ref)}
          >
            <span use:icon={"external-link"}></span>
            {t.open}
          </button>
        {/if}
      </div>
    {:else if source.kind === "pdf" && loaded.status === "missing"}
      <p class="decks-nb-meta">{t.missingPdf}</p>
    {:else if source.kind === "deck"}
      {#if deck && deck.cards.length > 0}
        {#if missed.length > 0}
          <div class="decks-nb-chiprow">
            <button
              class="decks-nb-chip"
              class:decks-nb-chip-on={!onlyMissed}
              class:decks-nb-chip-fill={onlyMissed}
              type="button"
              aria-pressed={!onlyMissed}
              onclick={() => (showAll = true)}
              >{I18n.format(t.allCards, { count: deck.cards.length })}</button
            >
            <button
              class="decks-nb-chip"
              class:decks-nb-chip-on={onlyMissed}
              class:decks-nb-chip-fill={!onlyMissed}
              type="button"
              aria-pressed={onlyMissed}
              onclick={() => (showAll = false)}
              >{I18n.format(t.missedMost, { count: missed.length })}</button
            >
          </div>
        {/if}
        <div class="decks-nb-group decks-nb-src-list decks-nb-src-cards">
          {#each listed.slice(0, limit) as card (card.id)}
            <button
              class="decks-nb-src-card"
              type="button"
              onclick={() => onCard(card)}
            >
              <span class="decks-nb-src-num">{card.n}</span>
              <span class="decks-nb-src-text">
                <span class="decks-nb-src-front" dir="auto"
                  >{plainLine(card.front) || cardPlace(card)}</span
                >
                <span class="decks-nb-meta" dir="auto"
                  >{cardListLine(card, severalDecks)}</span
                >
              </span>
            </button>
          {/each}
          {#if listed.length > limit}
            <button
              class="decks-nb-btn decks-nb-btn-text"
              type="button"
              onclick={() => (limit += DECK_ROWS)}
              >{I18n.format(I18n.t.manager.loadMore, {
                remaining: listed.length - limit,
              })}</button
            >
          {/if}
        </div>
        {#if pictures > 0}
          <p class="decks-nb-meta decks-nb-src-lead">
            {I18n.format(t.unreadable, { count: pictures })}
          </p>
        {/if}
        {#if onlyMissed}
          <button
            class="decks-nb-btn decks-nb-btn-wash"
            type="button"
            disabled={nb.asking || !nb.svc.ask}
            onclick={() => onExplain(missed)}
          >
            <span use:icon={"sparkles"}></span>
            {I18n.format(t.explainThese, { count: missed.length })}
          </button>
        {/if}
      {:else if loaded.status !== "loading"}
        <p class="decks-nb-meta">
          {loaded.status === "missing" ? t.missingDeck : t.emptyDeck}
        </p>
      {/if}
    {:else if source.kind === "photos"}
      <p class="decks-nb-meta">
        {I18n.format(t.photoCount, { count: loaded.images })}
      </p>
    {:else if source.kind === "note"}
      <div class="decks-nb-src-actions">
        <button class="decks-nb-btn" type="button" onclick={openNote}>
          <span use:icon={"external-link"}></span>
          {t.open}
        </button>
      </div>
    {/if}
    <button
      class="decks-nb-src-remove"
      type="button"
      onclick={() => {
        nb.remove(source.key);
        onClose();
      }}
    >
      <span use:icon={"trash-2"}></span>
      {t.removeSource}
    </button>
  </div>
</div>

<style>
  .decks-nb-src-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .decks-nb-src-plate {
    flex: none;
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: var(--decks-nb-accent-bg);
    color: var(--text-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .decks-nb-src-heading {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-src-title {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-src-done {
    flex: none;
    font-weight: 600;
  }

  .decks-nb-src-chapters {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .decks-nb-src-tools {
    display: flex;
    gap: 2px;
  }

  .decks-nb-src-list {
    max-height: 46vh;
    overflow-y: auto;
  }

  /* Its rows keep their height in the sheet's column. */
  .decks-nb-src-cards {
    flex: none;
  }

  .decks-nb-src-card {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    width: 100%;
    height: auto;
    padding: 9px 14px;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-src-card:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-src-num {
    flex: none;
    min-width: 24px;
    font-family: var(--font-monospace);
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-nb-src-front {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-weight: 500;
    line-height: 1.35;
  }

  .decks-nb-src-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 54px;
    padding: 6px 4px 6px 14px;
    box-sizing: border-box;
  }

  .decks-nb-src-depth-1 {
    padding-inline-start: 48px;
  }

  .decks-nb-src-depth-2 {
    padding-inline-start: 82px;
  }

  .decks-nb-src-depth-3 {
    padding-inline-start: 116px;
  }

  .decks-nb-src-muted {
    opacity: 0.6;
  }

  .decks-nb-src-pick {
    flex: 1;
    min-width: 0;
    height: auto;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
    text-align: start;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-src-pick:hover {
    background: transparent;
  }

  .decks-nb-src-box {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 6px;
    border: 1.5px solid var(--text-faint);
    color: var(--text-on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
  }

  .decks-nb-src-box-on {
    border: 0;
    background: var(--interactive-accent);
  }

  .decks-nb-src-box :global(svg) {
    width: 14px;
    height: 14px;
    stroke-width: 3;
  }

  .decks-nb-src-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-src-name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-src-name-sub {
    font-weight: 400;
  }

  .decks-nb-src-frac {
    flex: none;
    font-family: var(--font-monospace);
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-nb-src-fold,
  .decks-nb-src-fold-space {
    flex: none;
    width: 36px;
    height: 36px;
  }

  .decks-nb-src-fold {
    padding: 0;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .decks-nb-src-fold:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-src-lead {
    margin: 2px 2px 0;
    line-height: 1.4;
  }

  .decks-nb-src-actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: 8px;
  }

  .decks-nb-src-remove {
    align-self: center;
    height: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-error);
    font-weight: 500;
    cursor: pointer;
  }

  .decks-nb-src-remove:hover {
    background: var(--background-modifier-hover);
  }
</style>
