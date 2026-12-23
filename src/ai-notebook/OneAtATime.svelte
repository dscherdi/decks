<script lang="ts">
  import { I18n, setLabel, sourceTitle, type StudioSet } from "@decks/core";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import WrongNote from "./WrongNote.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    renderMarkdown: RenderMarkdown;
    onClose: () => void;
    onEdit: (row: StagedRow) => void;
  }

  const { nb, set, renderMarkdown, onClose, onEdit }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));

  let order = $state<string[]>([]);
  let taken = false;
  $effect.pre(() => {
    if (taken) return;
    taken = true;
    order = nb
      .liveRows(set)
      .filter((r) => !r.saved)
      .map((r) => r.id);
  });

  let at = $state(0);
  const row = $derived(nb.session.rows.find((r) => r.id === order[at]) ?? null);
  const source = $derived(row ? nb.sourceOf(row) : undefined);
  const fix = $derived(row ? nb.fixFor(row) : null);
  const undecided = $derived(row ? nb.undecided(row) : false);
  const noted = $derived(row ? undecided || nb.worthFor(row) !== null : false);
  const wording = $derived(
    row && !nb.findingFor(row) ? nb.wordingFor(row) : null
  );
  const suggestion = $derived(row ? nb.suggestionFor(row) : null);

  function decide(keep: boolean): void {
    if (!row) return;
    if (keep && noted) nb.keepAsIs(row.id);
    else nb.setKeep(row.id, keep);
    at += 1;
  }

  function takeSuggestion(): void {
    if (row) void nb.useSuggestion(row).then(() => (at += 1));
  }

  function keydown(e: KeyboardEvent): void {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowRight") decide(true);
    else if (e.key === "ArrowLeft") decide(false);
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="decks-nb-one" role="dialog" aria-modal="true">
  <div class="decks-nb-one-col">
  <header class="decks-nb-one-head">
    <button
      class="decks-nb-round"
      type="button"
      aria-label={t.close}
      onclick={onClose}><span use:icon={"x"}></span></button
    >
    <span class="decks-nb-one-title">
      <span class="decks-nb-one-pos"
        >{row
          ? I18n.format(t.positionOf, { n: at + 1, total: order.length })
          : ""}</span
      >
      <span class="decks-nb-meta" dir="auto">{setLabel(set)}</span>
    </span>
    {#if row}
      <button
        class="decks-nb-btn decks-nb-btn-text"
        type="button"
        onclick={() => row && onEdit(row)}>{t.edit}</button
      >
    {:else}
      <span></span>
    {/if}
  </header>

  {#if row}
    <div class="decks-nb-one-card">
      <div class="decks-nb-one-front" use:md={row.card.front}></div>
      <div class="decks-nb-one-rule"></div>
      <div class="decks-nb-one-back" use:md={row.card.back}></div>
      {#if source && row.card.page}
        <p class="decks-nb-meta decks-nb-one-page">
          {sourceTitle(source)} · {I18n.format(g.reader.selectionPage, {
            page: row.card.page,
          })}
        </p>
      {/if}
    </div>

    {#if noted}
      <WrongNote {nb} {row} {renderMarkdown} />
      {#if suggestion}
        <button
          class="decks-nb-btn decks-nb-btn-primary"
          type="button"
          onclick={takeSuggestion}
          >{wording
            ? t.check.useSuggestedQuestion
            : suggestion.front !== row.card.front
              ? t.check.useSuggestedCard
              : t.check.useSuggested}</button
        >
      {/if}
    {:else if row.verdict?.verdict === "flagged" && row.keep}
      <div class="decks-nb-one-flag">
        <p>
          {row.verdict.fix ||
            row.verdict.codes
              .map((c) => t.flags[c] ?? g.rubricCodes[c])
              .join(" · ")}
        </p>
        <div class="decks-nb-chiprow">
          {#if fix}
            <button
              class="decks-nb-btn decks-nb-btn-small"
              type="button"
              disabled={nb.fixing.has(row.id)}
              onclick={() =>
                row && void nb.applyFix(row, fix).then(() => (at += 1))}
            >
              {nb.fixing.has(row.id) ? g.fixApplying : g.fixLabels[fix]}
            </button>
          {/if}
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => decide(true)}>{t.leaveIt}</button
          >
        </div>
      </div>
    {/if}

    <div class="decks-nb-one-actions">
      <button class="decks-nb-btn" type="button" onclick={() => decide(false)}
        ><span use:icon={"x"}></span>{t.skip}</button
      >
      <button
        class="decks-nb-btn"
        class:decks-nb-btn-primary={!undecided}
        type="button"
        onclick={() => decide(true)}
        ><span use:icon={"check"}></span>{undecided
          ? t.check.keepAsIs
          : t.keep}</button
      >
    </div>
    <p class="decks-nb-meta decks-nb-one-hint">{t.keysHint}</p>
  {:else}
    <div class="decks-nb-one-done">
      <span class="decks-nb-plate"><span use:icon={"check"}></span></span>
      <p>{t.allDecided}</p>
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        onclick={onClose}>{t.done}</button
      >
    </div>
  {/if}
  </div>
</div>

<style>
  /* Covers the whole notebook view; the column keeps a reading width. */
  .decks-nb-one {
    position: absolute;
    inset: 0;
    z-index: 15;
    background: var(--background-secondary);
    display: flex;
    justify-content: center;
    overflow-y: auto;
  }

  .decks-nb-one-col {
    width: 100%;
    max-width: 720px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px 16px 20px;
  }

  .decks-nb-one-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .decks-nb-one-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .decks-nb-one-pos {
    font-weight: 600;
  }

  .decks-nb-one-card {
    display: flex;
    flex-direction: column;
    min-height: 220px;
    padding: 26px 24px 18px;
    border-radius: 20px;
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    user-select: text;
    box-sizing: border-box;
  }

  .decks-nb-one-front {
    font-size: 1.3em;
    font-weight: 500;
    line-height: 1.3;
  }

  .decks-nb-one-front :global(p),
  .decks-nb-one-back :global(p:first-child) {
    margin-top: 0;
  }

  .decks-nb-one-rule {
    flex: none;
    height: 2px;
    margin: 18px 0 16px;
    background: var(--interactive-accent);
  }

  .decks-nb-one-back {
    font-size: 1.1em;
    line-height: 1.5;
  }

  .decks-nb-one-page {
    margin: auto 0 0;
    padding-top: 16px;
  }

  .decks-nb-one-flag {
    padding: 10px 12px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-warn-bg);
  }

  .decks-nb-one-flag p {
    margin: 0 0 8px;
  }

  .decks-nb-one-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .decks-nb-one-hint {
    text-align: center;
    margin: 0;
  }

  .decks-nb-one-done {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    text-align: center;
  }
</style>
