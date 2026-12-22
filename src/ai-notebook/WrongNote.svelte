<script lang="ts">
  import { I18n, sourceTitle, type AiNotebookSource } from "@decks/core";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";

  /** Why a card may be wrong, the text suggested for it, and the words of its page that show it. */

  interface Props {
    nb: NotebookController;
    row: StagedRow;
    renderMarkdown: RenderMarkdown;
    onOpenPage?: (source: AiNotebookSource, page: number) => void;
  }

  const { nb, row, renderMarkdown, onOpenPage }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));
  const finding = $derived(nb.findingFor(row));
  const suggestion = $derived(nb.suggestionFor(row));
  const newFront = $derived(
    suggestion !== null && suggestion.front !== row.card.front
  );
  const source = $derived(nb.sourceOf(row));
  const page = $derived(row.card.page);
  const place = $derived(
    source
      ? [
          sourceTitle(source),
          page ? I18n.format(g.reader.selectionPage, { page }) : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : ""
  );
</script>

{#snippet excerpt(text: string)}
  <span class="decks-wrong-source-head">
    <span dir="auto">{place}</span>
    {#if onOpenPage && page}<span class="decks-wrong-open">{t.openPage}</span
      >{/if}
  </span>
  <span class="decks-wrong-excerpt" dir="auto" use:md={text}></span>
{/snippet}

{#if finding}
  <section class="decks-wrong" aria-label={t.flags.wrong_fact}>
    <div class="decks-wrong-why">
      <span class="decks-nb-tag decks-nb-tag-warn decks-wrong-chip"
        ><span use:icon={"alert-triangle"}></span>{t.flags.wrong_fact}</span
      >
      <div dir="auto" use:md={finding.wrong}></div>
    </div>
    {#if suggestion}
      <div class="decks-wrong-suggested">
        <div class="decks-wrong-label">
          {newFront ? t.check.suggestedCard : t.check.suggested}
        </div>
        {#if newFront}<div
            class="decks-wrong-front"
            dir="auto"
            use:md={suggestion.front}
          ></div>{/if}
        <div class="decks-wrong-back" dir="auto" use:md={suggestion.back}></div>
      </div>
    {/if}
    {#if finding.excerpt}
      {#if onOpenPage && source && page}
        <button
          class="decks-wrong-source"
          type="button"
          onclick={() => onOpenPage(source, page)}
          >{@render excerpt(finding.excerpt)}</button
        >
      {:else}
        <div class="decks-wrong-source">
          {@render excerpt(finding.excerpt)}
        </div>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .decks-wrong {
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .decks-wrong :global(p) {
    margin: 0;
  }

  .decks-wrong-why {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    line-height: 1.45;
  }

  .decks-wrong-chip {
    min-height: 26px;
    padding: 0 10px;
    gap: 6px;
    font-weight: 600;
  }

  .decks-wrong-chip :global(svg) {
    width: 13px;
    height: 13px;
  }

  .decks-wrong-suggested {
    padding: 12px 14px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-accent-bg);
  }

  .decks-wrong-label {
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    color: var(--text-accent);
  }

  .decks-wrong-front {
    font-weight: 600;
    margin-bottom: 4px;
  }

  .decks-wrong-back {
    font-size: 1.1em;
    font-weight: 500;
    line-height: 1.4;
  }

  .decks-wrong-source {
    display: block;
    width: 100%;
    height: auto;
    padding: 12px 14px;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
    text-align: start;
    white-space: normal;
  }

  button.decks-wrong-source {
    cursor: pointer;
  }

  .decks-wrong-source-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    color: var(--text-muted);
  }

  .decks-wrong-open {
    flex: none;
    font-weight: 500;
    color: var(--text-accent);
  }

  .decks-wrong-excerpt {
    display: block;
    margin-top: 6px;
    line-height: 1.5;
  }

  .decks-wrong-excerpt :global(mark) {
    background: var(--highlight-background, var(--text-highlight-bg));
    color: inherit;
  }
</style>
