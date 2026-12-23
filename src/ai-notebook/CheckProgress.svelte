<script lang="ts">
  import type { Snippet } from "svelte";
  import { I18n } from "@decks/core";
  import { icon } from "./ui";

  /** How far a set's new cards are through the check, under what is being written. */

  interface Props {
    done: number;
    total: number;
    questions: boolean;
    /** The writing line, while cards are still being written. */
    writing?: Snippet;
  }

  const { done, total, questions, writing }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook.check;
  const label = $derived(I18n.format(questions ? t.checkingQuestions : t.checkingCards, { done, total }));
  const share = $derived(total > 0 ? Math.round((done / total) * 100) : 0);
</script>

<div class="decks-nb-progress">
  {#if writing}
    {@render writing()}
  {:else}
    <div class="decks-nb-progress-line decks-nb-progress-written">
      <span class="decks-nb-progress-mark" aria-hidden="true"><span use:icon={"check"}></span></span>
      <span>{I18n.format(questions ? t.writtenQuestions : t.writtenCards, { count: total })}</span>
    </div>
  {/if}
  <div class="decks-nb-progress-line" role="status">
    <span class="decks-nb-progress-mark" aria-hidden="true"><span class="decks-nb-progress-dot"></span></span>
    <span>{label}</span>
  </div>
  <div class="decks-nb-progress-bar" role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={share}>
    <div class="decks-nb-progress-fill" style:--decks-bar={share / 100}></div>
  </div>
</div>

<style>
  .decks-nb-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 16px 14px;
    border-radius: var(--decks-nb-radius);
    background: var(--background-secondary);
    box-shadow: inset 0 0 0 1px var(--background-modifier-border);
  }

  .decks-nb-progress-line {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }

  .decks-nb-progress-written {
    color: var(--text-muted);
  }

  .decks-nb-progress-mark {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    color: var(--text-accent);
  }

  .decks-nb-progress-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--interactive-accent);
    animation: decks-nb-progress-pulse 1.2s ease-in-out infinite;
  }

  .decks-nb-progress-bar {
    height: 4px;
    margin-top: 2px;
    border-radius: 999px;
    background: var(--background-modifier-border);
    overflow: hidden;
  }

  .decks-nb-progress-fill {
    width: calc(var(--decks-bar) * 100%);
    height: 100%;
    border-radius: 999px;
    background: var(--interactive-accent);
    transition: width 0.3s ease;
  }

  @keyframes decks-nb-progress-pulse {
    50% {
      opacity: 0.35;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .decks-nb-progress-dot {
      animation: none;
    }

    .decks-nb-progress-fill {
      transition: none;
    }
  }
</style>
