<script lang="ts">
  import { I18n, masteryPercent, masteryShare, type DeckLevels } from "@decks/core";

  /** The deck's mastery score; each arc is one level's share of it, darker for stronger levels. */
  interface Props {
    levels: DeckLevels;
    size?: number;
  }

  const { levels, size = 28 }: Props = $props();

  const stroke = $derived(size >= 44 ? 5 : 3);
  const radius = $derived((size - stroke) / 2);
  const circumference = $derived(2 * Math.PI * radius);
  const percent = $derived(masteryPercent(levels));

  const arcs = $derived.by(() => {
    // Arcs too short to show past the gaps are left out.
    const parts = (["mastered", "strong", "mature", "young", "learning"] as const)
      .map((level) => ({ level, length: masteryShare(levels, level) * circumference }))
      .filter((part) => part.length >= 2);
    const gap = parts.length > 1 ? 1.5 : 0;
    let at = 0;
    return parts.map(({ level, length }) => {
      const arc = { level, dash: Math.max(0.5, length - gap), offset: -at };
      at += length;
      return arc;
    });
  });
</script>

<svg
  class="decks-mastery-ring"
  width={size}
  height={size}
  viewBox="0 0 {size} {size}"
  role="img"
  aria-label={I18n.format(I18n.t.dashboard.masteryPercent, { percent })}
>
  <circle class="decks-mastery-ring-track" cx={size / 2} cy={size / 2} r={radius} fill="none" stroke-width={stroke} />
  <g transform="rotate(-90 {size / 2} {size / 2})">
    {#each arcs as arc (arc.level)}
      <circle
        class="decks-mastery-ring-{arc.level}"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke-width={stroke}
        stroke-dasharray="{arc.dash} {circumference}"
        stroke-dashoffset={arc.offset}
      />
    {/each}
  </g>
  <text
    class="decks-mastery-ring-label"
    class:decks-mastery-ring-label-large={size >= 44}
    class:decks-mastery-ring-label-full={percent >= 100 && size < 32}
    x={size / 2}
    y={size / 2}
    text-anchor="middle"
    dominant-baseline="central">{percent}%</text
  >
</svg>

<style>
  .decks-mastery-ring {
    display: block;
    flex: none;
  }

  .decks-mastery-ring-track {
    stroke: var(--decks-level-new);
  }

  .decks-mastery-ring-learning {
    stroke: var(--decks-level-learning);
  }

  .decks-mastery-ring-young {
    stroke: var(--decks-level-young);
  }

  .decks-mastery-ring-mature {
    stroke: var(--decks-level-mature);
  }

  .decks-mastery-ring-strong {
    stroke: var(--decks-level-strong);
  }

  .decks-mastery-ring-mastered {
    stroke: var(--decks-level-mastered);
  }

  .decks-mastery-ring-label {
    font-family: var(--font-monospace);
    font-size: 9px;
    font-weight: var(--font-semibold);
    fill: var(--text-normal);
  }

  .decks-mastery-ring-label-large {
    font-size: 13px;
  }

  /* "100%" is wider than a small ring's inside at 9px. */
  .decks-mastery-ring-label-full {
    font-size: 7.5px;
  }
</style>
