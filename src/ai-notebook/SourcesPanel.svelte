<script lang="ts">
  import {
    I18n,
    sourceTitle,
    type AiNotebookSource,
    type ChapterNode,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    onAdd: () => void;
    onSource: (source: AiNotebookSource) => void;
    heading?: boolean;
  }

  const { nb, onAdd, onSource, heading = false }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;

  function iconOf(source: AiNotebookSource): string {
    return source.kind === "pdf"
      ? "file-text"
      : source.kind === "photos"
        ? "image"
        : "file";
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
            ><span use:icon={iconOf(source)}></span></span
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
  <p class="decks-nb-meta decks-nb-hint">
    {nb.sources.length > 0 ? t.sourcesHint : t.emptySources}
  </p>
  {#if !heading || nb.sources.length === 0}
    <button class="decks-nb-btn decks-nb-add" type="button" onclick={onAdd}>
      <span use:icon={"plus"}></span>
      {t.addSource}
    </button>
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
</style>
