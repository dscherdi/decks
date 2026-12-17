<script lang="ts">
  import {
    DEFAULT_EXAM_SETTINGS,
    EXAMS_PROFILE_ID,
    I18n,
    autoWeightByPages,
    conceptsByPage,
    formatPageList,
    sectionHasNothingToLearn,
    sectionsForSelection,
    sourceTitle,
    type AiNotebookAmount,
    type AiNotebookSource,
    type BlueprintSection,
    type ExamSettings,
  } from "@decks/core";
  import ExamBlueprintPanel from "../components/ExamBlueprintPanel.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import type { StudioForm } from "./StudioPanel.svelte";

  interface Props {
    nb: NotebookController;
    form: StudioForm;
    onClose: () => void;
    onCoverage: () => void;
  }

  const { nb, form, onClose, onCoverage }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  const DEFAULT_QUESTIONS = 10;

  // --- Flashcards ---
  let amount = $state<AiNotebookAmount>("standard");
  let chosen = $state<Set<string>>(new Set());
  let focus = $state("");
  const topicOnly = $derived(nb.sources.length === 0);

  $effect.pre(() => {
    if (chosen.size === 0 && nb.ticked.length > 0)
      chosen = new Set(nb.ticked.map((s) => s.key));
  });

  function toggleSource(key: string): void {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    chosen = next;
  }

  function short(text: string): string {
    return text.length > 40 ? `${text.slice(0, 39)}…` : text;
  }

  function makeFlashcards(): void {
    const brief = focus.trim();
    if (topicOnly) {
      if (!brief) return;
      nb.start({
        id: "flashcards",
        amount,
        sources: [],
        focus: brief,
        scope: short(brief),
      });
      if (!nb.session.notebook.name) nb.rename(brief);
      onClose();
      return;
    }
    const sources = nb.sources.filter((s) => chosen.has(s.key));
    if (sources.length === 0) return;
    const scope = brief || undefined;
    nb.start({
      id: "flashcards",
      amount,
      sources: sources.map((s) => s.key),
      ...(brief ? { focus: brief } : {}),
      ...(scope ? { scope: short(scope) } : {}),
    });
    onClose();
  }

  // --- Questions ---
  const pdfs = $derived(nb.ticked.filter((s) => s.kind === "pdf"));
  let pdfKey = $state<string | null>(null);
  const pdf = $derived(pdfs.find((s) => s.key === pdfKey) ?? pdfs[0]);
  let plan = $state<Record<string, number>>({});
  let examSettings = $state<ExamSettings>({ ...DEFAULT_EXAM_SETTINGS });
  let savedDefaults = $state(false);

  $effect(() => {
    const planner = nb.svc.examPlanner;
    if (form !== "questions" || !planner) return;
    void planner
      .defaults(EXAMS_PROFILE_ID)
      .then((loaded) => {
        if (loaded) examSettings = { ...DEFAULT_EXAM_SETTINGS, ...loaded };
      })
      .catch(() => {});
  });

  function sectionsOf(source: AiNotebookSource): BlueprintSection[] {
    const loaded = nb.store.get(source.key);
    const ids =
      source.selectedIds.length > 0
        ? source.selectedIds
        : loaded.chapters.map((c) => c.id);
    const counts = nb.cardsByPage(source);
    const coverage = nb.coverageOf(source);
    const perPage = conceptsByPage(coverage.concepts);
    const picked = sectionsForSelection(loaded.chapters, new Set(ids));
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
        cards: pages.reduce((n, p) => n + (counts[p] ?? 0), 0),
        questions: plan[section.id] ?? 0,
        excluded: sectionHasNothingToLearn(pages, coverage.extracted, perPage),
      };
    });
  }

  const sections = $derived(pdf ? sectionsOf(pdf) : []);

  let planned = false;
  $effect(() => {
    if (form !== "questions" || planned || sections.length === 0) return;
    planned = true;
    plan = Object.fromEntries(
      autoWeightByPages(sections, DEFAULT_QUESTIONS).map((s) => [
        s.id,
        s.questions,
      ])
    );
  });

  function makeQuestions(): void {
    if (!pdf) return;
    const picked = sections
      .filter((s) => !s.excluded && s.questions > 0)
      .map((s) => ({
        id: s.id,
        title: s.title,
        startPage: s.startPage,
        endPage: s.endPage,
        count: s.questions,
      }));
    if (picked.length === 0) return;
    nb.start({ id: "questions", sourceKey: pdf.key, sections: picked });
    onClose();
  }

  async function saveDefaults(): Promise<void> {
    await nb.svc.examPlanner
      ?.saveDefaults(EXAMS_PROFILE_ID, $state.snapshot(examSettings))
      .catch(() => {});
    savedDefaults = true;
  }

  // --- Fill gaps ---
  let gapsTab = $state<"ideas" | "pages">("ideas");
  const ideaRows = $derived(
    nb.ticked.flatMap((source) =>
      nb
        .conceptRows(source)
        .filter((r) => r.state === "no_card")
        .map((row) => ({ source, row, key: `${source.key}|${row.id}` }))
    )
  );
  const pageRows = $derived(
    nb.ticked
      .filter((s) => s.kind === "pdf")
      .map((source) => ({ source, pages: nb.pagesWithoutCards(source) }))
  );
  const pageCount = $derived(pageRows.reduce((n, p) => n + p.pages.length, 0));
  let pickedIdeas = $state<Set<string> | null>(null);
  const ideasOn = $derived(pickedIdeas ?? new Set(ideaRows.map((i) => i.key)));
  const ideaCount = $derived(ideaRows.filter((i) => ideasOn.has(i.key)).length);

  function toggleIdea(key: string): void {
    const next = new Set(ideasOn);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    pickedIdeas = next;
  }

  function makeGaps(): void {
    if (gapsTab === "ideas") {
      const bySource = new Map<string, typeof ideaRows>();
      for (const item of ideaRows) {
        if (!ideasOn.has(item.key)) continue;
        bySource.set(item.source.key, [
          ...(bySource.get(item.source.key) ?? []),
          item,
        ]);
      }
      for (const [sourceKey, items] of bySource) {
        nb.start({
          id: "fill_gaps",
          sourceKey,
          ideas: items.map((i) => ({
            term: i.row.term,
            page: i.source.kind === "pdf" ? i.row.page : null,
            conceptId: i.row.id,
          })),
          pages: [],
        });
      }
    } else {
      for (const { source, pages } of pageRows) {
        if (pages.length > 0)
          nb.start({
            id: "fill_gaps",
            sourceKey: source.key,
            ideas: [],
            pages,
          });
      }
    }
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
    {#if form === "flashcards"}
      <div>
        <h3 class="decks-nb-sheet-title">{t.flashcardsTitle}</h3>
        <p class="decks-nb-meta decks-nb-lead">
          {topicOnly ? t.topicLead : t.flashcardsLead}
        </p>
      </div>
      <div>
        <span class="decks-nb-label">{t.howMany}</span>
        <div class="decks-nb-seg" role="group" aria-label={t.howMany}>
          <button
            type="button"
            aria-pressed={amount === "fewer"}
            onclick={() => (amount = "fewer")}>{t.fewer}</button
          >
          <button
            type="button"
            aria-pressed={amount === "standard"}
            onclick={() => (amount = "standard")}>{t.standard}</button
          >
          <button
            type="button"
            aria-pressed={amount === "more"}
            onclick={() => (amount = "more")}>{t.more}</button
          >
        </div>
      </div>
      {#if topicOnly}
        <label>
          <span class="decks-nb-label">{t.topic}</span>
          <input
            class="decks-nb-field"
            type="text"
            bind:value={focus}
            placeholder={t.topicPlaceholder}
          />
        </label>
      {:else}
        <div>
          <span class="decks-nb-label">{t.from}</span>
          <div class="decks-nb-chiprow">
            {#each nb.sources as source (source.key)}
              <button
                class="decks-nb-chip"
                class:decks-nb-chip-on={chosen.has(source.key)}
                type="button"
                aria-pressed={chosen.has(source.key)}
                onclick={() => toggleSource(source.key)}
              >
                <span dir="auto">{sourceTitle(source)}</span>
              </button>
            {/each}
          </div>
        </div>
        <label>
          <span class="decks-nb-label"
            >{t.focus}
            <span class="decks-nb-optional">{t.focusOptional}</span></span
          >
          <input
            class="decks-nb-field"
            type="text"
            bind:value={focus}
            placeholder={t.focusPlaceholder}
          />
        </label>
      {/if}
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        disabled={topicOnly ? !focus.trim() : chosen.size === 0}
        onclick={makeFlashcards}>{t.makeFlashcards}</button
      >
    {:else if form === "questions"}
      <div>
        <h3 class="decks-nb-sheet-title">{t.questionsTitle}</h3>
        <p class="decks-nb-meta decks-nb-lead">{t.questionsLead}</p>
      </div>
      {#if pdfs.length > 1}
        <div class="decks-nb-chiprow">
          {#each pdfs as source (source.key)}
            <button
              class="decks-nb-chip"
              class:decks-nb-chip-on={source.key === pdf?.key}
              type="button"
              onclick={() => (pdfKey = source.key)}
            >
              <span dir="auto">{sourceTitle(source)}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if pdf}
        <ExamBlueprintPanel
          {sections}
          settings={examSettings}
          meaningAvailable={nb.svc.aiProvider === "decks-pro"}
          {savedDefaults}
          onSections={(next) =>
            (plan = Object.fromEntries(next.map((s) => [s.id, s.questions])))}
          onSettings={(next) => {
            examSettings = next;
            savedDefaults = false;
          }}
          onSaveDefaults={() => void saveDefaults()}
          onGenerate={makeQuestions}
        />
      {/if}
    {:else}
      <div>
        <h3 class="decks-nb-sheet-title">{t.fillGapsTitle}</h3>
        <p class="decks-nb-meta decks-nb-lead">{t.fillGapsLead}</p>
      </div>
      <div class="decks-nb-seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={gapsTab === "ideas"}
          onclick={() => (gapsTab = "ideas")}
          >{I18n.format(t.ideasTab, { count: ideaRows.length })}</button
        >
        <button
          type="button"
          role="tab"
          aria-selected={gapsTab === "pages"}
          onclick={() => (gapsTab = "pages")}
          >{I18n.format(t.pagesTab, { count: pageCount })}</button
        >
      </div>
      {#if gapsTab === "ideas"}
        {#if ideaRows.length === 0}
          <p class="decks-nb-meta">{t.fillGapsNoIdeas}</p>
          <button
            class="decks-nb-btn"
            type="button"
            onclick={() => {
              onClose();
              onCoverage();
            }}>{t.tileCoverage}</button
          >
        {:else}
          <div class="decks-nb-list">
            {#each ideaRows as item (item.key)}
              <button
                class="decks-nb-listrow"
                type="button"
                role="checkbox"
                aria-checked={ideasOn.has(item.key)}
                onclick={() => toggleIdea(item.key)}
              >
                <span
                  class="decks-nb-check"
                  class:decks-nb-check-on={ideasOn.has(item.key)}
                  aria-hidden="true"
                ></span>
                <span class="decks-nb-listtext">
                  <span class="decks-nb-listname" dir="auto"
                    >{item.row.term}</span
                  >
                  <span class="decks-nb-meta">
                    {item.source.kind === "pdf"
                      ? I18n.format(
                          I18n.t.modals.aiGenerator.reader.selectionPage,
                          { page: item.row.page }
                        )
                      : sourceTitle(item.source)}
                  </span>
                </span>
              </button>
            {/each}
          </div>
        {/if}
        <p class="decks-nb-meta">{t.fillGapsHint}</p>
        <button
          class="decks-nb-btn decks-nb-btn-primary"
          type="button"
          disabled={ideaCount === 0}
          onclick={makeGaps}
        >
          {I18n.format(t.makeForIdeas, { count: ideaCount })}
        </button>
      {:else}
        <div class="decks-nb-list">
          {#each pageRows as item (item.source.key)}
            <div class="decks-nb-listrow">
              <span class="decks-nb-listtext">
                <span class="decks-nb-listname" dir="auto"
                  >{sourceTitle(item.source)}</span
                >
                <span class="decks-nb-meta"
                  >{item.pages.length > 0
                    ? formatPageList(item.pages)
                    : t.allPagesCovered}</span
                >
              </span>
            </div>
          {/each}
        </div>
        <button
          class="decks-nb-btn decks-nb-btn-primary"
          type="button"
          disabled={pageCount === 0}
          onclick={makeGaps}
        >
          {I18n.format(t.makeForPages, { count: pageCount })}
        </button>
      {/if}
    {/if}
    <button class="decks-nb-btn" type="button" onclick={onClose}
      >{t.cancel}</button
    >
  </div>
</div>

<style>
  .decks-nb-lead {
    margin: 4px 0 0;
  }

  .decks-nb-optional {
    font-weight: 400;
  }

  .decks-nb-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 40vh;
    overflow-y: auto;
  }

  .decks-nb-listrow {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 6px;
    height: auto;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-listtext {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .decks-nb-listname {
    font-weight: 600;
  }
</style>
