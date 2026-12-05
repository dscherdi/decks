<script lang="ts" module>
  export type Tone = "due" | "new" | "danger" | "warning";
</script>

<script lang="ts">
  import { messagePieces, type MessageParams } from "./format";

  /** A translated sentence with its numbers in bold; `tones` colours some of them by placeholder name. */
  interface Props {
    template: string;
    params: MessageParams;
    tones?: Record<string, Tone | undefined>;
  }

  const { template, params, tones = {} }: Props = $props();

  const parts = $derived(messagePieces(template, params));
</script>

{#each parts as part, i (i)}{#if part.value}<strong
      class="decks-stats-num"
      class:decks-stats-num-due={part.name !== undefined && tones[part.name] === "due"}
      class:decks-stats-num-new={part.name !== undefined && tones[part.name] === "new"}
      class:decks-stats-num-danger={part.name !== undefined && tones[part.name] === "danger"}
      class:decks-stats-num-warning={part.name !== undefined && tones[part.name] === "warning"}
      >{part.text}</strong
    >{:else}{part.text}{/if}{/each}

<style>
  .decks-stats-num {
    font-weight: 600;
    color: var(--text-normal);
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-num-due {
    color: var(--decks-stats-due);
  }

  .decks-stats-num-new {
    color: var(--decks-stats-new);
  }

  .decks-stats-num-danger {
    color: var(--decks-stats-danger);
  }

  .decks-stats-num-warning {
    color: var(--decks-stats-warning);
  }
</style>
