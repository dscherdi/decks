<script lang="ts">
  import { I18n, type GoalEntry } from "@decks/core";
  import { setIcon } from "obsidian";
  import Goals from "./Goals.svelte";
  import type { GoalActions, NextNumbers } from "./types";

  interface Props {
    onStart: () => void;
    /** Opens this session's own options. */
    onOptions: () => void;
    goals: GoalActions;
  }

  const { onStart, onOptions, goals: goalActions }: Props = $props();

  const t = I18n.t;
  const d = t.dashboard;

  let numbers = $state.raw<NextNumbers | null>(null);

  export function setNumbers(next: NextNumbers | null): void {
    numbers = next;
  }

  let goals = $state.raw<{ entries: readonly GoalEntry[]; today: string; canSet: boolean } | null>(null);

  export function setGoals(entries: readonly GoalEntry[], today: string, canSet: boolean): void {
    goals = { entries, today, canSet };
  }

  const total = $derived(numbers ? numbers.due + numbers.late + numbers.fresh : 0);
  const daysPeak = $derived(Math.max(1, ...(numbers?.week ?? [])));
  // A late bar far above the days is drawn cut, so the days stay readable.
  const lateCut = $derived(numbers !== null && numbers.week.some((count) => count > 0) && numbers.late > daysPeak * 2);
  const peak = $derived(lateCut ? daysPeak : Math.max(daysPeak, numbers?.late ?? 0));
  const headline = $derived(
    total === 0 ? d.nothing : numbers?.minutes === 1 ? d.minute : I18n.format(d.minutes, { minutes: numbers?.minutes ?? 0 })
  );

  function icon(el: HTMLElement, name: string): void {
    setIcon(el, name);
  }
</script>

{#if numbers}
  <section class="decks-dash-next" aria-label={d.overline}>
    <div class="decks-dash-next-text">
      <span class="decks-dash-overline">{d.overline}</span>
      <strong class="decks-dash-next-headline">{headline}</strong>
      {#if total > 0}
        <span class="decks-dash-next-counts">
          {#if numbers.late > 0}
            <span class="decks-dash-late"
              ><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg
              >{numbers.late} {d.late}</span
            >
            ·
          {/if}
          {#if numbers.late === 0 || numbers.due > 0}
            <span class="decks-dash-due">{numbers.due} {d.due}</span>
            ·
          {/if}
          <span class="decks-dash-new">{numbers.fresh} {d.new}</span>
          {I18n.format(numbers.decks === 1 ? d.acrossDeck : d.acrossDecks, { count: numbers.decks })}
        </span>
      {/if}
    </div>
    <div class="decks-dash-week" aria-hidden="true">
      {#if numbers.late > 0}
        <span
          class="decks-dash-bar decks-dash-bar-late"
          class:decks-dash-bar-cut={lateCut}
          style:--decks-bar={lateCut ? 1 : Math.max(0.08, numbers.late / peak)}
        ></span>
      {/if}
      {#each numbers.week as count, day (day)}
        <span
          class="decks-dash-bar"
          class:decks-dash-bar-today={day === 0}
          class:decks-dash-bar-empty={count === 0}
          style:--decks-bar={Math.max(0.08, count / peak)}
        ></span>
      {/each}
    </div>
    <div class="decks-dash-start-row">
      <button type="button" class="mod-cta decks-dash-start" disabled={total === 0} onclick={onStart}>{d.start}</button>
      <button
        type="button"
        class="decks-dash-options"
        disabled={total === 0}
        aria-label={t.sessionOptions.open}
        title={t.sessionOptions.open}
        onclick={onOptions}
        use:icon={"sliders-horizontal"}
      ></button>
    </div>
    {#if goals && (goals.entries.length > 0 || goals.canSet)}
      <Goals entries={goals.entries} today={goals.today} {...goalActions} />
    {/if}
  </section>
{/if}
