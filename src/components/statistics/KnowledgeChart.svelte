<script lang="ts">
  import { HELD_LEVELS, I18n, type KnowledgePoint } from "@decks/core";

  /** Reviewed cards at each level over time, stacked from learning up to mastered. */
  interface Props {
    points: readonly KnowledgePoint[];
    label: string;
    formatDate: (date: Date) => string;
  }

  const { points, label, formatDate }: Props = $props();

  const WIDTH = 320;
  const HEIGHT = 120;

  /** A round step so two gridlines cover the tallest stack. */
  function niceStep(top: number): number {
    const rough = Math.max(1, top / 2);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
    return Math.max(1, Math.ceil(step));
  }

  const shown = $derived(points.length === 1 ? [points[0], points[0]] : points);
  const step = $derived(
    niceStep(Math.max(0, ...shown.map((p) => HELD_LEVELS.reduce((sum, l) => sum + p.levels[l], 0))))
  );
  const top = $derived(step * 2);

  const x = (i: number): number => (shown.length < 2 ? 0 : (i * WIDTH) / (shown.length - 1));
  const y = (value: number): number => HEIGHT - (value / top) * HEIGHT;

  /** One closed band per level, from the levels below it to itself. */
  const bands = $derived.by(() => {
    const below = shown.map(() => 0);
    return HELD_LEVELS.map((level) => {
      const lower = [...below];
      shown.forEach((p, i) => (below[i] += p.levels[level]));
      const upper = [...below];
      const edge = upper.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
      const floor = lower.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).reverse();
      return { level, d: `M${edge.join(" L")} L${floor.join(" L")} Z` };
    });
  });

  const axis = $derived(
    points.length === 0
      ? []
      : [points[0], points[Math.floor((points.length - 1) / 2)], points[points.length - 1]].map((p) =>
          formatDate(new Date(p.at))
        )
  );
</script>

<div class="decks-know">
  <div class="decks-know-plot">
    <svg viewBox="0 0 {WIDTH} {HEIGHT}" preserveAspectRatio="none" role="img" aria-label={label}>
      <line class="decks-know-grid" x1="0" x2={WIDTH} y1={y(step)} y2={y(step)} />
      <line class="decks-know-grid" x1="0" x2={WIDTH} y1={y(top)} y2={y(top)} />
      {#each bands as band (band.level)}
        <path class="decks-know-band decks-know-{band.level}" d={band.d} />
      {/each}
      <line class="decks-know-base" x1="0" x2={WIDTH} y1={HEIGHT} y2={HEIGHT} />
    </svg>
    <span class="decks-know-tick" style="--decks-tick: {1 - step / top}">{step.toLocaleString(I18n.code)}</span>
    <span class="decks-know-tick" style="--decks-tick: 0">{top.toLocaleString(I18n.code)}</span>
  </div>
  <div class="decks-know-axis" aria-hidden="true">
    {#each axis as text, i (i)}<span>{text}</span>{/each}
  </div>
</div>

<style>
  /* Time runs left to right in every language, as the plot's axis does. */
  .decks-know {
    direction: ltr;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .decks-know-plot {
    position: relative;
    height: 150px;
    padding-top: 10px;
  }

  .decks-know-plot svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .decks-know-grid,
  .decks-know-base {
    stroke: var(--background-modifier-border);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .decks-know-band {
    stroke: var(--background-primary);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .decks-know-learning {
    fill: var(--decks-level-learning);
  }

  .decks-know-young {
    fill: var(--decks-level-young);
  }

  .decks-know-mature {
    fill: var(--decks-level-mature);
  }

  .decks-know-strong {
    fill: var(--decks-level-strong);
  }

  .decks-know-mastered {
    fill: var(--decks-level-mastered);
  }

  /* Gridline values sit on their lines at the right, where the stack is newest. */
  .decks-know-tick {
    position: absolute;
    right: 0;
    top: calc(10px + (100% - 10px) * var(--decks-tick));
    transform: translateY(-100%);
    padding: 0 2px 1px;
    font-size: var(--font-ui-smaller);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    background: color-mix(in srgb, var(--background-primary) 80%, transparent);
  }

  .decks-know-axis {
    display: flex;
    justify-content: space-between;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }
</style>
