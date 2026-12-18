<script lang="ts">
  import {
    I18n,
    INVALID_QUESTION_FIXES,
    setLabel,
    type StudioSet,
  } from "@decks/core";
  import AiStageLine from "../components/AiStageLine.svelte";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    renderMarkdown: RenderMarkdown;
    onBack: () => void;
    onCard: (row: StagedRow) => void;
    onOneByOne: () => void;
    onSave: () => void;
  }

  const { nb, set, renderMarkdown, onBack, onCard, onOneByOne, onSave }: Props =
    $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));

  let filter = $state<"all" | "look" | "skipped">("all");
  const rows = $derived(nb.rowsOf(set));
  const replaced = $derived(nb.replacedIds());
  const look = $derived(rows.filter((r) => nb.needsLook(r)));
  const skipped = $derived(rows.filter((r) => !r.keep && !r.saved));
  const restorable = $derived(skipped.filter((r) => !replaced.has(r.id)));
  const shown = $derived(
    filter === "look" ? look : filter === "skipped" ? skipped : rows
  );
  const pending = $derived(nb.saveable(set));
  const questions = $derived(rows.some((r) => r.cardType === "mcq"));
  const running = $derived(nb.isRunning(set.id));
  const outcome = $derived(nb.outcomes[set.id]);
  const usable = $derived(
    rows.filter(
      (r) =>
        r.keep &&
        !r.saved &&
        r.cardType === "mcq" &&
        nb.session.checkOf(r)?.valid !== false
    ).length
  );
  const live = $derived(rows.filter((r) => r.keep && !r.saved).length);

  $effect(() => {
    if (filter === "look" && look.length === 0) filter = "all";
  });

  function invalid(row: StagedRow): string | null {
    const check = nb.session.checkOf(row);
    if (!check || check.valid) return null;
    return g.invalidReasons[check.reason] ?? check.reason;
  }

  function more(): void {
    if (set.turnId) nb.start({ id: "more", of: set.turnId });
  }
</script>

<div class="decks-nb-set">
  <button class="decks-nb-back" type="button" onclick={onBack}>
    <span use:icon={"chevron-left"}></span>
    {t.backToStudio}
  </button>
  <div class="decks-nb-set-title" dir="auto">{setLabel(set)}</div>
  {#if questions && rows.length > 0}
    <p class="decks-nb-meta decks-nb-set-sub">
      {I18n.format(t.readyForExam, { ready: usable, total: live })}
    </p>
  {/if}

  {#if running && nb.run}
    <div class="decks-nb-running">
      {#if nb.run.partial}
        <div class="decks-nb-card decks-nb-card-partial">
          <span class="decks-nb-card-front">{nb.run.partial.front}</span>
        </div>
      {/if}
      <AiStageLine
        stage={nb.run.stage}
        since={nb.run.progressAt}
        thinking={nb.run.thinking}
        onStop={() => nb.stop()}
      />
    </div>
  {:else if nb.critiquing && rows.length > 0}
    <p class="decks-nb-meta decks-nb-pulse">{g.critiqueRunning}</p>
  {/if}

  {#if rows.length > 0}
    <div class="decks-nb-set-tools">
      <div class="decks-nb-chiprow decks-nb-filters" role="group">
        <button
          class="decks-nb-chip"
          class:decks-nb-chip-on={filter === "all"}
          type="button"
          onclick={() => (filter = "all")}
        >
          {I18n.format(t.filterAll, { count: rows.length })}
        </button>
        {#if look.length > 0}
          <button
            class="decks-nb-chip"
            class:decks-nb-chip-on={filter === "look"}
            type="button"
            onclick={() => (filter = "look")}
          >
            {I18n.format(t.filterLook, { count: look.length })}
          </button>
        {/if}
        {#if skipped.length > 0}
          <button
            class="decks-nb-chip"
            class:decks-nb-chip-on={filter === "skipped"}
            type="button"
            onclick={() => (filter = "skipped")}
          >
            {I18n.format(t.filterSkipped, { count: skipped.length })}
          </button>
        {/if}
      </div>
      {#if restorable.length > 0}
        <button
          class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
          type="button"
          onclick={() => nb.keepAll(set)}>{t.keepAll}</button
        >
      {/if}
    </div>
  {/if}

  <div class="decks-nb-cards">
    {#each shown as row (row.id)}
      {@const fix = nb.fixFor(row)}
      {@const bad = invalid(row)}
      {@const format = row.saved ? [] : nb.session.formatOf(row)}
      {@const busy = nb.fixing.has(row.id)}
      {@const check = nb.session.checkOf(row)}
      <article class="decks-nb-card" class:decks-nb-card-off={!row.keep}>
        {#if row.saved}
          <span class="decks-nb-check decks-nb-check-on" aria-hidden="true"
            ><span use:icon={"check"}></span></span
          >
        {:else}
          <button
            class="decks-nb-check"
            class:decks-nb-check-on={row.keep}
            type="button"
            role="checkbox"
            aria-checked={row.keep}
            aria-label={row.keep ? t.skip : t.keep}
            onclick={() => nb.setKeep(row.id, !row.keep)}
          >
            {#if row.keep}<span use:icon={"check"}></span>{/if}
          </button>
        {/if}
        <button
          class="decks-nb-card-hit"
          type="button"
          onclick={() => onCard(row)}
        >
          <span class="decks-nb-card-front" use:md={row.card.front}></span>
          {#if check && check.valid}
            <span class="decks-nb-options">
              {#each check.mcq.options as option, i (i)}
                <span
                  class="decks-nb-option"
                  class:decks-nb-option-right={option.correct}
                >
                  <span use:icon={option.correct ? "check" : "minus"}></span>
                  <span use:md={option.text}></span>
                </span>
              {/each}
            </span>
          {:else}
            <span class="decks-nb-card-back" use:md={row.card.back}></span>
          {/if}
        </button>
        <div class="decks-nb-card-meta">
          {#if row.saved}<span class="decks-nb-tag decks-nb-tag-good"
              >{g.savedBadge}</span
            >{/if}
          {#if !row.keep && !row.saved}<span class="decks-nb-tag"
              >{replaced.has(row.id) ? t.replaced : t.skipped}</span
            >{/if}
          {#if row.origin === "chat_beyond" && !row.saved}<span
              class="decks-nb-tag decks-nb-tag-warn">{t.beyondTitle}</span
            >{/if}
          {#if row.card.page}<span class="decks-nb-tag"
              >{I18n.format(g.reader.selectionPage, {
                page: row.card.page,
              })}</span
            >{/if}
          {#if row.keep && !row.saved && row.verdict?.verdict === "flagged"}
            {#each row.verdict.codes.slice(0, 1) as code (code)}
              <span class="decks-nb-tag decks-nb-tag-warn"
                >{t.flags[code] ?? g.rubricCodes[code]}</span
              >
            {/each}
            {#if fix}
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
            <span class="decks-nb-tag decks-nb-tag-warn">{g.formatChip}</span>
            <button
              class="decks-nb-btn decks-nb-btn-small"
              type="button"
              disabled={busy}
              onclick={() => void nb.fixFormat(row)}
            >
              {busy ? g.fixApplying : g.fixLabels.fix_format}
            </button>
          {:else if row.keep && bad}
            <span class="decks-nb-tag decks-nb-tag-warn">{bad}</span>
            {#each INVALID_QUESTION_FIXES as action (action)}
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
        </div>
      </article>
    {/each}
    {#if rows.length === 0 && !running}
      <p class="decks-nb-meta">
        {outcome?.nothingNew ? t.nothingNewBody : g.stagedEmpty}
      </p>
    {/if}
  </div>

  {#if outcome?.error && !running}
    <div class="decks-nb-outcome">
      <span>{outcome.error}</span>
      {#if set.turnId}<button
          class="decks-nb-btn decks-nb-btn-small"
          type="button"
          onclick={more}>{t.retry}</button
        >{/if}
    </div>
  {:else if outcome?.nothingNew && rows.length > 0 && !running}
    <p class="decks-nb-meta">{t.nothingNewBody}</p>
  {/if}

  {#if !running && set.kind === "action" && set.turnId && rows.length > 0 && !outcome?.nothingNew}
    <button class="decks-nb-btn decks-nb-more" type="button" onclick={more}>
      <span use:icon={"plus"}></span>
      {t.moreCards}
    </button>
  {/if}

  {#if pending.length > 0}
    <div class="decks-nb-savebar">
      <button class="decks-nb-btn" type="button" onclick={onOneByOne}
        >{t.oneAtATime}</button
      >
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        disabled={nb.saving}
        onclick={onSave}
      >
        {I18n.format(questions ? t.saveQuestions : t.saveCards, {
          count: pending.length,
        })}
      </button>
    </div>
  {/if}
</div>

<style>
  .decks-nb-set {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
  }

  .decks-nb-set-title {
    font-size: var(--font-ui-large);
    font-weight: 600;
  }

  .decks-nb-set-sub {
    margin: -6px 0 0;
  }

  .decks-nb-running {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .decks-nb-set-tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .decks-nb-filters {
    flex: 1;
    flex-wrap: nowrap;
    overflow-x: auto;
  }

  .decks-nb-cards {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .decks-nb-card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 10px;
    row-gap: 6px;
    align-items: start;
    padding: 10px 12px;
    border-radius: var(--decks-nb-radius);
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-card-off {
    opacity: 0.6;
  }

  .decks-nb-card-partial {
    display: block;
    opacity: 0.7;
  }

  .decks-nb-card-hit {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    min-width: 0;
    height: auto;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    padding: 0;
    cursor: pointer;
    white-space: normal;
  }

  .decks-nb-card-front {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .decks-nb-card-back {
    color: var(--text-muted);
    font-size: var(--font-ui-small);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .decks-nb-options {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-nb-option {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .decks-nb-option-right {
    color: var(--decks-nb-good);
  }

  .decks-nb-card-meta {
    grid-column: 2;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .decks-nb-card-meta:empty {
    display: none;
  }

  .decks-nb-outcome {
    display: flex;
    align-items: center;
    gap: 10px;
    justify-content: space-between;
    color: var(--text-error);
    font-size: var(--font-ui-small);
  }

  .decks-nb-more {
    align-self: flex-start;
  }

  .decks-nb-savebar {
    position: sticky;
    bottom: 0;
    display: flex;
    gap: 8px;
    padding: 10px 0 2px;
    background: linear-gradient(transparent, var(--background-primary) 30%);
  }

  .decks-nb-savebar .decks-nb-btn-primary {
    flex: 1;
  }
</style>
