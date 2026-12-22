<script lang="ts">
  import {
    I18n,
    passageSource,
    sourceTitle,
    type AiNotebookSource,
    type PassageText,
  } from "@decks/core";
  import PdfPagesView from "../components/PdfPagesView.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    source: AiNotebookSource;
    startPage: number;
    markStartPage?: boolean;
    onClose: () => void;
    onCards: () => void;
    onAsked: () => void;
  }

  const {
    nb,
    source,
    startPage,
    markStartPage = false,
    onClose,
    onCards,
    onAsked,
  }: Props = $props();
  const doc = $derived(nb.store.doc(source.key));
  let busy = $state<"ask" | "cards" | null>(null);

  async function ask(passage: PassageText, question: string): Promise<void> {
    busy = "ask";
    try {
      await nb.askAbout(passage, question);
      onAsked();
    } finally {
      busy = null;
    }
  }

  function makeCards(passage: PassageText): void {
    nb.start({
      id: "passage",
      sourceKey: source.key,
      page: passage.page,
      text: passageSource(passage),
    });
    onCards();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onClose()} />

<div class="decks-nb-reader">
  <header class="decks-nb-reader-head">
    <button
      class="decks-nb-round"
      type="button"
      aria-label={I18n.t.modals.aiGenerator.notebook.close}
      onclick={onClose}
    >
      <span use:icon={"x"}></span>
    </button>
    <span class="decks-nb-reader-title" dir="auto">{sourceTitle(source)}</span>
  </header>
  {#if doc}
    <div class="decks-nb-reader-pages">
      <PdfPagesView
        {doc}
        cardsByPage={nb.cardsByPage(source)}
        {startPage}
        {markStartPage}
        {busy}
        askAvailable={Boolean(nb.svc.ask)}
        onAsk={(passage, question) => void ask(passage, question)}
        onMakeCards={makeCards}
      />
    </div>
  {/if}
</div>

<style>
  .decks-nb-reader {
    position: absolute;
    inset: 0;
    z-index: 17;
    display: flex;
    flex-direction: column;
    background: var(--background-secondary);
  }

  .decks-nb-reader-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
  }

  .decks-nb-reader-title {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-reader-pages {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
