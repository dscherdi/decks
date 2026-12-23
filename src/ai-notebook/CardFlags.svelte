<script lang="ts">
  import {
    I18n,
    INVALID_QUESTION_FIXES,
    isScenarioCard,
    worthOf,
    type FixAction,
  } from "@decks/core";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    row: StagedRow;
    /** Opens a card that waits for a decision beside what was said about it. */
    onCompare?: () => void;
  }

  const { nb, row, onCompare }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  const fix = $derived(nb.fixFor(row));
  const worth = $derived(nb.worthFor(row));
  const format = $derived(row.saved ? [] : nb.session.formatOf(row));
  const busy = $derived(nb.fixing.has(row.id));
  const bad = $derived.by(() => {
    const check = nb.session.checkOf(row);
    if (!check || check.valid) return null;
    return g.invalidReasons[check.reason] ?? check.reason;
  });
  // A scenario that does not read is rewritten whole; flattening it would lose its questions.
  const invalidFixes = $derived<readonly FixAction[]>(
    isScenarioCard(row.card) ? ["rewrite"] : INVALID_QUESTION_FIXES
  );
</script>

{#if row.origin === "chat_beyond" && !row.saved}
  <span class="decks-nb-tag decks-nb-tag-warn">{t.beyondTitle}</span>
{/if}
{#if worth}
  <span class="decks-nb-tag decks-nb-flag">{t.flags[worth.code]}</span>
  <button
    class="decks-nb-btn decks-nb-btn-small"
    type="button"
    onclick={() => nb.setKeep(row.id, false)}>{t.skip}</button
  >
{:else if row.keep && !row.saved && row.verdict?.verdict === "flagged" && !worthOf(row.verdict)}
  {#each row.verdict.codes.slice(0, 1) as code (code)}
    <span class="decks-nb-tag decks-nb-tag-warn decks-nb-flag"
      ><span use:icon={"alert-triangle"}></span>{t.flags[code] ??
        g.rubricCodes[code]}</span
    >
  {/each}
  {#if onCompare && nb.undecided(row)}
    <button
      class="decks-nb-btn decks-nb-btn-small"
      type="button"
      onclick={onCompare}>{t.check.compare}</button
    >
  {:else if fix}
    <button
      class="decks-nb-btn decks-nb-btn-small"
      type="button"
      disabled={busy}
      onclick={() => void nb.applyFix(row, fix)}
    >
      {busy ? g.fixApplying : g.fixLabels[fix]}
    </button>
  {/if}
{:else if row.keep && format.length > 0}
  <span class="decks-nb-tag decks-nb-tag-warn decks-nb-flag"
    ><span use:icon={"alert-triangle"}></span>{g.formatChip}</span
  >
  <button
    class="decks-nb-btn decks-nb-btn-small"
    type="button"
    disabled={busy}
    onclick={() => void nb.fixFormat(row)}
  >
    {busy ? g.fixApplying : g.fixLabels.fix_format}
  </button>
{:else if row.keep && bad}
  <span class="decks-nb-tag decks-nb-tag-warn decks-nb-flag"
    ><span use:icon={"alert-triangle"}></span>{bad}</span
  >
  {#each invalidFixes as action (action)}
    <button
      class="decks-nb-btn decks-nb-btn-small"
      type="button"
      disabled={busy}
      onclick={() => void nb.applyFix(row, action)}
    >
      {busy ? g.fixApplying : g.fixLabels[action]}
    </button>
  {/each}
{/if}
{#if row.parentId && !row.saved}
  <button
    class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
    type="button"
    onclick={() => nb.undoFix(row)}
  >
    <span use:icon={"undo-2"}></span>
    {g.fixUndo}
  </button>
{/if}

<style>
  .decks-nb-flag {
    min-height: 24px;
    padding: 0 9px;
    gap: 5px;
    font-weight: 600;
  }

  .decks-nb-flag :global(svg) {
    width: 13px;
    height: 13px;
  }
</style>
