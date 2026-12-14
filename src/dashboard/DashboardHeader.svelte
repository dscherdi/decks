<script lang="ts">
  import { I18n } from "@decks/core";
  import type { DashboardTab } from "./types";

  interface Props {
    onNavigate: (tab: DashboardTab) => void;
    onBack: () => void;
    onOpenFullWidth: () => void;
  }

  const { onNavigate, onBack, onOpenFullWidth }: Props = $props();

  const t = I18n.t;
  let current = $state<DashboardTab | null>("decks");
  let inSidebar = $state(false);
  let aiEnabled = $state(false);

  const tabs = $derived<{ tab: DashboardTab; label: string }[]>([
    { tab: "decks", label: t.views.decks },
    { tab: "statistics", label: t.statistics.title },
    { tab: "cards", label: t.dashboard.navCards },
    ...(aiEnabled ? [{ tab: "ai" as const, label: t.dashboard.navAi }] : []),
  ]);

  export function setAiEnabled(enabled: boolean): void {
    aiEnabled = enabled;
  }

  /** The tab the route belongs to; null for screens no tab opens. */
  export function setTab(tab: DashboardTab | null): void {
    current = tab;
  }

  export function setPlacement(sidebar: boolean): void {
    inSidebar = sidebar;
  }
</script>

<div class="decks-dash-header" class:decks-dash-header-sidebar={inSidebar}>
  {#if inSidebar}
    <button type="button" class="decks-dash-fullwidth" onclick={onOpenFullWidth}>
      {t.dashboard.openFullWidth}
    </button>
  {:else}
    {#if current !== "decks"}
      <button type="button" class="clickable-icon decks-dash-back" aria-label={t.dashboard.back} title={t.dashboard.back} onclick={onBack}>
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>
      </button>
    {/if}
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
</div>
