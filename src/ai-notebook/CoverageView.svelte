<script lang="ts">
  import {
    I18n,
    cardsForConcepts,
    conceptsByPage,
    sourceTitle,
    type ConceptRow,
  } from "@decks/core";
  import AiCoveragePanel from "../components/AiCoveragePanel.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    onBack: () => void;
  }

  const { nb, onBack }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  const readable = $derived(nb.ticked.filter((s) => s.kind !== "photos"));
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
  const unread = $derived(scope.filter((p) => !cov?.extracted.has(p)).length);
  const byPage = $derived.by(() => {
    if (!source) return {};
    if (isPdf) return nb.cardsByPage(source);
    const out: Record<number, number> = {};
    for (const row of rows) out[row.page] = (out[row.page] ?? 0) + row.cards;
    return out;
  });

  let started = false;
  $effect(() => {
    if (started || !source || !cov || cov.busy || cov.extracted.size > 0)
      return;
    started = true;
    void nb.extract(source, g.coverage.failed);
  });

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
      .map((c) => c.flashcardId)
      .filter((id): id is string => !!id);
    return [...new Set(ids)];
  }
</script>

<div class="decks-nb-coverage">
  <button class="decks-nb-back" type="button" onclick={onBack}>
    <span use:icon={"chevron-left"}></span>
    {t.backToStudio}
  </button>
  <div class="decks-nb-set-title">
    {t.tileCoverage} · {I18n.format(t.coverageIdeas, { count: rows.length })}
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
          <span dir="auto">{sourceTitle(s)}</span>
        </button>
      {/each}
    </div>
  {/if}
  {#if source && cov}
    <AiCoveragePanel
      {rows}
      extracted={cov.extracted}
      sourcedPages={new Set(scope)}
      cardsByPage={byPage}
      conceptsPerPage={conceptsByPage(cov.concepts)}
      busy={cov.busy}
      error={cov.error}
      progress={cov.progress}
      {unread}
      onExtract={() => void nb.extract(source, g.coverage.failed)}
      onCancel={() => nb.stopExtraction(source)}
      onGenerate={makeFor}
      onRepair={nb.svc.repairCards
        ? (items) => nb.svc.repairCards?.(vaultIds(items, true), false)
        : undefined}
      onSplit={nb.svc.repairCards
        ? (items) => nb.svc.repairCards?.(vaultIds(items, false), true)
        : undefined}
    />
  {:else}
    <p class="decks-nb-meta">{t.noTicked}</p>
  {/if}
</div>

<style>
  .decks-nb-coverage {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .decks-nb-set-title {
    font-size: var(--font-ui-large);
    font-weight: 600;
  }
</style>
