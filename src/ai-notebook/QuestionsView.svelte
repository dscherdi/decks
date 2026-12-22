<script lang="ts">
  import {
    DEFAULT_EXAM_SETTINGS,
    EXAMS_PROFILE_ID,
    I18n,
    autoWeightByPages,
    blueprintTotal,
    clampSectionQuestions,
    conceptsByPage,
    isPlannable,
    questionCredits,
    scenarioSizes,
    sectionHasNothingToLearn,
    sectionsForSelection,
    sourceTitle,
    type AiNotebookSource,
    type AiQuestionStyle,
    type BlueprintSection,
    type ExamSettings,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";
  import EstimateBox from "./EstimateBox.svelte";
  import ExamSettingsSheet from "./ExamSettingsSheet.svelte";
  import type { ShortRun } from "./short";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    onBack: () => void;
    /** After the questions are queued: back to the list, where the set appears. */
    onMade: () => void;
    onShort: (run: ShortRun) => void;
  }

  const { nb, onBack, onMade, onShort }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  const DEFAULT_QUESTIONS = 10;
  const STYLE_KEY = "decks-nb-question-style";

  function storedStyle(): AiQuestionStyle {
    return nb.app.loadLocalStorage(STYLE_KEY) === "scenario"
      ? "scenario"
      : "single";
  }

  let style = $state<AiQuestionStyle>(storedStyle());

  function pickStyle(next: AiQuestionStyle): void {
    style = next;
    nb.app.saveLocalStorage(STYLE_KEY, next);
  }

  const pdfs = $derived(nb.ticked.filter((s) => s.kind === "pdf"));
  let pdfKey = $state<string | null>(null);
  const pdf = $derived(pdfs.find((s) => s.key === pdfKey) ?? pdfs[0]);
  let plans = $state<Record<string, Record<string, number>>>({});
  const plan = $derived(pdf ? (plans[pdf.key] ?? null) : null);

  /** The PDF's chosen chapters, or its top-level ones, or the whole document as one section. */
  function sectionsOf(
    source: AiNotebookSource,
    counts: Record<string, number> | null
  ): BlueprintSection[] {
    const loaded = nb.store.get(source.key);
    const chosenIds =
      source.selectedIds.length > 0
        ? source.selectedIds
        : loaded.chapters.map((c) => c.id);
    const cardsByPage = nb.cardsByPage(source);
    const coverage = nb.coverageOf(source);
    const perPage = conceptsByPage(coverage.concepts);
    const picked = sectionsForSelection(loaded.chapters, new Set(chosenIds));
    const sections =
      picked.length > 0
        ? picked
        : [
            {
              id: "all",
              title: sourceTitle(source),
              pages: Array.from({ length: loaded.numPages }, (_, i) => i + 1),
            },
          ];
    return sections.map((section) => {
      const pages = section.pages;
      return {
        id: section.id,
        title: section.title,
        startPage: pages[0] ?? 0,
        endPage: pages[pages.length - 1] ?? 0,
        pages: pages.length,
        cards: pages.reduce((n, p) => n + (cardsByPage[p] ?? 0), 0),
        questions: counts?.[section.id] ?? 0,
        excluded: sectionHasNothingToLearn(pages, coverage.extracted, perPage),
      };
    });
  }

  const sections = $derived(pdf ? sectionsOf(pdf, plan) : []);
  const planned = $derived(sections.filter(isPlannable));
  const leftOut = $derived(sections.filter((s) => s.excluded));
  const total = $derived(blueprintTotal(sections));
  const scenarios = $derived(
    style === "scenario"
      ? planned.reduce((n, s) => n + scenarioSizes(s.questions).length, 0)
      : 0
  );

  const toRead = $derived(pdf ? (nb.readingFor([pdf])?.toRead ?? 0) : 0);
  const need = $derived(
    nb.credits?.estimates && total > 0
      ? questionCredits(nb.credits.estimates, total, toRead)
      : null
  );

  // Each PDF opens with ten questions spread by length; an outline that loads later is planned again.
  $effect(() => {
    if (!pdf || sections.length === 0) return;
    if (plan && sections.some((s) => s.id in plan)) return;
    setPlan(autoWeightByPages(sections, DEFAULT_QUESTIONS));
  });

  function setPlan(next: BlueprintSection[]): void {
    if (!pdf) return;
    plans = {
      ...plans,
      [pdf.key]: Object.fromEntries(next.map((s) => [s.id, s.questions])),
    };
  }

  function setSection(id: string, value: number): void {
    setPlan(
      sections.map((s) =>
        s.id === id ? { ...s, questions: clampSectionQuestions(value) } : s
      )
    );
  }

  /** One more or one fewer, taken where the plan is furthest from a spread by length. */
  function stepTotal(delta: 1 | -1): void {
    const next = Math.max(0, total + delta);
    if (next === total || planned.length === 0) return;
    const target = new Map(
      autoWeightByPages(sections, next).map((s) => [s.id, s.questions])
    );
    const gap = (s: BlueprintSection): number =>
      ((target.get(s.id) ?? 0) - s.questions) * delta;
    const candidates = planned.filter((s) => delta > 0 || s.questions > 0);
    const pick = candidates.reduce(
      (best, s) => (gap(s) > gap(best) ? s : best),
      candidates[0]
    );
    if (pick) setSection(pick.id, pick.questions + delta);
  }

  function spread(): void {
    setPlan(autoWeightByPages(sections, total > 0 ? total : DEFAULT_QUESTIONS));
  }

  function pagesOf(s: BlueprintSection): string {
    return s.startPage === s.endPage
      ? I18n.format(g.reader.selectionPage, { page: s.startPage })
      : I18n.format(t.pagesShort, {
          range: `${s.startPage}–${s.endPage}`,
        });
  }

  function sectionMeta(s: BlueprintSection): string {
    const parts = [pagesOf(s)];
    if (s.cards === 0) parts.push(t.noCardsYet);
    else if (style === "scenario" && s.questions > 0) {
      const n = scenarioSizes(s.questions).length;
      parts.push(
        n > 0
          ? I18n.format(t.scenarioCount, { count: n })
          : I18n.format(t.setQuestionCount, { count: s.questions })
      );
    }
    return parts.join(" · ");
  }

  function make(): void {
    if (!pdf) return;
    const chosen = planned
      .filter((s) => s.questions > 0)
      .map((s) => ({
        id: s.id,
        title: s.title,
        startPage: s.startPage,
        endPage: s.endPage,
        count: s.questions,
      }));
    if (chosen.length === 0) return;
    if (need !== null && nb.credits?.short(need)) {
      onShort({
        need,
        title: t.examQuestionsTitle,
        sub: `${sourceTitle(pdf)} · ${I18n.format(t.setQuestionCount, { count: total })}`,
        icon: "list-checks",
      });
      return;
    }
    nb.start({ id: "questions", sourceKey: pdf.key, sections: chosen, style });
    onMade();
  }

  // --- Exam settings ---
  let examDefaults = $state<ExamSettings | null>(null);
  let settingsOpen = $state(false);

  $effect(() => {
    const planner = nb.svc.examPlanner;
    if (examDefaults || !planner) return;
    void planner
      .defaults(EXAMS_PROFILE_ID)
      .then(
        (loaded) =>
          (examDefaults = { ...DEFAULT_EXAM_SETTINGS, ...(loaded ?? {}) })
      )
      .catch(() => {});
  });

  function saveDefaults(next: ExamSettings): void {
    examDefaults = next;
    void nb.svc.examPlanner
      ?.saveDefaults(EXAMS_PROFILE_ID, $state.snapshot(next))
      .catch(() => {});
  }

  const settingsSummary = $derived(
    examDefaults
      ? [
          examDefaults.questionCount === 0
            ? t.allQuestions
            : I18n.format(t.setQuestionCount, {
                count: examDefaults.questionCount,
              }),
          examDefaults.timeLimitMinutes === 0
            ? t.noTimeLimit
            : I18n.format(t.minutesShort, {
                count: examDefaults.timeLimitMinutes,
              }),
          I18n.format(t.passAt, { score: examDefaults.passScorePct }),
        ].join(" · ")
      : ""
  );
</script>

<div class="decks-nb-questions decks-nb-docked">
  <div class="decks-nb-docked-scroll">
    <div class="decks-nb-q-inner">
      <div class="decks-nb-q-head">
        <button class="decks-nb-back" type="button" onclick={onBack}>
          <span use:icon={"chevron-left"}></span>
          {t.backToStudio}
        </button>
        <h2 class="decks-nb-q-title">{t.examQuestionsTitle}</h2>
        {#if pdf}
          <p class="decks-nb-meta decks-nb-q-lead" dir="auto">
            {I18n.format(t.examQuestionsLead, { source: sourceTitle(pdf) })}
          </p>
        {/if}
      </div>

      {#if pdfs.length > 1}
        <div class="decks-nb-chiprow">
          {#each pdfs as source (source.key)}
            <button
              class="decks-nb-chip"
              class:decks-nb-chip-on={source.key === pdf?.key}
              type="button"
              aria-pressed={source.key === pdf?.key}
              onclick={() => (pdfKey = source.key)}
            >
              <span use:icon={"file-text"}></span>
              <span dir="auto">{sourceTitle(source)}</span>
            </button>
          {/each}
        </div>
      {/if}

      {#if !pdf || sections.length === 0}
        <p class="decks-nb-meta">{g.blueprint.empty}</p>
      {:else}
        <section class="decks-nb-q-summary" aria-label={t.examQuestionsTitle}>
          <div class="decks-nb-q-total">
            <button
              class="decks-nb-round decks-nb-q-round"
              type="button"
              aria-label={t.fewerQuestions}
              disabled={total === 0}
              onclick={() => stepTotal(-1)}
            >
              <span use:icon={"minus"}></span>
            </button>
            <p class="decks-nb-q-count" aria-live="polite">
              <span class="decks-nb-q-number">{total}</span>
              <span>{I18n.format(t.questionsWord, { count: total })}</span>
            </p>
            <button
              class="decks-nb-round decks-nb-q-round"
              type="button"
              aria-label={t.moreQuestions}
              disabled={planned.length === 0}
              onclick={() => stepTotal(1)}
            >
              <span use:icon={"plus"}></span>
            </button>
          </div>
          <div class="decks-nb-seg decks-nb-q-kind" role="radiogroup" aria-label={t.questionKind}>
            <button
              type="button"
              role="radio"
              aria-checked={style === "single"}
              onclick={() => pickStyle("single")}>{t.kindSingle}</button
            >
            <button
              type="button"
              role="radio"
              aria-checked={style === "scenario"}
              onclick={() => pickStyle("scenario")}>{t.kindScenarios}</button
            >
          </div>
          <p class="decks-nb-meta decks-nb-q-kind-lead">
            {style === "scenario" ? t.kindScenariosLead : t.kindSingleLead}
          </p>
        </section>

        <div class="decks-nb-section-head">
          <h3 class="decks-nb-section-title">{t.byChapter}</h3>
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            disabled={planned.length === 0}
            onclick={spread}>{t.spreadByLength}</button
          >
        </div>
        {#if planned.length > 0}
          <div class="decks-nb-group">
            {#each planned as s (s.id)}
              <div class="decks-nb-q-row">
                <span class="decks-nb-q-row-text">
                  <span class="decks-nb-q-row-name" dir="auto">{s.title}</span>
                  <span class="decks-nb-meta">{sectionMeta(s)}</span>
                </span>
                <span class="decks-nb-q-stepper">
                  <button
                    type="button"
                    aria-label={I18n.format(t.fewerFrom, { title: s.title })}
                    disabled={s.questions === 0}
                    onclick={() => setSection(s.id, s.questions - 1)}
                  >
                    <span use:icon={"minus"}></span>
                  </button>
                  <span class="decks-nb-q-step-value">{s.questions}</span>
                  <button
                    type="button"
                    aria-label={I18n.format(t.moreFrom, { title: s.title })}
                    onclick={() => setSection(s.id, s.questions + 1)}
                  >
                    <span use:icon={"plus"}></span>
                  </button>
                </span>
              </div>
            {/each}
          </div>
        {/if}
        {#if leftOut.length > 0}
          <p class="decks-nb-meta decks-nb-q-left">
            {I18n.format(t.leftOut, {
              titles: leftOut.map((s) => s.title).join(", "),
            })}
          </p>
        {/if}

        <button
          class="decks-nb-q-settings"
          type="button"
          disabled={!examDefaults}
          onclick={() => (settingsOpen = true)}
        >
          <span class="decks-nb-q-settings-icon" use:icon={"sliders-horizontal"}
          ></span>
          <span class="decks-nb-q-row-text">
            <span class="decks-nb-q-row-name">{t.examSettings}</span>
            <span class="decks-nb-meta">{settingsSummary}</span>
          </span>
          <span class="decks-nb-q-settings-icon decks-nb-flip" use:icon={"chevron-right"}
          ></span>
        </button>
        {#if total > 0}
          <EstimateBox credits={nb.credits} {need} {toRead} />
        {/if}
      {/if}
    </div>
  </div>

  <footer class="decks-nb-dockbar">
    <button
      class="decks-nb-btn decks-nb-btn-primary decks-nb-dock-main"
      type="button"
      disabled={!pdf || total === 0}
      onclick={make}
    >
      <span use:icon={"sparkles"}></span>
      {style === "scenario" && scenarios > 0
        ? I18n.format(t.makeScenarios, { scenarios, count: total })
        : I18n.format(t.makeQuestions, { count: total })}
    </button>
  </footer>
</div>

{#if settingsOpen && examDefaults}
  <ExamSettingsSheet
    settings={examDefaults}
    meaningAvailable={nb.svc.aiProvider === "decks-pro"}
    onChange={saveDefaults}
    onClose={() => (settingsOpen = false)}
  />
{/if}

<style>
  .decks-nb-q-inner {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .decks-nb-q-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-q-title {
    margin: 4px 0 0;
    font-size: var(--font-ui-large);
    font-weight: 700;
    line-height: 1.3;
  }

  .decks-nb-q-lead {
    margin: 2px 0 0;
  }

  .decks-nb-q-summary {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-card-bg);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-q-total {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .decks-nb-q-round {
    width: 40px;
    height: 40px;
  }

  .decks-nb-q-count {
    flex: 1;
    min-width: 0;
    margin: 0;
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 8px;
    color: var(--text-muted);
  }

  .decks-nb-q-number {
    font-family: var(--font-monospace);
    font-size: 2em;
    font-weight: 700;
    line-height: 1.1;
    color: var(--text-normal);
  }

  .decks-nb-q-kind {
    border-radius: var(--radius-m);
  }

  /* Long labels wrap rather than cut off. */
  .decks-nb-q-kind button {
    min-height: 34px;
    border-radius: calc(var(--radius-m) - 2px);
    white-space: normal;
    line-height: 1.25;
  }

  .decks-nb-q-kind button[aria-checked="true"] {
    background: var(--background-primary);
    color: var(--text-normal);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-q-kind-lead {
    margin: -4px 0 0;
  }

  .decks-nb-q-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 8px 14px;
    min-height: 56px;
  }

  .decks-nb-q-row-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: start;
  }

  .decks-nb-q-row-name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-q-stepper {
    flex: none;
    display: flex;
    align-items: center;
    border-radius: var(--radius-m);
    background: var(--background-modifier-hover);
  }

  .decks-nb-q-stepper button {
    width: 36px;
    height: 36px;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-normal);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .decks-nb-q-stepper button:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .decks-nb-q-step-value {
    min-width: 22px;
    text-align: center;
    font-family: var(--font-monospace);
  }

  .decks-nb-q-left {
    margin: -4px 2px 0;
  }

  .decks-nb-q-settings {
    width: 100%;
    height: auto;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 12px 12px 14px;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-card-bg);
    box-shadow: var(--decks-nb-ring);
    color: var(--text-normal);
    font-size: inherit;
    font-weight: inherit;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-q-settings:disabled {
    cursor: default;
  }

  .decks-nb-q-settings-icon {
    flex: none;
    color: var(--text-muted);
  }
</style>
