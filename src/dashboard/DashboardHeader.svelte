<script lang="ts">
  import { I18n } from "@decks/core";
  import { setIcon } from "obsidian";
  import type { DashboardTab } from "./types";

  interface Props {
    onNavigate: (tab: DashboardTab) => void;
    onOpenFullWidth: () => void;
    onFilter: (text: string) => void;
    /** The Cards tab's search. */
    onSearchCards: (text: string) => void;
    onRefresh: () => Promise<void>;
    onMenu: (event: MouseEvent) => void;
  }

  const { onNavigate, onOpenFullWidth, onFilter, onSearchCards, onRefresh, onMenu }: Props = $props();

  const t = I18n.t;
  let current = $state<DashboardTab | null>("decks");
  let inSidebar = $state(false);
  let filter = $state("");
  let cardSearch = $state("");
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

  /** The card browser opens afresh, with nothing searched. */
  export function clearCardSearch(): void {
    cardSearch = "";
  }

  function setCardSearch(text: string): void {
    cardSearch = text;
    onSearchCards(text);
  }

  function onFilterKey(event: KeyboardEvent, text: string, set: (text: string) => void): void {
    if (event.key !== "Escape" || !text) return;
    event.preventDefault();
    set("");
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

{#snippet search(placeholder: string, clearLabel: string, text: string, set: (text: string) => void)}
  <label class="decks-dash-filter">
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
    <input
      type="text"
      class="decks-dash-filter-input"
      placeholder={placeholder}
      aria-label={placeholder}
      value={text}
      oninput={(event) => set(event.currentTarget.value)}
      onkeydown={(event) => onFilterKey(event, text, set)}
    />
    {#if text}
      <button type="button" class="clickable-icon decks-dash-filter-clear" aria-label={clearLabel} onclick={() => set("")}>
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
      </button>
    {/if}
  </label>
{/snippet}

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
  {#if current === "cards"}
    <div class="decks-dash-tools">{@render search(t.cardBrowser.search, t.manager.clearSearch, cardSearch, setCardSearch)}</div>
  {/if}
  {#if current === "decks"}
    <div class="decks-dash-tools">
      {@render search(t.deckList.filterPlaceholder, t.deckList.clearFilter, filter, setFilter)}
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
