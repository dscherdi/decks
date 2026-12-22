<script lang="ts">
  import { I18n } from "@decks/core";
  import { creditNumber, type ProCredits } from "./credits.svelte";

  interface Props {
    credits: ProCredits | undefined;
    /** Credits the run usually takes; null while that is being worked out. */
    need: number | null;
    /** Pages that are transcribed first. */
    toRead?: number;
  }

  const { credits, need, toRead = 0 }: Props = $props();
  const t = I18n.t.credits;
</script>

{#if credits?.metered}
  <div class="decks-credits-estimate" role="status">
    <div class="decks-credits-estimate-text">
      <div class="decks-credits-estimate-need">
        {need === null ? "…" : I18n.format(t.about, { count: creditNumber(need) })}
      </div>
      {#if toRead > 0}<div class="decks-nb-meta">
          {I18n.format(t.readingPages, { count: toRead })}
        </div>{/if}
    </div>
    <div class="decks-nb-meta decks-credits-estimate-have">
      {t.youHave}
      <span class="decks-credits-num">{creditNumber(credits.balance)}</span>
    </div>
  </div>
{/if}

<style>
  .decks-credits-estimate {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--background-secondary);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-credits-estimate-text {
    flex: 1;
    min-width: 0;
  }

  .decks-credits-estimate-need {
    font-weight: 600;
  }

  .decks-credits-estimate-have {
    flex: none;
    text-align: end;
  }

  .decks-credits-estimate-have .decks-credits-num {
    color: var(--text-normal);
  }
</style>
