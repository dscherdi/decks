<script lang="ts">
  import {
    I18n,
    sourceTitle,
    type AiNotebookSource,
    type ChapterNode,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";
  import {
    pdfTooLarge,
    photosLabel,
    pickVaultImage,
    pickVaultPdf,
  } from "./source-pickers";
  import { sourceIcon } from "./source-icon";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    onAdd: () => void;
    onAddDeck: () => void;
    onSource: (source: AiNotebookSource) => void;
    heading?: boolean;
  }

  const { nb, onAdd, onAddDeck, onSource, heading = false }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  let busy = $state(false);

  async function adding(work: () => Promise<void>): Promise<void> {
    busy = true;
    await work().catch(console.error);
    busy = false;
  }

  function addPdf(): void {
    pickVaultPdf(nb.app, (bytes, file) => {
      const tooLarge = pdfTooLarge(bytes);
      if (tooLarge) nb.error = tooLarge;
      else void adding(() => nb.addPdf(bytes, file.name, file.path));
    });
  }

  function addPhoto(): void {
    pickVaultImage(nb.app, [], (file) => {
      void adding(() => nb.addImages([file.path], photosLabel()));
    });
  }

  function inUse(source: AiNotebookSource, chapter: ChapterNode): boolean {
    if (source.selectedIds.length === 0) return true;
    const ids = new Set(source.selectedIds);
    const walk = (node: ChapterNode): boolean =>
      ids.has(node.id) || node.children.some(walk);
    return walk(chapter);
  }

  function covered(source: AiNotebookSource, chapter: ChapterNode): number {
    const counts = nb.cardsByPage(source);
    let n = 0;
    for (let p = chapter.startPage; p <= chapter.endPage; p++)
      if (counts[p]) n++;
    return n;
  }

  function meta(source: AiNotebookSource): string {
    const loaded = nb.store.get(source.key);
    if (loaded.status === "loading") return "…";
    if (source.kind === "deck") {
      if (loaded.status === "missing") return t.missingDeck;
      const count = nb.store.deck(source.key)?.cards.length ?? 0;
      if (count === 0) return t.emptyDeck;
      const deck = I18n.format(t.deckCards, { count });
      return source.ticked ? deck : `${deck} · ${t.notInUse}`;
    }
    if (loaded.status === "missing") return t.missingPdf;
    const what =
      source.kind === "photos"
        ? I18n.format(t.photoCount, { count: source.selectedIds.length })
        : source.kind === "note"
          ? I18n.format(t.noteSections, {
              count: nb.store.noteUnits(source).length,
            })
          : nb.store.pagesInUse(source).length === loaded.numPages
            ? I18n.format(t.wholePdf, { count: loaded.numPages })
            : I18n.format(t.pagesInUse, {
                used: nb.store.pagesInUse(source).length,
                total: loaded.numPages,
              });
    return source.ticked ? what : `${what} · ${t.notInUse}`;
  }

  function extracting(source: AiNotebookSource): string | null {
    const progress = nb.coverageOf(source).progress;
    return progress
      ? I18n.format(I18n.t.modals.aiGenerator.coverage.progress, {
          done: progress.done,
          total: progress.total,
          count: progress.found,
        })
      : null;
  }
</script>

<div class="decks-nb-sources">
  {#if heading}
    <div class="decks-nb-colhead">
      <span class="decks-nb-coltitle">{t.sources}</span>
      <button
        class="decks-nb-round"
        type="button"
        aria-label={t.addSource}
        onclick={onAdd}
      >
        <span use:icon={"plus"}></span>
      </button>
    </div>
  {/if}
  {#if nb.sources.length === 0}
    <section class="decks-nb-nosrc">
      <span class="decks-nb-plate decks-nb-nosrc-plate"
        ><span use:icon={"file-plus"}></span></span
      >
      <h2 class="decks-nb-nosrc-title">{t.emptySourcesTitle}</h2>
      <p class="decks-nb-meta decks-nb-nosrc-body">{t.emptySources}</p>
    </section>
    <div class="decks-nb-nosrc-tiles">
      <button
        class="decks-nb-nosrc-tile"
        type="button"
        disabled={busy}
        onclick={onAdd}><span use:icon={"pencil"}></span>{t.kindNotes}</button
      >
      <button
        class="decks-nb-nosrc-tile"
        type="button"
        disabled={busy}
        onclick={addPdf}><span use:icon={"file-text"}></span>{t.kindPdf}</button
      >
      <button
        class="decks-nb-nosrc-tile"
        type="button"
        disabled={busy}
        onclick={onAddDeck}><span use:icon={"layers"}></span>{t.kindDeck}</button
      >
      <button
        class="decks-nb-nosrc-tile"
        type="button"
        disabled={busy}
        onclick={addPhoto}
        ><span use:icon={"image"}></span>{t.kindPhotos}</button
      >
    </div>
  {:else}
  <div class="decks-nb-srclist" class:decks-nb-srclist-card={!heading}>
    {#each nb.sources as source (source.key)}
      {@const loaded = nb.store.get(source.key)}
      <div
        class="decks-nb-src"
        class:decks-nb-src-on={source.ticked && heading}
      >
        <button
          class="decks-nb-src-hit"
          type="button"
          onclick={() => onSource(source)}
        >
          <span
            class="decks-nb-plate"
            class:decks-nb-plate-muted={!source.ticked}
            ><span use:icon={sourceIcon(source)}></span></span
          >
          <span class="decks-nb-src-text">
            <span
              class="decks-nb-src-name"
              class:decks-nb-src-off={!source.ticked}
              dir="auto">{sourceTitle(source)}</span
            >
            <span class="decks-nb-meta"
              >{extracting(source) ?? meta(source)}</span
            >
          </span>
        </button>
        <button
          class="decks-nb-check"
          class:decks-nb-check-on={source.ticked}
          type="button"
          role="checkbox"
          aria-checked={source.ticked}
          aria-label={sourceTitle(source)}
          onclick={() => nb.toggle(source.key)}
        >
          {#if source.ticked}<span use:icon={"check"}></span>{/if}
        </button>
      </div>
      {#if source.ticked && source.kind === "pdf" && loaded.chapters.length > 0}
        <div class="decks-nb-chapters">
          {#each loaded.chapters.slice(0, 8) as chapter (chapter.id)}
            {@const pages = chapter.endPage - chapter.startPage + 1}
            {#if inUse(source, chapter)}
              {@const n = covered(source, chapter)}
              <div>
                <div class="decks-nb-chapter-line">
                  <span class="decks-nb-chapter-title" dir="auto"
                    >{chapter.title}</span
                  >
                  <span class="decks-nb-meta"
                    >{I18n.format(t.chapterPages, {
                      covered: n,
                      total: pages,
                    })}</span
                  >
                </div>
                <div class="decks-nb-bar">
                  <span
                    style:width="{Math.round((n / Math.max(1, pages)) * 100)}%"
                  ></span>
                </div>
              </div>
            {:else}
              <div class="decks-nb-chapter-line decks-nb-chapter-off">
                <span class="decks-nb-chapter-title" dir="auto"
                  >{chapter.title}</span
                >
                <span>{t.notInUse}</span>
              </div>
            {/if}
          {/each}
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => onSource(source)}
          >
            {t.choosePages} · {t.readPdf}
          </button>
        </div>
      {/if}
    {/each}
  </div>
  <p class="decks-nb-meta decks-nb-hint">{t.sourcesHint}</p>
  {#if !heading}
    <button class="decks-nb-btn decks-nb-add" type="button" onclick={onAdd}>
      <span use:icon={"plus"}></span>
      {t.addSource}
    </button>
  {/if}
  {/if}
</div>

<style>
  .decks-nb-sources {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
  }

  .decks-nb-colhead {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 12px 2px 16px;
  }

  .decks-nb-coltitle {
    flex: 1;
    font-weight: 600;
  }

  .decks-nb-srclist {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 8px;
  }

  .decks-nb-srclist-card {
    background: var(--background-primary);
    border-radius: var(--decks-nb-radius);
    box-shadow: var(--decks-nb-ring);
    padding: 6px;
  }

  .decks-nb-src {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 8px 2px 2px;
    border-radius: var(--radius-m);
  }

  .decks-nb-src-on {
    background: var(--decks-nb-accent-bg);
  }

  .decks-nb-src-hit {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    border: 0;
    background: transparent;
    box-shadow: none;
    height: auto;
    color: inherit;
    text-align: start;
    padding: 4px;
    cursor: pointer;
  }

  .decks-nb-src-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .decks-nb-src-name {
    font-weight: 600;
    font-size: var(--font-ui-small);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-src-off {
    color: var(--text-muted);
  }

  .decks-nb-chapters {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 4px 12px 10px 54px;
  }

  .decks-nb-chapter-line {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--font-ui-small);
    margin-bottom: 4px;
    white-space: nowrap;
  }

  .decks-nb-chapter-title {
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .decks-nb-chapter-off {
    color: var(--text-faint);
    margin-bottom: 0;
  }

  .decks-nb-hint {
    margin: 0;
    padding: 0 14px;
  }

  .decks-nb-add {
    align-self: flex-start;
    margin: 0 8px;
  }

  .decks-nb-nosrc {
    margin: 24px 12px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
  }

  .decks-nb-nosrc-plate {
    width: 52px;
    height: 52px;
    border-radius: 16px;
  }

  .decks-nb-nosrc .decks-nb-nosrc-plate :global(svg) {
    width: 24px;
    height: 24px;
  }

  .decks-nb-nosrc-title {
    margin: 4px 0 0;
    font-size: var(--font-ui-large);
    font-weight: 600;
    line-height: 1.3;
    text-wrap: balance;
  }

  .decks-nb-nosrc-body {
    margin: 0;
    max-width: 300px;
  }

  .decks-nb-colhead ~ .decks-nb-nosrc {
    margin-top: 12px;
  }

  .decks-nb-colhead ~ .decks-nb-nosrc .decks-nb-nosrc-title {
    font-size: var(--font-ui-medium);
  }

  .decks-nb-nosrc-tiles {
    margin: 8px 0 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .decks-nb-colhead ~ .decks-nb-nosrc-tiles {
    margin: 4px 12px 12px;
  }

  .decks-nb-nosrc-tile {
    min-height: 76px;
    height: auto;
    padding: 8px 4px;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    color: var(--text-normal);
    font-weight: 500;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    white-space: normal;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .decks-nb-nosrc-tile :global(svg) {
    width: 20px;
    height: 20px;
    color: var(--text-accent);
  }

  .decks-nb-colhead ~ .decks-nb-nosrc-tiles .decks-nb-nosrc-tile {
    min-height: 68px;
    background: var(--background-secondary);
    box-shadow: none;
    font-size: var(--font-ui-small);
  }

  .decks-nb-nosrc-tile:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
