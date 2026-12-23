<script lang="ts">
  import {
    I18n,
    actionLabel,
    checkedQuestionCount,
    setLabel,
    sourceTitle,
    studioDeckLine,
    type StudioSet,
  } from "@decks/core";
  import { creditNumber } from "./credits.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import PackOfferCard from "./PackOfferCard.svelte";
  import { flashcardsShort, type ShortRun } from "./short";
  import { icon } from "./ui";

  export type StudioForm = "flashcards" | "fill_gaps";

  interface Props {
    nb: NotebookController;
    onForm: (form: StudioForm) => void;
    onQuestions: () => void;
    onOpenSet: (id: string) => void;
    onCoverage: () => void;
    onShort: (run: ShortRun) => void;
    heading?: boolean;
  }

  const {
    nb,
    onForm,
    onQuestions,
    onOpenSet,
    onCoverage,
    onShort,
    heading = false,
  }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;

  const ideas = $derived(
    nb.studioTicked.reduce(
      (n, s) =>
        n + nb.conceptRows(s).filter((r) => r.state === "no_card").length,
      0
    )
  );
  const coverage = $derived.by(() => {
    let total = 0;
    let holding = 0;
    let busy = false;
    for (const source of nb.studioTicked) {
      const rows = nb.conceptRows(source);
      total += rows.length;
      holding += rows.filter((r) => r.state !== "no_card").length;
      busy ||= nb.coverageOf(source).busy;
    }
    return { total, holding, none: total - holding, busy };
  });

  /** A single chosen chapter's title for the set's name; other names are worded when shown. */
  function scopeName(): string | undefined {
    if (nb.studioTicked.length !== 1) return undefined;
    const source = nb.studioTicked[0];
    if (source.kind !== "pdf") return undefined;
    const chapters = nb.store.get(source.key).chapters;
    const chosen = chapters.filter((c) => source.selectedIds.includes(c.id));
    return chosen.length === 1 ? chosen[0].title : undefined;
  }

  /** What Studio does beside ticked decks. */
  const deckLine = $derived(studioDeckLine(nb.ticked));
  const cost = $derived(
    nb.studioTicked.length > 0 ? nb.flashcardCredits(nb.studioTicked) : null
  );
  const flashcardsSub = $derived.by(() => {
    if (nb.sources.length === 0) return t.topic;
    // The line under the tiles says what to tick.
    if (nb.studioTicked.length === 0 && deckLine) return "";
    const only =
      nb.studioTicked.length === 1 && deckLine ? nb.studioTicked[0] : null;
    const scope = only
      ? I18n.format(t.tileFrom, { name: sourceTitle(only) })
      : I18n.format(t.tileFlashcardsSub, { count: nb.studioTicked.length });
    return cost === null
      ? scope
      : I18n.format(I18n.t.credits.tileCost, {
          scope,
          count: creditNumber(cost),
        });
  });

  function quickFlashcards(): void {
    if (nb.studioTicked.length === 0) {
      onForm("flashcards");
      return;
    }
    const short = flashcardsShort(nb, nb.studioTicked);
    if (short) {
      onShort(short);
      return;
    }
    nb.start({
      id: "flashcards",
      amount: "standard",
      sources: nb.studioTicked.map((s) => s.key),
      scope: scopeName(),
    });
  }

  function rowMeta(set: StudioSet): { text: string; warn: string | null } {
    const rows = nb.liveRows(set);
    const mcq = rows.some((r) => r.cardType === "mcq");
    const checks = mcq ? rows.map((r) => nb.session.checkOf(r)) : [];
    const scenarios = checks.filter(
      (c) => c?.valid === true && c.scenario !== undefined
    ).length;
    const questions = checks.reduce(
      (n, c) => n + Math.max(1, checkedQuestionCount(c)),
      0
    );
    const count =
      scenarios > 0
        ? I18n.format(t.scenarioSummary, { scenarios, count: questions })
        : I18n.format(mcq ? t.setQuestionCount : t.setCount, {
            count: rows.length,
          });
    const outcome = nb.outcomes[set.id];
    const look = rows.filter((r) => nb.needsLook(r)).length;
    const pending = nb.saveable(set).length;
    if (outcome?.error) return { text: count, warn: t.failedSet };
    if (look > 0)
      return { text: count, warn: I18n.format(t.needLook, { count: look }) };
    if (pending === 0 && rows.some((r) => r.saved))
      return { text: `${count} · ${t.allSaved}`, warn: null };
    if (outcome?.stopped)
      return { text: `${count} · ${t.stopped}`, warn: null };
    return {
      text: `${count} · ${I18n.format(t.readyCount, { count: pending })}`,
      warn: null,
    };
  }

  /** How far a set's cards are through the check, as words. */
  function checkMeta(set: StudioSet): string | null {
    const progress = nb.checkProgress(set);
    if (!progress) return null;
    const mcq = nb.rowsOf(set).some((r) => r.cardType === "mcq");
    return I18n.format(mcq ? t.check.checkingQuestions : t.check.checkingCards, progress);
  }

  function runMeta(): string {
    const run = nb.run;
    if (!run) return "";
    if (run.section)
      return I18n.format(t.sectionOf, {
        index: run.section.index,
        total: run.section.total,
        title: run.section.title,
      });
    return I18n.format(t.writingCard, { n: run.made + 1 });
  }

  function setIcon(set: StudioSet): string {
    if (nb.isRunning(set.id) || nb.checkProgress(set)) return "loader";
    if (set.kind === "chat") return "message-square";
    return nb.rowsOf(set).some((r) => r.cardType === "mcq")
      ? "list-checks"
      : "layers";
  }
</script>

<div class="decks-nb-studio">
  {#if heading}
    <div class="decks-nb-colhead">
      <span class="decks-nb-coltitle">{t.studio}</span>
    </div>
  {/if}
  <div class="decks-nb-tiles" class:decks-nb-tiles-flat={heading}>
    <div class="decks-nb-tile">
      <button
        class="decks-nb-tile-hit"
        type="button"
        disabled={nb.studioTicked.length === 0 && nb.sources.length > 0}
        onclick={quickFlashcards}
      >
        <span class="decks-nb-plate"><span use:icon={"layers"}></span></span>
        <span>
          <span class="decks-nb-tile-name">{t.tileFlashcards}</span>
          <span class="decks-nb-meta"
            >{flashcardsSub}</span
          >
        </span>
      </button>
      <button
        class="decks-nb-pen"
        type="button"
        aria-label={t.options}
        disabled={nb.studioTicked.length === 0 && nb.sources.length > 0}
        onclick={() => onForm("flashcards")}
      >
        <span use:icon={"pencil"}></span>
      </button>
    </div>
    <div class="decks-nb-tile">
      <button
        class="decks-nb-tile-hit"
        type="button"
        disabled={!nb.studioTicked.some((s) => s.kind === "pdf")}
        onclick={onQuestions}
      >
        <span class="decks-nb-plate"
          ><span use:icon={"list-checks"}></span></span
        >
        <span>
          <span class="decks-nb-tile-name">{t.tileQuestions}</span>
          <span class="decks-nb-meta">{t.tileQuestionsSub}</span>
        </span>
      </button>
    </div>
    <div class="decks-nb-tile">
      <button
        class="decks-nb-tile-hit"
        type="button"
        disabled={nb.studioTicked.length === 0}
        onclick={() => onForm("fill_gaps")}
      >
        <span class="decks-nb-plate"><span use:icon={"lightbulb"}></span></span>
        <span>
          <span class="decks-nb-tile-name">{t.tileFillGaps}</span>
          <span class="decks-nb-meta"
            >{ideas > 0
              ? I18n.format(t.tileFillGapsSub, { count: ideas })
              : t.tileFillGapsNone}</span
          >
        </span>
      </button>
    </div>
    <div class="decks-nb-tile">
      <button
        class="decks-nb-tile-hit"
        type="button"
        disabled={nb.studioTicked.length === 0 || !nb.svc.conceptLedger}
        onclick={onCoverage}
      >
        <span class="decks-nb-plate"
          ><span use:icon={"bar-chart-2"}></span></span
        >
        <span>
          <span class="decks-nb-tile-name">{t.tileCoverage}</span>
          <span class="decks-nb-meta">{t.tileCoverageSub}</span>
        </span>
      </button>
    </div>
  </div>

  {#if deckLine}<p class="decks-nb-meta decks-nb-decknote">{deckLine}</p>{/if}

  <div class="decks-nb-ov decks-nb-made-title">{t.madeHere}</div>
  <div class="decks-nb-made" class:decks-nb-made-card={!heading}>
    {#if nb.run && !nb.sets.some((s) => s.id === nb.run?.actionId)}
      <div class="decks-nb-out">
        <span class="decks-nb-plate decks-nb-spin"
          ><span use:icon={"loader"}></span></span
        >
        <span class="decks-nb-out-text">
          <span class="decks-nb-out-name">{nb.run.label}</span>
          <span class="decks-nb-meta">{runMeta()}</span>
        </span>
      </div>
    {/if}
    {#each nb.queue as action, i (i)}
      <div class="decks-nb-out">
        <span class="decks-nb-plate decks-nb-plate-muted"
          ><span use:icon={"clock"}></span></span
        >
        <span class="decks-nb-out-text">
          <span class="decks-nb-out-name">{actionLabel(action)}</span>
          <span class="decks-nb-meta">{t.queued}</span>
        </span>
      </div>
    {/each}
    {#each nb.sets as set (set.id)}
      {@const running = nb.isRunning(set.id)}
      {@const meta = rowMeta(set)}
      {@const checking = running ? null : checkMeta(set)}
      <button
        class="decks-nb-out decks-nb-out-hit"
        type="button"
        onclick={() => onOpenSet(set.id)}
      >
        <span
          class="decks-nb-plate"
          class:decks-nb-plate-muted={set.kind === "chat"}
          class:decks-nb-spin={running || checking !== null}
        >
          <span use:icon={setIcon(set)}></span>
        </span>
        <span class="decks-nb-out-text">
          <span class="decks-nb-out-name" dir="auto">{setLabel(set)}</span>
          {#if running}
            <span class="decks-nb-meta">{runMeta()}</span>
          {:else if checking !== null}
            <span class="decks-nb-meta">{checking}</span>
          {:else}
            <span class="decks-nb-meta"
              >{meta.text}{#if meta.warn}{" · "}<span class="decks-nb-warn"
                  >{meta.warn}</span
                >{/if}</span
            >
          {/if}
        </span>
        <span use:icon={"chevron-right"}></span>
      </button>
    {/each}
    {#if coverage.total > 0 || coverage.busy}
      <button
        class="decks-nb-out decks-nb-out-hit"
        type="button"
        onclick={onCoverage}
      >
        <span
          class="decks-nb-plate decks-nb-plate-muted"
          class:decks-nb-spin={coverage.busy}
          ><span use:icon={coverage.busy ? "loader" : "bar-chart-2"}
          ></span></span
        >
        <span class="decks-nb-out-text">
          <span class="decks-nb-out-name"
            >{t.tileCoverage} · {I18n.format(t.coverageIdeas, {
              count: coverage.total,
            })}</span
          >
          <span class="decks-nb-meta"
            >{I18n.format(t.coverageSummary, {
              holding: coverage.holding,
              none: coverage.none,
            })}</span
          >
        </span>
        <span use:icon={"chevron-right"}></span>
      </button>
    {/if}
    {#each Object.entries(nb.outcomes) as [id, outcome] (id)}
      {#if (outcome.nothingNew || outcome.error) && !nb.setById(id)}
        <div class="decks-nb-out">
          <span class="decks-nb-plate decks-nb-plate-muted"
            ><span use:icon={outcome.error ? "alert-triangle" : "info"}
            ></span></span
          >
          <span class="decks-nb-out-text">
            <span class="decks-nb-out-name"
              >{outcome.error ? t.failedSet : t.nothingNew}</span
            >
            <span class="decks-nb-meta"
              >{outcome.error ?? t.nothingNewBody}</span
            >
          </span>
        </div>
      {/if}
    {/each}
    {#if nb.sets.length === 0 && !nb.run && coverage.total === 0 && !coverage.busy}
      <p class="decks-nb-meta decks-nb-none">{t.nothingMade}</p>
    {/if}
  </div>
  <div class="decks-nb-offer" class:decks-nb-offer-flat={heading}>
    <PackOfferCard credits={nb.credits} />
  </div>
  {#if nb.run || nb.sets.length > 0}
    <p class="decks-nb-meta decks-nb-foot">{t.keepsWorking}</p>
  {/if}
</div>

<style>
  .decks-nb-studio {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .decks-nb-colhead {
    display: flex;
    align-items: center;
    padding: 12px 16px 8px;
  }

  .decks-nb-coltitle {
    flex: 1;
    font-weight: 600;
  }

  .decks-nb-tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .decks-nb-tiles-flat {
    padding: 2px 12px 0;
  }

  .decks-nb-offer-flat {
    --decks-nb-card-bg: var(--background-secondary);
    padding: 0 12px;
  }

  .decks-nb-tile {
    position: relative;
    border-radius: var(--decks-nb-radius);
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-tiles-flat .decks-nb-tile {
    background: var(--background-secondary);
    box-shadow: none;
  }

  .decks-nb-tile-hit {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 10px;
    padding: 12px;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    border-radius: var(--decks-nb-radius);
    cursor: pointer;
    white-space: normal;
  }

  .decks-nb-tile-hit:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .decks-nb-tile-name {
    display: block;
    font-weight: 600;
  }

  .decks-nb-pen {
    min-width: 0;
    position: absolute;
    inset-inline-end: 6px;
    top: 6px;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
  }

  .decks-nb-decknote {
    margin: 10px 4px 0;
  }

  .decks-nb-tiles-flat ~ .decks-nb-decknote {
    margin: 10px 16px 0;
  }

  .decks-nb-made-title {
    margin: 20px 0 8px 4px;
  }

  .decks-nb-tiles-flat ~ .decks-nb-made-title {
    margin: 16px 16px 6px;
  }

  .decks-nb-made {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 8px;
  }

  .decks-nb-made-card {
    background: var(--background-primary);
    border-radius: var(--decks-nb-radius);
    box-shadow: var(--decks-nb-ring);
    padding: 4px 0;
  }

  .decks-nb-out {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-m);
    color: inherit;
  }

  .decks-nb-out-hit {
    width: 100%;
    height: auto;
    border: 0;
    background: transparent;
    box-shadow: none;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-out-hit:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-out-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .decks-nb-out-name {
    font-weight: 600;
    font-size: var(--font-ui-small);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-warn {
    color: var(--decks-nb-warn);
  }

  .decks-nb-none {
    padding: 12px;
    margin: 0;
  }

  .decks-nb-foot {
    margin: 10px 14px 0;
  }
</style>
