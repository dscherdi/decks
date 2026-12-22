<script lang="ts">
  import { I18n } from "@decks/core";
  import { creditNumber, type ProCredits } from "./credits.svelte";

  interface Props {
    credits: ProCredits | undefined;
  }

  const { credits }: Props = $props();
  const t = I18n.t.credits;
</script>

{#if credits?.offerPacks}
  <section class="decks-credits-offer" aria-label={t.lowTitle}>
    <div class="decks-credits-offer-title">{t.lowTitle}</div>
    <p class="decks-nb-meta decks-credits-offer-body">
      {I18n.format(t.lowBody, { count: creditNumber(credits.balance) })}
    </p>
    <div class="decks-credits-offer-actions">
      <button class="decks-nb-btn" type="button" onclick={() => credits.buy()}
        >{t.seePacks}</button
      >
      <button
        class="decks-nb-btn decks-nb-btn-text"
        type="button"
        onclick={() => credits.dismissOffer()}>{t.notNow}</button
      >
    </div>
  </section>
{/if}

<style>
  .decks-credits-offer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
    padding: 14px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-card-bg);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-credits-offer-title {
    font-weight: 600;
  }

  .decks-credits-offer-body {
    margin: 0;
  }

  .decks-credits-offer-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-top: 4px;
  }
</style>
