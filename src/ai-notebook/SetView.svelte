<script lang="ts">
  import {
    I18n,
    checkedQuestionCount,
    formatPageList,
    setLabel,
    type StudioSet,
  } from "@decks/core";
  import AiStageLine from "../components/AiStageLine.svelte";
  import { creditNumber } from "./credits.svelte";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import type { ShortRun } from "./short";
  import CardFlags from "./CardFlags.svelte";
  import CheckProgress from "./CheckProgress.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    renderMarkdown: RenderMarkdown;
    onBack: () => void;
    onCard: (row: StagedRow) => void;
    onOneByOne: () => void;
    onSave: () => void;
    onShort: (run: ShortRun) => void;
  }

  const {
    nb,
    set,
    renderMarkdown,
    onBack,
    onCard,
    onOneByOne,
    onSave,
    onShort,
  }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));

  const rows = $derived(nb.liveRows(set));
  const groups = $derived(nb.listRows(set));
  const pending = $derived(nb.saveable(set));
  const undecided = $derived(
    groups.check.filter((r) => nb.findingFor(r)).length
  );
  const settling = $derived(nb.settling(set));
  const progress = $derived(nb.checkProgress(set));
  const questions = $derived(rows.some((r) => r.cardType === "mcq"));
  const running = $derived(nb.isRunning(set.id));
  const outcome = $derived(nb.outcomes[set.id]);
  /** Exam questions a row holds: a scenario holds several. */
  const questionsIn = (row: StagedRow): number =>
    Math.max(1, checkedQuestionCount(nb.session.checkOf(row)));
  const sum = (list: StagedRow[]): number =>
    list.reduce((n, r) => n + questionsIn(r), 0);
  const usable = $derived(
    sum(
      rows.filter(
        (r) =>
          r.keep &&
          !r.saved &&
          r.cardType === "mcq" &&
          nb.session.checkOf(r)?.valid !== false
      )
    )
  );
  const live = $derived(sum(rows.filter((r) => r.keep && !r.saved)));
  const scenarios = $derived(
    rows.filter((r) => {
      const check = nb.session.checkOf(r);
      return check?.valid === true && check.scenario !== undefined;
    }).length
  );
  const pages = $derived(
    [...new Set(rows.flatMap((r) => (r.card.page ? [r.card.page] : [])))].sort(
      (a, b) => a - b
    )
  );
  const summary = $derived(
    [
      (scenarios > 0
        ? I18n.format(t.scenarioSummary, { scenarios, count: sum(rows) })
        : I18n.format(questions ? t.setQuestionCount : t.setCount, {
            count: rows.length,
          })) +
        (pages.length > 0
          ? ` ${I18n.format(t.listFromPages, { range: formatPageList(pages) })}`
          : ""),
      groups.skipped.length > 0
        ? I18n.format(t.listSkipped, { count: groups.skipped.length })
        : null,
      questions && live > 0
        ? I18n.format(t.readyForExam, { ready: usable, total: live })
        : null,
    ]
      .filter(Boolean)
      .join(" · ")
  );

  const moreCost = $derived(nb.moreCredits(set));

  function more(): void {
    if (!set.turnId) return;
    if (moreCost !== null && nb.credits?.short(moreCost))
      onShort({ need: moreCost, title: setLabel(set) });
    else nb.start({ id: "more", of: set.turnId });
  }

  /** A card that may be wrong counts as not kept until someone says so. */
  function tick(row: StagedRow): void {
    if (nb.findingFor(row)) nb.keepAsIs(row.id);
    else nb.setKeep(row.id, !row.keep);
  }

  function skipAll(list: StagedRow[]): void {
    for (const row of list) nb.setKeep(row.id, false);
  }
</script>

{#snippet cardRow(row: StagedRow)}
  {@const check = row.cardType === "mcq" ? nb.session.checkOf(row) : null}
  {@const kept = row.keep && !nb.findingFor(row)}
  <article
    class="decks-nb-card"
    class:decks-nb-card-off={!row.keep && !row.saved}
  >
    <button class="decks-nb-card-hit" type="button" onclick={() => onCard(row)}>
      {#if check && check.valid && check.scenario}
        <span class="decks-nb-card-kicker">{t.scenarioLabel}</span>
      {/if}
      <span class="decks-nb-card-front" dir="auto" use:md={row.card.front}
      ></span>
      <span class="decks-nb-card-line" aria-hidden="true"></span>
      {#if check && check.valid && check.scenario}
        <span
          class="decks-nb-card-back"
          dir="auto"
          use:md={check.scenario.shared}
        ></span>
        <span class="decks-nb-meta"
          >{I18n.format(t.setQuestionCount, {
            count: check.scenario.questions.length,
          })}</span
        >
      {:else if check && check.valid && check.mcq}
        <span class="decks-nb-options">
          {#each check.mcq.options as option, i (i)}
            <span
              class="decks-nb-option"
              class:decks-nb-option-right={option.correct}
            >
              <span use:icon={option.correct ? "check" : "minus"}></span>
              <span dir="auto" use:md={option.text}></span>
            </span>
          {/each}
        </span>
      {:else}
        <span class="decks-nb-card-back" dir="auto" use:md={row.card.back}
        ></span>
      {/if}
    </button>
    {#if row.saved}
      <span class="decks-nb-keep" aria-hidden="true"
        ><span class="decks-nb-keep-dot decks-nb-keep-on"
          ><span use:icon={"check"}></span></span
        ></span
      >
    {:else}
      <button
        class="decks-nb-keep"
        type="button"
        role="checkbox"
        aria-checked={kept}
        aria-label={kept ? t.skip : t.keep}
        onclick={() => tick(row)}
      >
        <span class="decks-nb-keep-dot" class:decks-nb-keep-on={kept}>
          {#if kept}<span use:icon={"check"}></span>{/if}
        </span>
      </button>
    {/if}
    <div class="decks-nb-card-meta">
      <CardFlags {nb} {row} onCompare={() => onCard(row)} />
      {#if row.card.page}<span class="decks-nb-meta decks-nb-card-page"
          >{I18n.format(g.reader.selectionPage, { page: row.card.page })}</span
        >{/if}
    </div>
  </article>
{/snippet}

{#snippet stageLine()}
  {#if nb.run}<AiStageLine
      stage={nb.run.stage}
      since={nb.run.progressAt}
      thinking={nb.run.thinking}
      onStop={() => nb.stop()}
      flush={progress !== null}
    />{/if}
{/snippet}

<div class="decks-nb-set decks-nb-docked">
  <div class="decks-nb-docked-scroll">
    <div class="decks-nb-set-inner">
      <div class="decks-nb-set-head">
        <button class="decks-nb-back" type="button" onclick={onBack}>
          <span use:icon={"chevron-left"}></span>
          {t.backToStudio}
        </button>
        <h2 class="decks-nb-set-title" dir="auto">{setLabel(set)}</h2>
        {#if rows.length > 0}<p class="decks-nb-meta decks-nb-set-sub">
            {summary}
          </p>{/if}
      </div>

      {#if running && nb.run}
        <div class="decks-nb-running">
          {#if nb.run.partial}
            <div class="decks-nb-card decks-nb-card-partial">
              <span class="decks-nb-card-front">{nb.run.partial.front}</span>
            </div>
          {/if}
          {#if progress}
            <CheckProgress {...progress} {questions} writing={stageLine} />
          {:else}
            {@render stageLine()}
          {/if}
        </div>
      {:else if progress}
        <CheckProgress {...progress} {questions} />
      {:else if nb.critiquing && rows.length > 0}
        <p class="decks-nb-meta decks-nb-pulse">{g.critiqueRunning}</p>
      {/if}

      {#if groups.check.length > 0}
        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">
            {t.sectionCheck} · <span class="decks-nb-count"
              >{groups.check.length}</span
            >
          </h3>
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => skipAll(groups.check)}>{t.skipFlagged}</button
          >
        </div>
        {#if undecided > 0}
          <!-- Cards flagged for another reason stand in the same group, and the note is not about them. -->
          <p class="decks-nb-meta decks-nb-check-note">
            {#if undecided < groups.check.length}<strong>{t.flags.wrong_fact}:</strong>{/if}
            {t.check.note}
          </p>
        {/if}
        {#each groups.check as row (row.id)}{@render cardRow(row)}{/each}
      {/if}

      {#if groups.worth.length > 0}
        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">
            {t.sectionWorth} · <span class="decks-nb-count"
              >{groups.worth.length}</span
            >
          </h3>
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => skipAll(groups.worth)}>{t.skipAll}</button
          >
        </div>
        <p class="decks-nb-meta decks-nb-check-note">{t.worthNote}</p>
        {#each groups.worth as row (row.id)}{@render cardRow(row)}{/each}
      {/if}

      {#if groups.ready.length > 0}
        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">
            {t.sectionReady} · <span class="decks-nb-count"
              >{groups.ready.length}</span
            >
          </h3>
        </div>
        {#each groups.ready as row (row.id)}{@render cardRow(row)}{/each}
      {/if}

      {#if groups.skipped.length > 0}
        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">
            {t.skipped} · <span class="decks-nb-count"
              >{groups.skipped.length}</span
            >
          </h3>
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => nb.keepAll(set)}>{t.keepAll}</button
          >
        </div>
        {#each groups.skipped as row (row.id)}{@render cardRow(row)}{/each}
      {/if}

      {#if groups.saved.length > 0}
        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">
            {g.savedBadge} · <span class="decks-nb-count"
              >{groups.saved.length}</span
            >
          </h3>
        </div>
        {#each groups.saved as row (row.id)}{@render cardRow(row)}{/each}
      {/if}

      {#if rows.length === 0 && !running}
        <p class="decks-nb-meta decks-nb-none">
          {outcome?.nothingNew ? t.nothingNewBody : g.stagedEmpty}
        </p>
      {/if}

      {#if outcome?.error && !running}
        <div class="decks-nb-outcome">
          <span>{outcome.error}</span>
          {#if outcome.noCredits && nb.credits}
            <button
              class="decks-nb-btn decks-nb-btn-small"
              type="button"
              onclick={() => nb.credits?.buy()}>{I18n.t.credits.buy}</button
            >
          {:else if set.turnId}<button
              class="decks-nb-btn decks-nb-btn-small"
              type="button"
              onclick={more}>{t.retry}</button
            >{/if}
        </div>
      {:else if outcome?.nothingNew && rows.length > 0 && !running}
        <p class="decks-nb-meta decks-nb-none">{t.nothingNewBody}</p>
      {/if}

      {#if !running && set.kind === "action" && set.turnId && rows.length > 0 && !outcome?.nothingNew}
        <div class="decks-nb-more">
          <button class="decks-nb-btn" type="button" onclick={more}>
            <span use:icon={"plus"}></span>
            {t.moreCards}
          </button>
          {#if moreCost !== null}<span class="decks-nb-meta"
              >{I18n.format(I18n.t.credits.about, {
                count: creditNumber(moreCost),
              })}</span
            >{/if}
        </div>
      {/if}
    </div>
  </div>

  {#if pending.length > 0}
    <footer class="decks-nb-dockbar">
      <button
        class="decks-nb-btn decks-nb-dock-side"
        type="button"
        onclick={onOneByOne}>{t.oneAtATime}</button
      >
      <button
        class="decks-nb-btn decks-nb-btn-primary decks-nb-dock-main"
        type="button"
        disabled={nb.saving || settling}
        onclick={onSave}
      >
        {I18n.format(questions ? t.saveQuestions : t.saveCards, {
          count: questions ? sum(pending) : pending.length,
        })}
      </button>
    </footer>
  {/if}
</div>

<style>
  .decks-nb-set-inner {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .decks-nb-set-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-set-title {
    margin: 4px 0 0;
    font-size: var(--font-ui-large);
    font-weight: 700;
    line-height: 1.3;
    text-wrap: balance;
  }

  .decks-nb-set-sub {
    margin: 0;
  }

  .decks-nb-running {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .decks-nb-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 40px;
    column-gap: 4px;
    row-gap: 8px;
    align-items: start;
    padding: 12px 4px 10px 14px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-card-bg);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-card-off .decks-nb-card-hit {
    opacity: 0.55;
  }

  .decks-nb-card-partial {
    display: block;
    opacity: 0.7;
    padding: 12px 14px;
  }

  .decks-nb-card-hit {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    min-width: 0;
    height: auto;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    font: inherit;
    text-align: start;
    padding: 0;
    cursor: pointer;
    white-space: normal;
  }

  .decks-nb-card-hit:hover {
    background: transparent;
  }

  .decks-nb-card-front {
    font-weight: 500;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .decks-nb-card-line {
    height: 1px;
    background: var(--background-modifier-border);
  }

  .decks-nb-card-kicker {
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: -4px;
  }

  .decks-nb-card-back {
    color: var(--text-muted);
    font-size: var(--font-ui-small);
    line-height: 1.45;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .decks-nb-keep {
    width: 40px;
    height: 40px;
    min-width: 0;
    margin-top: -9px;
    border: 0;
    padding: 0;
    background: transparent;
    box-shadow: none;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .decks-nb-keep:hover {
    background: transparent;
  }

  span.decks-nb-keep {
    cursor: default;
  }

  .decks-nb-keep-dot {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    border: 1.5px solid var(--text-faint);
    color: var(--text-on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .decks-nb-keep-on {
    border: 0;
    background: var(--interactive-accent);
  }

  .decks-nb-keep-dot :global(svg) {
    width: 15px;
    height: 15px;
    stroke-width: 3;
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
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-inline-end: 10px;
  }

  .decks-nb-card-meta:empty {
    display: none;
  }

  .decks-nb-card-page {
    margin-inline-start: auto;
  }

  .decks-nb-none {
    margin: 0;
    padding: 12px 4px;
  }

  .decks-nb-outcome {
    display: flex;
    align-items: center;
    gap: 10px;
    justify-content: space-between;
    color: var(--text-error);
    font-size: var(--font-ui-small);
  }

  .decks-nb-check-note {
    margin: -4px 2px 0;
  }

  .decks-nb-check-note strong {
    font-weight: 600;
  }

  .decks-nb-more {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
  }
</style>
