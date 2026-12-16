<script lang="ts">
  import { I18n, toLocalDateString } from "@decks/core";
  import { fill } from "./format";
  import { noonOf } from "./period";

  /** One calendar year of reviews as twelve month blocks, with buttons to the years before and after. */
  interface Props {
    /** Review counts keyed by study day `YYYY-MM-DD`, covering at least the given year. */
    getYearCounts: (year: number) => Promise<Map<string, number>>;
    /** The first year with reviews; the year buttons stop there. */
    firstYear: number;
    /** Changing it reads the counts again. */
    token?: unknown;
    /** The current study day; counts are keyed by study day. */
    today?: string;
  }

  const { getYearCounts, firstYear, token, today = toLocalDateString(new Date()) }: Props = $props();

  const t = I18n.t;
  const s = t.statistics.screen;
  const thisYear = new Date().getFullYear();

  type Cell = { date: string; count: number } | null;

  let year = $state(thisYear);
  let counts = $state.raw<Map<string, number>>(new Map());
  let loaded = $state(false);
  let request = 0;

  const earliest = $derived(Math.min(firstYear, thisYear));

  $effect(() => {
    void token;
    void load(Math.max(year, earliest));
  });

  async function load(wanted: number): Promise<void> {
    const mine = ++request;
    try {
      const next = await getYearCounts(wanted);
      if (mine === request) counts = next;
    } catch {
      if (mine === request) counts = new Map();
    } finally {
      if (mine === request) loaded = true;
    }
  }

  const pad = (n: number): string => String(n).padStart(2, "0");
  const dayLabel = new Intl.DateTimeFormat(I18n.code, { day: "numeric", month: "short", year: "numeric" });

  /** Each month's days in weeks from Monday, blanks before the first and after the last. */
  const months = $derived.by(() => {
    const label = new Intl.DateTimeFormat(I18n.code, { month: "short" });
    return Array.from({ length: 12 }, (_, month) => {
      const first = new Date(year, month, 1, 12);
      const length = new Date(year, month + 1, 0, 12).getDate();
      const cells: Cell[] = Array.from({ length: (first.getDay() + 6) % 7 }, () => null);
      for (let day = 1; day <= length; day++) {
        const date = `${year}-${pad(month + 1)}-${pad(day)}`;
        cells.push({ date, count: counts.get(date) ?? 0 });
      }
      while (cells.length % 7) cells.push(null);
      return { key: month, name: label.format(first), cells };
    });
  });

  const days = $derived(months.flatMap((m) => m.cells).filter((c): c is NonNullable<Cell> => c !== null));
  const max = $derived(days.reduce((m, c) => Math.max(m, c.count), 0));
  const total = $derived(days.reduce((n, c) => n + c.count, 0));
  const studied = $derived(days.filter((c) => c.count > 0).length);

  function intensity(count: number): number {
    if (count === 0 || max === 0) return 0;
    return Math.min(Math.ceil((count / max) * 4), 4);
  }
</script>

<section class="decks-heatmap" aria-label={t.statistics.reviewActivityHeading}>
  <div class="decks-heatmap-head">
    <button
      class="decks-heatmap-step"
      type="button"
      aria-label={s.previousYear}
      disabled={year <= earliest}
      onclick={() => (year -= 1)}
    >
      <svg class="decks-heatmap-back" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6" /></svg>
    </button>
    <strong class="decks-heatmap-year" aria-live="polite">{year}</strong>
    <button
      class="decks-heatmap-step"
      type="button"
      aria-label={s.nextYear}
      disabled={year >= thisYear}
      onclick={() => (year += 1)}
    >
      <svg class="decks-heatmap-forward" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg>
    </button>
    {#if loaded}
      <span class="decks-heatmap-total">
        {fill(s.reviewCount, { count: total })} · {fill(s.daysValue, { count: studied })}
      </span>
    {/if}
  </div>

  <div class="decks-heatmap-months">
    {#each months as month (month.key)}
      <div class="decks-heatmap-month">
        <span class="decks-heatmap-name">{month.name}</span>
        <div class="decks-heatmap-days">
          {#each month.cells as cell, i (i)}
            {#if cell}
              <span
                class="decks-heatmap-cell decks-heat-{intensity(cell.count)}"
                class:decks-heatmap-cell-today={cell.date === today}
                class:decks-heatmap-cell-ahead={cell.date > today}
                title={fill(t.statistics.reviewsOnDate, { count: cell.count, date: dayLabel.format(noonOf(cell.date)) })}
              ></span>
            {:else}
              <span class="decks-heatmap-blank"></span>
            {/if}
          {/each}
        </div>
      </div>
    {/each}
  </div>

  <div class="decks-heatmap-legend">
    <span>{t.statistics.legendLess}</span>
    <span class="decks-heatmap-cell decks-heat-0"></span>
    <span class="decks-heatmap-cell decks-heat-1"></span>
    <span class="decks-heatmap-cell decks-heat-2"></span>
    <span class="decks-heatmap-cell decks-heat-3"></span>
    <span class="decks-heatmap-cell decks-heat-4"></span>
    <span>{t.statistics.legendMore}</span>
  </div>
</section>

<style>
  .decks-heatmap {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    container-type: inline-size;
  }

  .decks-heatmap-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  button.decks-heatmap-step {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
  }

  button.decks-heatmap-step:disabled {
    opacity: 0.4;
    cursor: default;
  }

  /* Chevrons point to the reading start and end, so they turn in right-to-left languages. */
  .decks-heatmap-back:dir(rtl),
  .decks-heatmap-forward:dir(rtl) {
    transform: scaleX(-1);
  }

  .decks-heatmap-year {
    min-width: 48px;
    text-align: center;
    font-size: var(--font-ui-medium);
    font-variant-numeric: tabular-nums;
  }

  .decks-heatmap-total {
    margin-inline-start: auto;
    font-size: var(--font-ui-smaller);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    text-align: end;
  }

  /* Four months a row where the card is narrow, six where it is wide enough. */
  .decks-heatmap-months {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px 10px;
  }

  @container (min-width: 540px) {
    .decks-heatmap-months {
      grid-template-columns: repeat(6, minmax(0, 1fr));
      column-gap: 18px;
    }
  }

  .decks-heatmap-month {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .decks-heatmap-name {
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    color: var(--text-muted);
  }

  .decks-heatmap-days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
  }

  .decks-heatmap-cell,
  .decks-heatmap-blank {
    display: block;
    aspect-ratio: 1;
    border-radius: 2px;
  }

  .decks-heatmap-cell {
    background: var(--background-modifier-border);
  }

  /* Days still to come keep their place, so the year shows its whole shape. */
  .decks-heatmap-cell-ahead {
    box-sizing: border-box;
    background: none;
    border: 1px dashed var(--background-modifier-border);
  }

  .decks-heatmap-cell-today {
    outline: 1.5px solid var(--text-normal);
    outline-offset: 0;
  }

  .decks-heat-1 {
    background: color-mix(in srgb, var(--color-green) 30%, var(--background-modifier-border));
  }

  .decks-heat-2 {
    background: color-mix(in srgb, var(--color-green) 55%, var(--background-modifier-border));
  }

  .decks-heat-3 {
    background: color-mix(in srgb, var(--color-green) 78%, var(--background-modifier-border));
  }

  .decks-heat-4 {
    background: var(--color-green);
  }

  .decks-heatmap-legend {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-heatmap-legend .decks-heatmap-cell {
    width: 10px;
    height: 10px;
  }
</style>
