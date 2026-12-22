<script lang="ts">
  import {
    I18n,
    formatPageList,
    ideaCredits,
    sourceTitle,
    topicCredits,
    type AiNotebookAmount,
  } from "@decks/core";
  import EstimateBox from "./EstimateBox.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { flashcardsShort, type ShortRun } from "./short";
  import { icon } from "./ui";
  import type { StudioForm } from "./StudioPanel.svelte";

  interface Props {
    nb: NotebookController;
    form: StudioForm;
    /** Drawn in the Studio column rather than as a sheet over the notebook. */
    panel?: boolean;
    onClose: () => void;
    onCoverage: () => void;
    onShort: (run: ShortRun) => void;
  }

  const {
    nb,
    form,
    panel = false,
    onClose,
    onCoverage,
    onShort,
  }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;

  // --- Flashcards ---
  let amount = $state<AiNotebookAmount>("standard");
  let chosen = $state<Set<string>>(new Set());
  let focus = $state("");
  const topicOnly = $derived(nb.sources.length === 0);

  const title = $derived(
    form === "flashcards" ? t.flashcardsTitle : t.fillGapsTitle
  );
  const lead = $derived(
    form === "fill_gaps"
      ? t.fillGapsLead
      : topicOnly
        ? t.topicLead
        : t.flashcardsLead
  );

  $effect.pre(() => {
    if (chosen.size === 0 && nb.studioTicked.length > 0)
      chosen = new Set(nb.studioTicked.map((s) => s.key));
  });

  function toggleSource(key: string): void {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    chosen = next;
  }

  const estimates = $derived(nb.credits?.estimates ?? null);
  const chosenSources = $derived(nb.studioSources.filter((s) => chosen.has(s.key)));
  const cardsNeed = $derived.by(() => {
    if (!estimates) return null;
    return topicOnly
      ? topicCredits(estimates, amount)
      : nb.flashcardCredits(chosenSources, amount);
  });
  const toRead = $derived(
    topicOnly ? 0 : (nb.readingFor(chosenSources)?.toRead ?? 0)
  );

  // A source ticked only here has not been measured yet.
  $effect(() => {
    if (!estimates) return;
    for (const source of chosenSources)
      if (!nb.readingFor([source])) void nb.measure(source);
  });

  /** Shows what is missing instead of starting a run the balance does not cover. */
  function blocked(need: number | null, title: string): boolean {
    if (need === null || !nb.credits?.short(need)) return false;
    onClose();
    onShort({ need, title });
    return true;
  }

  function short(text: string): string {
    return text.length > 40 ? `${text.slice(0, 39)}…` : text;
  }

  function makeFlashcards(): void {
    const brief = focus.trim();
    if (topicOnly) {
      if (!brief || blocked(cardsNeed, t.flashcardsTitle)) return;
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
    const sources = chosenSources;
    if (sources.length === 0) return;
    const missing = flashcardsShort(nb, sources, amount);
    if (missing) {
      onClose();
      onShort(missing);
      return;
    }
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

  // --- Fill gaps ---
  let gapsTab = $state<"ideas" | "pages">("ideas");
  const ideaRows = $derived(
    nb.studioTicked.flatMap((source) =>
      nb
        .conceptRows(source)
        .filter((r) => r.state === "no_card")
        .map((row) => ({ source, row, key: `${source.key}|${row.id}` }))
    )
  );
  const pageRows = $derived(
    nb.studioTicked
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

  const gapsNeed = $derived.by(() => {
    if (!estimates) return null;
    if (gapsTab === "ideas") return ideaCredits(estimates, ideaCount);
    let total = 0;
    for (const { source, pages } of pageRows) {
      const need = pages.length > 0 ? nb.pagesCredits(source, pages.length) : 0;
      if (need === null) return null;
      total += need;
    }
    return total;
  });

  function makeGaps(): void {
    if (blocked(gapsNeed, t.fillGapsTitle)) return;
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

<svelte:window onkeydown={(e) => e.key === "Escape" && !panel && onClose()} />

{#snippet body()}
  {#if form === "flashcards"}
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
          {#each nb.studioSources as source (source.key)}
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
    {#if topicOnly || chosen.size > 0}
      <EstimateBox credits={nb.credits} need={cardsNeed} {toRead} />
    {/if}
  {:else}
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
        <div class="decks-nb-group decks-nb-list">
          {#each ideaRows as item (item.key)}
            <button
              class="decks-nb-listrow decks-nb-listpick"
              type="button"
              role="checkbox"
              aria-checked={ideasOn.has(item.key)}
              onclick={() => toggleIdea(item.key)}
            >
              <span
                class="decks-nb-listbox"
                class:decks-nb-listbox-on={ideasOn.has(item.key)}
                aria-hidden="true"
              >
                {#if ideasOn.has(item.key)}<span use:icon={"check"}></span>{/if}
              </span>
              <span class="decks-nb-listtext">
                <span class="decks-nb-listname" dir="auto"
                  >{item.row.term}</span
                >
                {#if item.source.kind !== "pdf"}
                  <span class="decks-nb-meta" dir="auto"
                    >{sourceTitle(item.source)}</span
                  >
                {/if}
              </span>
              {#if item.source.kind === "pdf"}
                <span class="decks-nb-meta decks-nb-listpage"
                  >{I18n.format(
                    I18n.t.modals.aiGenerator.reader.selectionPage,
                    { page: item.row.page }
                  )}</span
                >
              {/if}
            </button>
          {/each}
        </div>
      {/if}
      <p class="decks-nb-meta">{t.fillGapsHint}</p>
      {#if ideaCount > 0}
        <EstimateBox credits={nb.credits} need={gapsNeed} />
      {/if}
    {:else}
      <div class="decks-nb-group decks-nb-list">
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
      {#if pageCount > 0}
        <EstimateBox credits={nb.credits} need={gapsNeed} />
      {/if}
    {/if}
  {/if}
{/snippet}

{#snippet make()}
  {#if form === "flashcards"}
    <button
      class="decks-nb-btn decks-nb-btn-primary decks-nb-form-make"
      type="button"
      disabled={topicOnly ? !focus.trim() : chosen.size === 0}
      onclick={makeFlashcards}>{t.makeFlashcards}</button
    >
  {:else}
    {@const count = gapsTab === "ideas" ? ideaCount : pageCount}
    <button
      class="decks-nb-btn decks-nb-btn-primary decks-nb-form-make"
      type="button"
      disabled={count === 0}
      onclick={makeGaps}
      >{I18n.format(gapsTab === "ideas" ? t.makeForIdeas : t.makeForPages, {
        count,
      })}</button
    >
  {/if}
{/snippet}

{#if panel}
  <div class="decks-nb-docked">
    <div class="decks-nb-docked-scroll">
      <div class="decks-nb-form">
        <header class="decks-nb-form-head">
          <button
            class="decks-nb-round"
            type="button"
            aria-label={t.backToStudio}
            onclick={onClose}
            ><span class="decks-nb-flip" use:icon={"chevron-left"}></span></button
          >
          <span class="decks-nb-plate"
            ><span use:icon={form === "flashcards" ? "layers" : "lightbulb"}
            ></span></span
          >
          <div>
            <h2 class="decks-nb-sheet-title">{title}</h2>
            <p class="decks-nb-meta decks-nb-lead">{lead}</p>
          </div>
        </header>
        {@render body()}
      </div>
    </div>
    <footer class="decks-nb-dockbar">
      <button
        class="decks-nb-btn decks-nb-dock-side"
        type="button"
        onclick={onClose}>{t.cancel}</button
      >
      {@render make()}
    </footer>
  </div>
{:else}
  <div
    class="decks-nb-scrim"
    role="presentation"
    onclick={(e) => e.target === e.currentTarget && onClose()}
  >
    <div class="decks-nb-sheet" role="dialog" aria-modal="true">
      <div class="decks-nb-grab"></div>
      <div>
        <h3 class="decks-nb-sheet-title">{title}</h3>
        <p class="decks-nb-meta decks-nb-lead">{lead}</p>
      </div>
      {@render body()}
      {@render make()}
      <button class="decks-nb-btn" type="button" onclick={onClose}
        >{t.cancel}</button
      >
    </div>
  </div>
{/if}

<style>
  .decks-nb-lead {
    margin: 4px 0 0;
  }

  .decks-nb-optional {
    font-weight: 400;
  }

  .decks-nb-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .decks-nb-form-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .decks-nb-form-head .decks-nb-sheet-title {
    font-size: 16px;
  }

  .decks-nb-form-head .decks-nb-lead {
    margin-top: 1px;
  }

  .decks-nb-dockbar .decks-nb-form-make {
    flex: 1;
    min-width: 0;
    font-weight: 600;
  }

  /* Rows in one rounded group, as in Coverage; a box with a tick shows what is chosen. */
  .decks-nb-list {
    max-height: 40vh;
    overflow-y: auto;
  }

  .decks-nb-listrow {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 10px 12px 10px 14px;
    box-sizing: border-box;
    text-align: start;
  }

  .decks-nb-listpick {
    height: auto;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-listpick:hover {
    background: var(--background-modifier-hover);
  }

  .decks-nb-listbox {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 6px;
    border: 1.5px solid var(--text-faint);
    color: var(--text-on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
  }

  .decks-nb-listbox-on {
    border: 0;
    background: var(--interactive-accent);
  }

  .decks-nb-listbox :global(svg) {
    width: 14px;
    height: 14px;
    stroke-width: 3;
  }

  .decks-nb-listtext {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .decks-nb-listname {
    font-weight: 500;
  }

  .decks-nb-listpage {
    flex: none;
  }
</style>
