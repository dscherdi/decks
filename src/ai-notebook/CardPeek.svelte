<script lang="ts">
  import {
    I18n,
    cardPlace,
    cardStudyLine,
    type AiCitedCard,
    type DeckSourceCard,
  } from "@decks/core";
  import { onMount } from "svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon, isCloze, markdownAction, type RenderMarkdown } from "./ui";

  /** A card of a deck source: beside the citation that opened it, or in a sheet without one. */
  interface Props {
    nb: NotebookController;
    card: Pick<AiCitedCard, "id" | "key">;
    /** The number it is shown under. */
    n: number;
    anchor: HTMLElement | null;
    renderMarkdown: RenderMarkdown;
    onClose: () => void;
    onAsk: () => void;
    onBrowse: (card: DeckSourceCard) => void;
  }

  const { nb, card, n, anchor, renderMarkdown, onClose, onAsk, onBrowse }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  const md = $derived(markdownAction(renderMarkdown));
  const GAP = 8;
  const EDGE = 12;

  let found = $state.raw<DeckSourceCard | null | undefined>(undefined);
  let panel = $state<HTMLElement | null>(null);

  onMount(() => {
    nb.cardOf(card)
      .catch(() => null)
      .then((read) => (found = read));
    if (!anchor || !panel) return;
    const doc = panel.ownerDocument;
    // Maths and pictures change its height after it opens.
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    doc.addEventListener("scroll", place, true);
    doc.addEventListener("pointerdown", away, true);
    return () => {
      observer.disconnect();
      doc.removeEventListener("scroll", place, true);
      doc.removeEventListener("pointerdown", away, true);
    };
  });

  const name = $derived(I18n.format(t.cardNamed, { n }));
  /** A card whose deck was removed from the notebook can only be looked at. */
  const askable = $derived(nb.sources.some((s) => s.key === card.key));

  /** Below the citation, or above it when there is more room, inside the notebook. */
  function place(): void {
    const host = panel?.offsetParent;
    if (!anchor || !panel || !host) return;
    const box = host.getBoundingClientRect();
    const at = anchor.getBoundingClientRect();
    const height = panel.offsetHeight;
    const below = at.bottom - box.top + GAP;
    const above = at.top - box.top - GAP - height;
    const fits = below + height <= box.height - EDGE;
    const left = Math.max(EDGE, Math.min(at.left - box.left, box.width - panel.offsetWidth - EDGE));
    const top = fits || above < EDGE ? Math.max(EDGE, Math.min(below, box.height - height - EDGE)) : above;
    panel.setCssProps({ "--decks-peek-left": `${left}px`, "--decks-peek-top": `${top}px` });
  }

  function away(event: PointerEvent): void {
    if (panel && !event.composedPath().includes(panel)) onClose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onClose()} />

{#snippet content()}
  <div class="decks-nb-peek-head">
    <span class="decks-nb-meta decks-nb-peek-place" dir="auto"
      >{found ? [name, cardPlace(found)].filter(Boolean).join(" · ") : name}</span
    >
    {#if !anchor}
      <button
        class="decks-nb-round"
        type="button"
        aria-label={I18n.t.statistics.screen.close}
        onclick={onClose}><span use:icon={"x"}></span></button
      >
    {/if}
  </div>
  {#if found}
    {@const shown = found}
    <div class="decks-nb-peek-card">
      <div class="decks-nb-peek-front" dir="auto" use:md={shown.front}></div>
      {#if shown.back.trim() && !(isCloze(shown.front) && shown.back === shown.front)}
        <span class="decks-nb-peek-rule" aria-hidden="true"></span>
        <div class="decks-nb-peek-back" dir="auto" use:md={shown.back}></div>
      {/if}
    </div>
    {#if !anchor}<span class="decks-nb-meta">{cardStudyLine(shown)}</span>{/if}
    <div class="decks-nb-peek-acts">
      {#if askable}
        <button class="decks-nb-btn decks-nb-btn-primary" type="button" onclick={onAsk}
          >{t.askThisCard}</button
        >
      {/if}
      <button class="decks-nb-btn" type="button" onclick={() => onBrowse(shown)}
        >{I18n.t.cardBrowser.showInBrowser}</button
      >
    </div>
  {:else if found === null}
    <span class="decks-nb-meta">{t.missingCard}</span>
  {/if}
{/snippet}

{#if anchor}
  <div class="decks-nb-peek" role="dialog" aria-label={name} bind:this={panel}>
    {@render content()}
  </div>
{:else}
  <div
    class="decks-nb-scrim"
    role="presentation"
    onclick={(e) => e.target === e.currentTarget && onClose()}
  >
    <div class="decks-nb-sheet" role="dialog" aria-modal="true" aria-label={name}>
      <div class="decks-nb-grab"></div>
      {@render content()}
    </div>
  </div>
{/if}

<style>
  .decks-nb-peek {
    position: absolute;
    left: var(--decks-peek-left, 0);
    top: var(--decks-peek-top, 0);
    z-index: var(--layer-popover);
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: max-content;
    min-width: 260px;
    max-width: min(380px, calc(100% - 24px));
    max-height: min(420px, calc(100% - 24px));
    padding: 12px 14px 14px;
    border-radius: 12px;
    background: var(--background-primary);
    box-shadow: 0 0 0 1px var(--background-modifier-border), var(--shadow-l);
  }

  .decks-nb-peek-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .decks-nb-peek-place {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .decks-nb-peek-card {
    flex: 0 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }

  .decks-nb-peek-front {
    font-size: var(--font-ui-medium);
    font-weight: 600;
    line-height: 1.45;
  }

  .decks-nb-peek-back {
    font-size: var(--font-ui-medium);
    line-height: 1.5;
  }

  .decks-nb-peek-card :global(p:first-child) {
    margin-top: 0;
  }

  .decks-nb-peek-card :global(p:last-child) {
    margin-bottom: 0;
  }

  .decks-nb-peek-rule {
    display: block;
    height: 1px;
    margin: 10px 0;
    background: var(--background-modifier-border);
  }

  .decks-nb-peek-acts {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
