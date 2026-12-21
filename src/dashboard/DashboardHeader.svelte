<script lang="ts">
  import { I18n } from "@decks/core";
  import { setIcon } from "obsidian";
  import type { DashboardTab } from "./types";

  interface Props {
    onNavigate: (tab: DashboardTab) => void;
    onOpenFullWidth: () => void;
    onFilter: (text: string) => void;
    onRefresh: () => Promise<void>;
    onMenu: (event: MouseEvent) => void;
  }

  const { onNavigate, onOpenFullWidth, onFilter, onRefresh, onMenu }: Props = $props();

  const t = I18n.t;
  let current = $state<DashboardTab | null>("decks");
  let inSidebar = $state(false);
  let filter = $state("");
  let syncing = $state(false);
  let refreshing = $state(false);

  const tabs = $derived<{ tab: DashboardTab; label: string }[]>([
    { tab: "decks", label: t.views.decks },
    { tab: "statistics", label: t.statistics.title },
    { tab: "cards", label: t.dashboard.navCards },
    { tab: "ai", label: t.dashboard.navAi },
    { tab: "directory", label: t.dashboard.navLibrary },
  ]);

  /** The tab the route belongs to; null for screens no tab opens. */
  export function setTab(tab: DashboardTab | null): void {
    current = tab;
  }

  export function setPlacement(sidebar: boolean): void {
    inSidebar = sidebar;
  }

  /** A sync running in the background spins the refresh button. */
  export function setSyncing(busy: boolean): void {
    syncing = busy;
  }

  function setFilter(text: string): void {
    filter = text;
    onFilter(text);
  }

  function onFilterKey(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !filter) return;
    event.preventDefault();
    setFilter("");
  }

  function icon(el: HTMLElement, name: string): void {
    setIcon(el, name);
  }

  async function refresh(): Promise<void> {
    refreshing = true;
    try {
      await onRefresh();
    } finally {
      refreshing = false;
    }
  }
</script>

<div class="decks-dash-header" class:decks-dash-header-sidebar={inSidebar}>
  {#if inSidebar}
    <button type="button" class="decks-dash-fullwidth" onclick={onOpenFullWidth}>
      {t.dashboard.openFullWidth}
    </button>
  {:else}
    <span class="decks-dash-logo" aria-hidden="true" use:icon={"brain"}></span>
    <nav class="decks-dash-nav" aria-label={t.views.decks}>
      {#each tabs as item (item.tab)}
        <button
          type="button"
          class="decks-dash-nav-item"
          class:decks-dash-nav-active={current === item.tab}
          aria-current={current === item.tab ? "page" : undefined}
          onclick={() => onNavigate(item.tab)}
        >
          {item.label}
        </button>
      {/each}
    </nav>
  {/if}
  {#if current === "decks"}
    <div class="decks-dash-tools">
      <label class="decks-dash-filter">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
        <input
          type="text"
          class="decks-dash-filter-input"
          placeholder={t.deckList.filterPlaceholder}
          aria-label={t.deckList.filterPlaceholder}
          value={filter}
          oninput={(event) => setFilter(event.currentTarget.value)}
          onkeydown={onFilterKey}
        />
        {#if filter}
          <button type="button" class="clickable-icon decks-dash-filter-clear" aria-label={t.deckList.clearFilter} onclick={() => setFilter("")}>
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
          </button>
        {/if}
      </label>
      <button
        type="button"
        class="clickable-icon decks-dash-tool"
        class:decks-dash-spinning={syncing || refreshing}
        disabled={refreshing}
        aria-label={t.deckList.refresh}
        title={syncing ? t.deckList.syncing : t.deckList.refresh}
        onclick={() => void refresh()}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 4v6h-6"></path><path d="M1 20v-6h6"></path><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
      </button>
      <button
        type="button"
        class="clickable-icon decks-dash-tool"
        aria-label={t.deckList.moreActions}
        title={t.deckList.moreActions}
        onclick={(event) => onMenu(event)}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle></svg>
      </button>
    </div>
  {/if}
</div>
