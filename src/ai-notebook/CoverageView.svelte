<script lang="ts">
  import {
    I18n,
    cardsForConcepts,
    chapterSpans,
    countCoverage,
    coverageLevel,
    groupCoverage,
    pageConceptTone,
    pageSpans,
    sourceTitle,
    unitLabel,
    type ConceptRow,
    type CoverageGroup,
    type CoverageSpan,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";
  import { icon, type RenderMarkdown } from "./ui";
  import { titleText } from "../utils/title-text";

  interface Props {
    nb: NotebookController;
    renderMarkdown: RenderMarkdown;
    onBack: () => void;
  }

  const { nb, renderMarkdown, onBack }: Props = $props();
  const renderTitle = (source: string, el: HTMLElement): void => void renderMarkdown(source, el);
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const c = g.coverage;

  const readable = $derived(nb.studioTicked.filter((s) => s.kind !== "photos"));
  let chosenKey = $state<string | null>(null);
  const source = $derived(
    readable.find((s) => s.key === chosenKey) ?? readable[0]
  );
  const cov = $derived(source ? nb.coverageOf(source) : null);
  const rows = $derived(source ? nb.conceptRows(source) : []);
  const isPdf = $derived(source?.kind === "pdf");
  const scope = $derived(
    source
      ? isPdf
        ? nb.store.pagesInUse(source)
        : nb.store.noteUnits(source).map((u) => u.n)
      : []
  );
  const pages = $derived(
    [...new Set([...(cov?.extracted ?? []), ...scope])].sort((a, b) => a - b)
  );
  const unread = $derived(scope.filter((p) => !cov?.extracted.has(p)).length);
  const read = $derived(scope.length - unread);
  const byPage = $derived.by(() => {
    if (!source) return {};
    if (isPdf) return nb.cardsByPage(source);
    const out: Record<number, number> = {};
    for (const row of rows) out[row.page] = (out[row.page] ?? 0) + row.cards;
    return out;
  });
  const ideasPerPage = $derived.by(() => {
    const out: Record<number, number> = {};
    for (const row of rows) out[row.page] = (out[row.page] ?? 0) + 1;
    return out;
  });

  const count = $derived(countCoverage(rows));
  const weak = $derived(rows.filter((r) => coverageLevel(r.state) === "weak"));
  const chapters = $derived(
    source && isPdf ? chapterSpans(nb.store.get(source.key).chapters) : []
  );
  const spans = $derived.by((): CoverageSpan[] => {
    if (!source) return [];
    if (isPdf) return chapters.length > 0 ? chapters : pageSpans(pages);
    return nb.store.noteUnits(source).map((u) => ({
      id: `s${u.n}`,
      title: u.heading || null,
      from: u.n,
      to: u.n,
    }));
  });
  const groups = $derived(groupCoverage(rows, spans));
  const groupsTitle = $derived(
    !isPdf ? t.bySection : chapters.length > 0 ? t.byChapter : t.byPages
  );
  const canRework = $derived(Boolean(nb.svc.repairCards));

  let openId = $state<string | null>(null);
  const group = $derived(
    openId ? groups.find((x) => x.id === openId) : undefined
  );
  let selected = $state<Set<string>>(new Set());
  let showGrid = $state(false);

  // Nothing read yet: opening Coverage starts reading.
  let started = false;
  $effect(() => {
    if (started || !source || !cov || cov.busy || cov.extracted.size > 0)
      return;
    // Reading takes credits, so it waits for its button; until the account is known, it waits too.
    if (nb.credits && (!nb.credits.checked || nb.credits.metered)) return;
    started = true;
    void nb.extract(source, c.failed);
  });

  function span(from: number, to: number): string {
    const range = from === to ? `${from}` : `${from}–${to}`;
    if (!isPdf) return from === to ? unitLabel(from, false) : `§${range}`;
    return from === to
      ? I18n.format(g.reader.selectionPage, { page: from })
      : I18n.format(t.pagesRange, { range });
  }

  function groupName(x: CoverageGroup): string {
    return x.title ?? span(x.from, x.to);
  }

  function groupCaption(x: CoverageGroup): string {
    const parts: string[] = x.title ? [span(x.from, x.to)] : [];
    if (x.count.no_card > 0)
      parts.push(I18n.format(t.groupNoCard, { count: x.count.no_card }));
    if (x.count.weak > 0)
      parts.push(I18n.format(t.groupWeak, { count: x.count.weak }));
    if (x.count.no_card === 0 && x.count.weak === 0) parts.push(t.groupCovered);
    return parts.join(" · ");
  }

  function where(page: number): string {
    return isPdf
      ? I18n.format(g.reader.selectionPage, { page })
      : unitLabel(page, false);
  }

  function percent(part: number, whole: number): string {
    return `${(part / Math.max(1, whole)) * 100}%`;
  }

  function openGroup(x: CoverageGroup): void {
    openId = x.id;
    selected = new Set(
      x.rows.filter((r) => r.state === "no_card").map((r) => r.id)
    );
  }

  function toggle(id: string): void {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    selected = next;
  }

  function makeFor(items: ConceptRow[]): void {
    if (!source || items.length === 0) return;
    nb.start({
      id: "fill_gaps",
      sourceKey: source.key,
      ideas: items.map((r) => ({
        term: r.term,
        page: isPdf ? r.page : null,
        conceptId: r.id,
      })),
      pages: [],
    });
    onBack();
  }

  function vaultIds(items: ConceptRow[], failing: boolean): string[] {
    if (!source) return [];
    const ids = cardsForConcepts(items, nb.cardsFor(source), failing)
      .map((card) => card.flashcardId)
      .filter((id): id is string => !!id);
    return [...new Set(ids)];
  }

  /** Missed often goes to repair; one card only goes to split. */
  function rework(row: ConceptRow): void {
    const failing = row.state === "failing";
    const ids = vaultIds([row], failing);
    if (ids.length > 0) nb.svc.repairCards?.(ids, !failing);
  }
</script>

{#snippet weakRow(row: ConceptRow)}
  <div class="decks-nb-cov-row">
    <span class="decks-nb-cov-text">
      <span class="decks-nb-cov-term" dir="auto">{row.term}</span>
      <span class="decks-nb-meta"
        >{row.state === "failing" ? t.weakFailing : t.weakThin} · {where(
          row.page
        )}</span
      >
    </span>
    {#if canRework}
      <button
        class="decks-nb-btn decks-nb-btn-small"
        type="button"
        disabled={vaultIds([row], row.state === "failing").length === 0}
        onclick={() => rework(row)}
      >
        {row.state === "failing" ? I18n.t.exam.aiMisses.repair : g.fixLabels.split}
      </button>
    {/if}
  </div>
{/snippet}

<div class="decks-nb-coverage decks-nb-docked">
  {#if group}
    <div class="decks-nb-docked-scroll">
      <div class="decks-nb-cov-inner">
        <div class="decks-nb-cov-head">
          <button
            class="decks-nb-back"
            type="button"
            onclick={() => (openId = null)}
          >
            <span use:icon={"chevron-left"}></span>
            {c.title}
          </button>
          <h2
            class="decks-nb-cov-title"
            dir="auto"
            use:titleText={{ text: groupName(group), render: renderTitle }}
          ></h2>
          <p class="decks-nb-meta decks-nb-cov-sub">
            {group.title ? `${span(group.from, group.to)} · ` : ""}{I18n.format(
              t.coveredOf,
              { covered: group.count.covered, total: group.count.total }
            )}
          </p>
        </div>

        {#if group.count.no_card > 0}
          <h3 class="decks-nb-section-title decks-nb-cov-section">
            {t.noCardTitle} · <span class="decks-nb-count"
              >{group.count.no_card}</span
            >
          </h3>
          <div class="decks-nb-group">
            {#each group.rows.filter((r) => r.state === "no_card") as row (row.id)}
              <button
                class="decks-nb-cov-row decks-nb-cov-pick"
                type="button"
                role="checkbox"
                aria-checked={selected.has(row.id)}
                onclick={() => toggle(row.id)}
              >
                <span
                  class="decks-nb-cov-box"
                  class:decks-nb-cov-box-on={selected.has(row.id)}
                >
                  {#if selected.has(row.id)}<span use:icon={"check"}></span>{/if}
                </span>
                <span class="decks-nb-cov-text">
                  <span class="decks-nb-cov-term" dir="auto">{row.term}</span>
                  {#if row.blurb}<span class="decks-nb-meta" dir="auto"
                      >{row.blurb}</span
                    >{/if}
                </span>
                <span class="decks-nb-meta">{where(row.page)}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if group.count.weak > 0}
          <h3 class="decks-nb-section-title decks-nb-cov-section">
            {t.weakTitle} · <span class="decks-nb-count"
              >{group.count.weak}</span
            >
          </h3>
          <div class="decks-nb-group">
            {#each group.rows.filter((r) => coverageLevel(r.state) === "weak") as row (row.id)}{@render weakRow(
                row
              )}{/each}
          </div>
        {/if}

        {#if group.count.covered > 0}
          <h3 class="decks-nb-section-title decks-nb-cov-section">
            {t.coveredTitle} · <span class="decks-nb-count"
              >{group.count.covered}</span
            >
          </h3>
          <div class="decks-nb-group">
            {#each group.rows.filter((r) => r.state === "holding") as row (row.id)}
              <div class="decks-nb-cov-row decks-nb-cov-row-slim">
                <span class="decks-nb-cov-ok" use:icon={"circle-check"}></span>
                <span class="decks-nb-cov-term decks-nb-cov-grow" dir="auto"
                  >{row.term}</span
                >
                <span class="decks-nb-meta"
                  >{I18n.format(t.setCount, { count: row.cards })} · {where(
                    row.page
                  )}</span
                >
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
    {#if group.count.no_card > 0}
      <footer class="decks-nb-dockbar">
        <button
          class="decks-nb-btn decks-nb-dock-side"
          type="button"
          disabled={selected.size === 0}
          onclick={() => (selected = new Set())}>{t.clearSelection}</button
        >
        <button
          class="decks-nb-btn decks-nb-btn-primary decks-nb-dock-main"
          type="button"
          disabled={selected.size === 0 || cov?.busy}
          onclick={() => makeFor(group.rows.filter((r) => selected.has(r.id)))}
        >
          <span use:icon={"sparkles"}></span>
          {I18n.format(t.makeForIdeas, { count: selected.size })}
        </button>
      </footer>
    {/if}
  {:else}
    <div class="decks-nb-docked-scroll">
      <div class="decks-nb-cov-inner">
        <div class="decks-nb-cov-head">
          <button class="decks-nb-back" type="button" onclick={onBack}>
            <span use:icon={"chevron-left"}></span>
            {t.backToStudio}
          </button>
          <h2 class="decks-nb-cov-title">{c.title}</h2>
        </div>
        {#if readable.length > 1}
          <div class="decks-nb-chiprow">
            {#each readable as s (s.key)}
              <button
                class="decks-nb-chip"
                class:decks-nb-chip-on={s.key === source?.key}
                type="button"
                onclick={() => (chosenKey = s.key)}
              >
                <span use:icon={s.kind === "pdf" ? "file-text" : "file"}></span>
                <span dir="auto">{sourceTitle(s)}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if !source || !cov}
          <p class="decks-nb-meta">{t.noTicked}</p>
        {:else}
          {#if cov.progress}
            {@const p = cov.progress}
            <div class="decks-nb-cov-progress" role="status">
              <div class="decks-nb-cov-progress-head">
                <span
                  >{I18n.format(c.progress, {
                    done: p.done,
                    total: p.total,
                    count: p.found,
                  })}</span
                >
                <button
                  class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                  type="button"
                  onclick={() => nb.stopExtraction(source)}
                  >{c.stopReading}</button
                >
              </div>
              <div class="decks-nb-bar">
                <span style:width={percent(p.done, p.total)}></span>
              </div>
            </div>
          {/if}

          {#if rows.length === 0 && !cov.progress}
            <div class="decks-nb-cov-start">
              <p class="decks-nb-meta">
                {pages.length === 0 ? c.needsSelection : c.empty}
              </p>
              <button
                class="decks-nb-btn decks-nb-btn-primary"
                type="button"
                disabled={cov.busy || pages.length === 0}
                onclick={() => void nb.extract(source, c.failed)}
              >
                {cov.busy ? c.extracting : c.extract}
              </button>
            </div>
          {:else if rows.length > 0}
            <section class="decks-nb-cov-summary" aria-label={c.title}>
              <p class="decks-nb-cov-big">
                {I18n.format(t.coveredOf, {
                  covered: count.covered,
                  total: count.total,
                })}
              </p>
              <div
                class="decks-nb-cov-meter"
                role="img"
                aria-label={[
                  I18n.format(t.levelCovered, { count: count.covered }),
                  I18n.format(t.levelWeak, { count: count.weak }),
                  I18n.format(t.levelNoCard, { count: count.no_card }),
                ].join(", ")}
              >
                <span
                  class="decks-nb-cov-meter-covered"
                  style:width={percent(count.covered, count.total)}
                ></span>
                <span
                  class="decks-nb-cov-meter-weak"
                  style:width={percent(count.weak, count.total)}
                ></span>
              </div>
              <div class="decks-nb-cov-levels">
                <span
                  ><span use:icon={"circle-check"}></span>{I18n.format(
                    t.levelCovered,
                    { count: count.covered }
                  )}</span
                >
                <span
                  ><span use:icon={"circle-alert"}></span>{I18n.format(
                    t.levelWeak,
                    { count: count.weak }
                  )}</span
                >
                <span
                  ><span use:icon={"circle"}></span>{I18n.format(
                    t.levelNoCard,
                    { count: count.no_card }
                  )}</span
                >
              </div>
              {#if count.no_card > 0}
                <button
                  class="decks-nb-btn decks-nb-btn-primary decks-nb-cov-go"
                  type="button"
                  disabled={cov.busy}
                  onclick={() =>
                    makeFor(rows.filter((r) => r.state === "no_card"))}
                >
                  <span use:icon={"sparkles"}></span>
                  {I18n.format(t.makeForNoCard, { count: count.no_card })}
                </button>
              {:else}
                <p class="decks-nb-meta decks-nb-cov-all">
                  {t.allIdeasCovered}
                </p>
              {/if}
            </section>

            {#if weak.length > 0}
              <h3 class="decks-nb-section-title decks-nb-cov-section">
                {t.weakTitle} · <span class="decks-nb-count">{weak.length}</span>
              </h3>
              <div class="decks-nb-group">
                {#each weak as row (row.id)}{@render weakRow(row)}{/each}
              </div>
            {/if}

            {#if groups.length > 0}
              <h3 class="decks-nb-section-title decks-nb-cov-section">
                {groupsTitle}
              </h3>
              <div class="decks-nb-group">
                {#each groups as x (x.id)}
                  <button
                    class="decks-nb-cov-chapter"
                    type="button"
                    onclick={() => openGroup(x)}
                  >
                    <span class="decks-nb-cov-chapter-line">
                      <span
                        class="decks-nb-cov-chapter-name"
                        dir="auto"
                        use:titleText={{ text: groupName(x), render: renderTitle }}
                      ></span>
                      <span class="decks-nb-cov-fraction"
                        >{x.count.covered}/{x.count.total}</span
                      >
                      <span
                        class="decks-nb-cov-chevron"
                        use:icon={"chevron-right"}
                      ></span>
                    </span>
                    <span class="decks-nb-bar" aria-hidden="true"
                      ><span style:width={percent(x.count.covered, x.count.total)}
                      ></span></span
                    >
                    <span class="decks-nb-meta">{groupCaption(x)}</span>
                  </button>
                {/each}
              </div>
            {/if}

            {#if showGrid}
              <div
                class="decks-nb-cov-grid"
                role="img"
                aria-label={span(pages[0] ?? 1, pages[pages.length - 1] ?? 1)}
              >
                {#each pages as page (page)}
                  <span
                    class="decks-nb-cov-cell decks-nb-cov-{pageConceptTone(
                      cov.extracted.has(page),
                      ideasPerPage[page] ?? 0,
                      byPage[page] ?? 0
                    )}"
                    title={I18n.format(c.unitCell, {
                      unit: where(page),
                      concepts: ideasPerPage[page] ?? 0,
                      cards: byPage[page] ?? 0,
                    })}
                  ></span>
                {/each}
              </div>
              <div class="decks-nb-cov-legend">
                <span
                  ><i class="decks-nb-cov-cell decks-nb-cov-strong"
                  ></i>{c.legendStrong}</span
                >
                <span
                  ><i class="decks-nb-cov-cell decks-nb-cov-thin"
                  ></i>{c.legendThin}</span
                >
                <span
                  ><i class="decks-nb-cov-cell decks-nb-cov-uncovered"
                  ></i>{c.legendUncovered}</span
                >
                <span
                  ><i class="decks-nb-cov-cell decks-nb-cov-empty"
                  ></i>{c.legendEmpty}</span
                >
              </div>
            {/if}
          {/if}

          {#if rows.length > 0 || cov.extracted.size > 0}
            <div class="decks-nb-cov-foot">
              <span class="decks-nb-meta">
                {#if isPdf}
                  {unread === 0
                    ? I18n.format(t.readAllPages, { total: scope.length })
                    : I18n.format(t.readPages, {
                        done: read,
                        total: scope.length,
                      })}
                {:else}
                  {unread === 0
                    ? I18n.format(t.readAllSections, { total: scope.length })
                    : I18n.format(t.readSections, {
                        done: read,
                        total: scope.length,
                      })}
                {/if}
              </span>
              <span class="decks-nb-cov-foot-acts">
                {#if rows.length > 0}
                  <button
                    class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                    type="button"
                    aria-pressed={showGrid}
                    onclick={() => (showGrid = !showGrid)}>{t.showPages}</button
                  >
                {/if}
                {#if !cov.progress}
                  <button
                    class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                    type="button"
                    disabled={cov.busy}
                    onclick={() => void nb.extract(source, c.failed)}
                  >
                    {unread > 0
                      ? I18n.format(c.continueReading, { count: unread })
                      : t.readAgain}
                  </button>
                {/if}
              </span>
            </div>
          {/if}
          {#if cov.error}<p class="decks-nb-cov-error">{cov.error}</p>{/if}
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .decks-nb-cov-inner {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .decks-nb-cov-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-cov-title {
    margin: 4px 0 0;
    font-size: var(--font-ui-large);
    font-weight: 700;
    line-height: 1.3;
    text-wrap: balance;
  }

  .decks-nb-cov-sub {
    margin: 0;
  }

  .decks-nb-cov-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .decks-nb-cov-progress-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .decks-nb-cov-start {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .decks-nb-cov-start p {
    margin: 0;
  }

  .decks-nb-cov-summary {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-card-bg);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-cov-big {
    margin: 0;
    font-size: var(--font-ui-large);
    font-weight: 700;
    line-height: 1.25;
    text-wrap: balance;
  }

  .decks-nb-cov-meter {
    height: 10px;
    border-radius: 999px;
    background: var(--background-modifier-hover);
    display: flex;
    gap: 2px;
    overflow: hidden;
  }

  .decks-nb-cov-meter-covered {
    background: var(--interactive-accent);
  }

  .decks-nb-cov-meter-weak {
    background: repeating-linear-gradient(
      135deg,
      var(--interactive-accent) 0 3px,
      var(--background-modifier-hover) 3px 6px
    );
  }

  .decks-nb-cov-levels {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: var(--font-ui-small);
  }

  .decks-nb-cov-levels > span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .decks-nb-cov-levels :global(svg) {
    color: var(--text-muted);
  }

  .decks-nb-cov-summary .decks-nb-cov-go {
    min-height: 40px;
    margin-top: 2px;
    font-weight: 600;
  }

  .decks-nb-cov-all {
    margin: 0;
  }

  .decks-nb-cov-section {
    margin-top: 6px;
  }

  .decks-nb-cov-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px 10px 14px;
    min-height: 48px;
  }

  .decks-nb-cov-row-slim {
    min-height: 42px;
    padding-block: 8px;
  }

  .decks-nb-cov-pick {
    width: 100%;
    height: auto;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
    text-align: start;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-cov-pick:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-cov-box {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 6px;
    border: 1.5px solid var(--text-faint);
    color: var(--text-on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .decks-nb-cov-box-on {
    border: 0;
    background: var(--interactive-accent);
  }

  .decks-nb-cov-box :global(svg) {
    width: 14px;
    height: 14px;
    stroke-width: 3;
  }

  .decks-nb-cov-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-cov-term {
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .decks-nb-cov-grow {
    flex: 1;
    min-width: 0;
    font-weight: 400;
  }

  .decks-nb-cov-ok {
    flex: none;
    color: var(--text-muted);
  }

  /* The row buttons reset their border, so the group's hairline is drawn here. */
  .decks-nb-cov-pick + .decks-nb-cov-pick,
  .decks-nb-cov-chapter + .decks-nb-cov-chapter {
    border-top: 1px solid var(--background-modifier-border);
  }
  .decks-nb-cov-chapter {
    width: 100%;
    height: auto;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 12px 14px;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
    text-align: start;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-cov-chapter:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-cov-chapter-line {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .decks-nb-cov-chevron {
    color: var(--text-muted);
  }

  .decks-nb-cov-chapter-name {
    flex: 1;
    min-width: 0;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-cov-fraction {
    font-family: var(--font-monospace);
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-nb-cov-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }

  .decks-nb-cov-cell {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
    flex: none;
  }

  .decks-nb-cov-strong {
    background: var(--interactive-accent);
  }

  .decks-nb-cov-thin {
    background: color-mix(in srgb, var(--interactive-accent) 45%, transparent);
  }

  .decks-nb-cov-uncovered {
    background: rgba(var(--callout-warning), 0.55);
  }

  .decks-nb-cov-empty {
    background: var(--background-modifier-border);
  }

  .decks-nb-cov-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-nb-cov-legend span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .decks-nb-cov-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 0 2px;
  }

  .decks-nb-cov-foot-acts {
    display: flex;
    gap: 4px;
  }

  .decks-nb-cov-error {
    margin: 0;
    font-size: var(--font-ui-small);
    color: var(--text-error);
  }
</style>
