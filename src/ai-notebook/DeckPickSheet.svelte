<script lang="ts">
  import {
    I18n,
    findScope,
    scopeDisplayName,
    scopePickerGroups,
    type ScopeGroup,
    type ScopeNode,
    type ScopeRow,
  } from "@decks/core";
  import { Platform } from "obsidian";
  import { onMount } from "svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  /** Picks a deck, folder, tag or custom deck as a source, one level of the deck tree at a time or by name. */
  interface Props {
    nb: NotebookController;
    onBack: () => void;
    onClose: () => void;
  }

  const { nb, onBack, onClose }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  const s = I18n.t.statistics.screen;

  let tree = $state.raw<ScopeNode | null>(null);
  let path = $state<string[]>([]);
  let query = $state("");
  let busy = $state(false);
  let list = $state<HTMLElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);

  onMount(() => {
    if (!Platform.isMobile) search?.focus();
    nb.svc
      .scopeTree({ counts: true })
      .then((read) => (tree = read))
      .catch((error) => console.warn("Decks: could not read the decks", error));
  });

  const have = $derived(new Set(nb.sources.map((x) => x.key)));
  const searching = $derived(query.trim() !== "");
  const level = $derived(
    tree && path.length > 0 ? findScope(tree, path[path.length - 1]) : null
  );
  const groups = $derived(
    tree
      ? scopePickerGroups(tree, { path, query, recent: nb.svc.recentScopes(), parts: true })
      : []
  );
  const title = $derived(level && !searching ? scopeDisplayName(level) : t.addDeck);

  function iconOf(node: ScopeNode): string {
    if (node.scope === "section:tags" || node.kind === "tag") return "tag";
    if (node.scope === "section:directory" || node.kind === "package") return "library";
    if (node.scope === "section:custom" || node.kind === "custom") return "list-filter";
    return node.kind === "deck" || node.kind === "all" ? "layers" : "folder";
  }

  function nameOf(row: ScopeRow): string {
    if (row.label === "everything")
      return I18n.format(s.scopeEverything, { name: scopeDisplayName(row.node) });
    return row.label === "full" ? scopeDisplayName(row.node) : row.node.name;
  }

  function subOf(row: ScopeRow): string {
    const { node } = row;
    const custom = node.scope === "section:custom";
    const single = node.kind === "deck" || node.kind === "custom";
    const decks = custom ? node.children.length : node.deckIds.length;
    return [
      row.location,
      single ? "" : I18n.format(s.scopeDecks, { count: decks }),
      custom ? "" : I18n.format(s.scopeCards, { count: node.cards }),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function heading(group: ScopeGroup): string {
    if (group.key === "matches")
      return group.rows.length > 0
        ? I18n.format(s.scopeMatches, { count: group.rows.length })
        : s.scopeNoMatches;
    return group.key === "recent" ? s.scopeRecent : "";
  }

  function back(): void {
    if (searching) query = "";
    else if (path.length > 0) path = path.slice(0, -1);
    else onBack();
  }

  async function choose(row: ScopeRow): Promise<void> {
    if (row.opens) {
      path = [...path, row.node.scope];
      list?.scrollTo({ top: 0 });
      return;
    }
    busy = true;
    nb.svc.rememberScope(row.node.scope);
    await nb.addDeck(row.node.scope).catch(console.error);
    onClose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && back()} />

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div class="decks-nb-sheet decks-nb-pick" role="dialog" aria-modal="true" aria-label={t.addDeck}>
    <div class="decks-nb-grab"></div>
    <div class="decks-nb-pick-head">
      <button class="decks-nb-round" type="button" aria-label={s.scopeBack} onclick={back}>
        <span class="decks-nb-flip" use:icon={"chevron-left"}></span>
      </button>
      <h3 class="decks-nb-sheet-title decks-nb-pick-title" dir="auto">{title}</h3>
    </div>
    <input
      class="decks-nb-field"
      type="search"
      bind:this={search}
      bind:value={query}
      placeholder={s.scopeSearch}
      aria-label={s.scopeSearch}
    />
    <div class="decks-nb-pick-list" bind:this={list}>
      {#each groups as group (group.key)}
        {@const head = heading(group)}
        <div class="decks-nb-pick-group">
          {#if head}<div class="decks-nb-ov decks-nb-pick-ov">{head}</div>{/if}
          {#each group.rows as row (row.key)}
            {@const added = !row.opens && have.has(row.node.scope)}
            <button
              class="decks-nb-pick-row"
              type="button"
              disabled={busy || added}
              onclick={() => void choose(row)}
            >
              <span class="decks-nb-plate"><span use:icon={iconOf(row.node)}></span></span>
              <span class="decks-nb-pick-text">
                <span class="decks-nb-pick-name"><bdi>{nameOf(row)}</bdi></span>
                <span class="decks-nb-meta decks-nb-pick-sub"><bdi>{subOf(row)}</bdi></span>
              </span>
              {#if row.opens}
                <span class="decks-nb-flip" use:icon={"chevron-right"}></span>
              {:else if added}
                <span use:icon={"check"}></span>
              {/if}
            </button>
          {/each}
        </div>
      {/each}
    </div>
    <p class="decks-nb-meta decks-nb-pick-note">{t.addDeckNote}</p>
  </div>
</div>

<style>
  .decks-nb-pick {
    height: min(80vh, 600px);
    overflow: hidden;
  }

  .decks-nb-pick-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .decks-nb-pick-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-pick .decks-nb-field {
    flex: none;
  }

  .decks-nb-pick-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .decks-nb-pick-group + .decks-nb-pick-group {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--background-modifier-border);
  }

  .decks-nb-pick-ov {
    padding: 4px 6px;
  }

  .decks-nb-pick-row {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    height: auto;
    padding: 6px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-pick-row:hover:not(:disabled) {
    background: var(--background-modifier-hover);
  }

  .decks-nb-pick-row:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .decks-nb-pick-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .decks-nb-pick-name {
    font-weight: 600;
    font-size: var(--font-ui-small);
  }

  .decks-nb-pick-name,
  .decks-nb-pick-sub {
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-pick-note {
    flex: none;
    margin: 0;
  }
</style>
