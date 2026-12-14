<script lang="ts">
  import { I18n } from "@decks/core";

  /** Leaves a full-height study screen for the Decks list. */
  interface Props {
    onclick: () => void;
  }

  const { onclick }: Props = $props();
</script>

<button
  type="button"
  class="clickable-icon decks-study-back"
  aria-label={I18n.t.dashboard.back}
  title={I18n.t.dashboard.back}
  {onclick}
>
  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>
</button>

<style>
  .decks-study-back {
    flex: none;
    margin-inline-start: -6px;
    padding: var(--size-2-2);
  }
</style>
