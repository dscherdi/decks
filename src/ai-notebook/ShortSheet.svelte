<script lang="ts">
  import { I18n } from "@decks/core";
  import { creditNumber, type ProCredits } from "./credits.svelte";
  import type { ShortRun } from "./short";
  import { icon } from "./ui";

  interface Props {
    credits: ProCredits;
    run: ShortRun;
    onChoosePages?: () => void;
    onClose: () => void;
  }

  const { credits, run, onChoosePages, onClose }: Props = $props();
  const t = I18n.t.credits;
  const have = $derived(credits.balance);
  const pages = $derived(run.pages ?? 0);

  function buy(): void {
    onClose();
    credits.buy();
  }

  function choosePages(): void {
    // The caller's run is gone once this closes.
    onChoosePages?.();
    onClose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onClose()} />

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div
    class="decks-nb-sheet"
    role="dialog"
    aria-modal="true"
    aria-label={run.title}
  >
    <div class="decks-nb-grab"></div>
    <div class="decks-credits-head">
      <span class="decks-nb-plate"
        ><span use:icon={run.icon ?? "layers"}></span></span
      >
      <div>
        <h3 class="decks-nb-sheet-title" dir="auto">{run.title}</h3>
        {#if run.sub}<div class="decks-nb-meta" dir="auto">{run.sub}</div>{/if}
      </div>
    </div>
    <div class="decks-credits-short">
      <div class="decks-credits-short-need">
        {I18n.format(t.needs, {
          need: creditNumber(run.need),
          have: creditNumber(have),
        })}
      </div>
      <div class="decks-credits-bar" aria-hidden="true">
        <span style:width="{Math.min(100, (have / run.need) * 100)}%"></span>
      </div>
      <div class="decks-nb-meta">
        {pages > 0 && onChoosePages
          ? I18n.format(t.fewerPages, {
              have: creditNumber(have),
              pages: creditNumber(pages),
            })
          : t.buyFirst}
      </div>
    </div>
    <button class="decks-nb-btn decks-nb-btn-primary" type="button" onclick={buy}
      >{t.buy}<span use:icon={"arrow-up-right"}></span></button
    >
    {#if onChoosePages}
      <button class="decks-nb-btn" type="button" onclick={choosePages}
        >{t.choosePages}</button
      >
    {/if}
    <button
      class="decks-nb-btn decks-credits-plain"
      type="button"
      onclick={onClose}>{I18n.t.modals.confirm.cancel}</button
    >
  </div>
</div>

<style>
  .decks-credits-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .decks-credits-short {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: var(--decks-nb-radius);
    background: var(--background-secondary);
  }

  .decks-credits-short-need {
    font-weight: 600;
  }

  .decks-credits-bar {
    height: 8px;
    border-radius: 999px;
    background: var(--background-modifier-border);
    overflow: hidden;
  }

  .decks-credits-bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--interactive-accent);
  }

  .decks-nb-sheet .decks-credits-plain {
    background: transparent;
  }
</style>
