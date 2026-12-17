<script lang="ts">
  import { I18n, sourceTitle, type AiNotebookSource } from "@decks/core";
  import { TFile } from "obsidian";
  import ChapterPanel from "../components/ChapterPanel.svelte";
  import { openVaultPdf } from "../utils/pdf-open";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    source: AiNotebookSource;
    onClose: () => void;
    onRead: (sourceKey: string) => void;
  }

  const { nb, source, onClose, onRead }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  const loaded = $derived(nb.store.get(source.key));
  const live = $derived(nb.sources.find((s) => s.key === source.key) ?? source);
  const inVault = $derived(
    nb.app.vault.getAbstractFileByPath(source.ref) instanceof TFile
  );

  function openNote(): void {
    void nb.app.workspace.openLinkText(source.ref, "", "tab");
    onClose();
  }

  function gaps(pages: number[]): void {
    if (pages.length === 0) return;
    nb.start({ id: "fill_gaps", sourceKey: source.key, ideas: [], pages });
    onClose();
  }
</script>

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div class="decks-nb-sheet" role="dialog" aria-modal="true">
    <div class="decks-nb-grab"></div>
    <h3 class="decks-nb-sheet-title" dir="auto">{sourceTitle(source)}</h3>
    {#if source.kind === "pdf" && loaded.status === "ready"}
      <div class="decks-nb-outline">
        <ChapterPanel
          chapters={loaded.chapters}
          selectedIds={new Set(live.selectedIds)}
          cardsByPage={nb.cardsByPage(live)}
          sourcedPages={new Set(nb.store.pagesInUse(live))}
          onGenerateForGaps={gaps}
          onSelectionChange={(next) => nb.setPages(source.key, next)}
        />
      </div>
      <div class="decks-nb-chiprow">
        <button
          class="decks-nb-btn"
          type="button"
          onclick={() => onRead(source.key)}
        >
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
    {:else if source.kind === "photos"}
      <p class="decks-nb-meta">
        {I18n.format(t.photoCount, { count: loaded.images })}
      </p>
    {:else if source.kind === "note"}
      <button class="decks-nb-btn" type="button" onclick={openNote}>
        <span use:icon={"external-link"}></span>
        {t.open}
      </button>
    {/if}
    <button
      class="decks-nb-btn decks-nb-remove"
      type="button"
      onclick={() => {
        nb.remove(source.key);
        onClose();
      }}
    >
      <span use:icon={"trash-2"}></span>
      {t.removeSource}
    </button>
    <button
      class="decks-nb-btn decks-nb-btn-primary"
      type="button"
      onclick={onClose}>{t.done}</button
    >
  </div>
</div>

<style>
  .decks-nb-outline {
    max-height: 50vh;
    overflow-y: auto;
  }

  .decks-nb-remove {
    color: var(--text-error);
  }
</style>
