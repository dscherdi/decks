<script lang="ts">
  import CreditCount from "./CreditCount.svelte";
  import type { ProCredits } from "./credits.svelte";

  interface Props {
    credits: ProCredits | undefined;
  }

  const { credits }: Props = $props();
</script>

{#if credits?.metered}
  <button
    class="decks-credits-pill"
    type="button"
    onclick={() => credits.showHistory()}
    ><CreditCount count={credits.balance} /></button
  >
{/if}

<style>
  .decks-credits-pill {
    flex: none;
    height: 34px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--background-modifier-hover);
    box-shadow: none;
    color: var(--text-normal);
    font-size: var(--font-ui-small);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }

  .decks-credits-pill:hover {
    background: var(--background-modifier-active-hover);
  }
</style>
