<script lang="ts">
  import { I18n, formatSegments } from "@decks/core";
  import { creditNumber } from "./credits.svelte";

  interface Props {
    count: number;
  }

  const { count }: Props = $props();
  const segments = $derived(
    formatSegments(I18n.t.credits.balance, { count: creditNumber(count) }, I18n.code)
  );
</script>

<!-- The spaces belong to the translation, so they are kept. -->
{#each segments as segment, i (i)}{#if segment.value}<span class="decks-credits-num">{segment.text}</span>{:else}<span class="decks-credits-word">{segment.text}</span>{/if}{/each}

<style>
  .decks-credits-word {
    white-space: pre-wrap;
  }
</style>
