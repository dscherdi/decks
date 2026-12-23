<script lang="ts">
  import { goalRoad, I18n, roadParts, roadView, type GoalPlan } from "@decks/core";

  /** The way to a goal's date: what a study day takes along it. */
  interface Props {
    plan: GoalPlan;
    today: string;
    /** Names the colours, where nothing above the chart does. */
    legend?: boolean;
  }

  const { plan, today, legend = false }: Props = $props();

  const HEIGHT = 62;
  /** Room over the highest bar for its number. */
  const NUMBER_ROOM = 20;
  const MANY_BARS = 20;
  const WIDE_BARS = 12;

  const g = I18n.t.goals;
  const road = $derived(goalRoad(plan, today));
  const view = $derived(road ? roadView(road, plan, today, I18n.t, I18n.code) : null);
  const count = $derived(road?.bars.length ?? 0);
  let pointed = $state<number | null>(null);
  const detail = $derived(pointed === null ? null : (view?.bars[pointed] ?? null));
</script>

{#if road && view}
  <div class="decks-goal-road">
    <div class="decks-goal-road-head">
      <span>{view.title}</span>
      {#if detail}
        <span class="decks-goal-road-when">{detail.when}: <strong>{detail.load}</strong></span>
      {:else}
        <span>{g.minutesADay}</span>
      {/if}
    </div>
    <div role="img" aria-label={view.label}>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="decks-goal-road-bars"
        class:decks-goal-road-many={count > MANY_BARS}
        class:decks-goal-road-limited={view.limit !== null}
        style:--decks-road-height={`${HEIGHT + (view.limit === null ? NUMBER_ROOM : 0)}px`}
        onpointerleave={() => (pointed = null)}
      >
        {#each road.bars as bar, i (bar.from)}
          {@const ends = i === 0 || i === count - 1}
          <span
            class="decks-goal-road-slot"
            class:decks-goal-road-now={i === 0 || i === pointed}
            class:decks-goal-road-end={i === count - 1 && i !== pointed}
            onpointerenter={() => (pointed = i)}
            onpointerdown={() => (pointed = i)}
          >
            <span class="decks-goal-road-bar">
              {#if (ends || i === pointed) && bar.minutes > 0}<span class="decks-goal-road-value"><span>{view.bars[i].minutes}</span></span>{/if}
              {#each roadParts(bar, road.top, HEIGHT) as part (part.kind)}
                <i class={`decks-goal-part-${part.kind}`} style:--decks-part={`${part.height}px`}></i>
              {/each}
            </span>
          </span>
        {/each}
        {#if view.limit !== null && road.limit !== null}
          <span
            class="decks-goal-road-limit"
            style:--decks-limit={`${(road.limit / road.top) * HEIGHT}px`}
            style:--decks-slot={`${100 / count}%`}><span>{view.limit}</span></span
          >
        {/if}
      </div>
      <div class="decks-goal-road-axis">
        {#each view.marks as mark (mark.kind)}
          <i class={`decks-goal-dot decks-goal-mark-${mark.kind}`} style:--decks-at={`${mark.at * 100}%`}></i>
        {/each}
      </div>
      <div class="decks-goal-road-days">
        <strong class="decks-goal-road-first" style:--decks-slot={count <= WIDE_BARS ? `${Math.max(100 / count, 9)}%` : "auto"}>{g.now}</strong>
        {#each view.months as month (month.at)}
          <span class="decks-goal-road-month" style:--decks-at={`${month.at * 100}%`}>{month.name}</span>
        {/each}
        <strong class="decks-goal-road-last">{view.end}</strong>
      </div>
    </div>
    {#if legend || view.marks.length > 0 || detail}
      <div class="decks-goal-road-foot">
        {#if legend}
          <span class="decks-goal-key">
            {#each view.bars[0].parts as part (part.kind)}
              <span><i class={`decks-goal-part-${part.kind}`}></i>{part.name}</span>
            {/each}
          </span>
        {/if}
        {#each view.marks as mark (mark.kind)}
          <span class="decks-goal-mark"><i class={`decks-goal-dot decks-goal-mark-${mark.kind}`}></i><span>{mark.text}</span><strong>{mark.date}</strong></span>
        {/each}
        {#if detail && road.bars[pointed ?? 0].minutes > 0}
          <div class="decks-goal-road-detail" role="tooltip">
            {#each detail.parts as part (part.kind)}
              <span class="decks-goal-mark"><i class={`decks-goal-part-${part.kind}`}></i><span>{part.name}</span><strong>{part.minutes}</strong></span>
            {/each}
            {#if road.unit !== "day"}<span class="decks-goal-small">{detail.longest}</span>{/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}
