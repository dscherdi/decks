<script lang="ts">
  import { I18n } from "@decks/core";
  import type { NextNumbers } from "./types";

  interface Props {
    onStart: () => void;
  }

  const { onStart }: Props = $props();

  const t = I18n.t;
  const d = t.dashboard;

  let numbers = $state.raw<NextNumbers | null>(null);

  export function setNumbers(next: NextNumbers | null): void {
    numbers = next;
  }

  const total = $derived(numbers ? numbers.due + numbers.fresh : 0);
  const peak = $derived(Math.max(1, ...(numbers?.week ?? [])));
  const headline = $derived(
    total === 0 ? d.nothing : numbers?.minutes === 1 ? d.minute : I18n.format(d.minutes, { minutes: numbers?.minutes ?? 0 })
  );
</script>

{#if numbers}
  <section class="decks-dash-next" aria-label={d.overline}>
    <div class="decks-dash-next-text">
      <span class="decks-dash-overline">{d.overline}</span>
      <strong class="decks-dash-next-headline">{headline}</strong>
      {#if total > 0}
        <span class="decks-dash-next-counts">
          <span class="decks-dash-due">{numbers.due} {d.due}</span>
          ·
          <span class="decks-dash-new">{numbers.fresh} {d.new}</span>
          {I18n.format(numbers.decks === 1 ? d.acrossDeck : d.acrossDecks, { count: numbers.decks })}
        </span>
      {/if}
    </div>
    <div class="decks-dash-week" aria-hidden="true">
      {#each numbers.week as count, day (day)}
        <span
          class="decks-dash-bar"
          class:decks-dash-bar-today={day === 0}
          class:decks-dash-bar-empty={count === 0}
          style:--decks-bar={Math.max(0.08, count / peak)}
        ></span>
      {/each}
    </div>
    <button type="button" class="mod-cta decks-dash-start" disabled={total === 0} onclick={onStart}>{d.start}</button>
  </section>
{/if}
