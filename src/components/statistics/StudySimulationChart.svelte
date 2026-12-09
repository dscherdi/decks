<script lang="ts">
  import type { StatisticsSelection } from "@decks/core";
  import { hasDecks } from "./load";
  import { onDestroy } from "svelte";
  import {
    Chart,
    CategoryScale,
    LinearScale,
    LineElement,
    LineController,
    PointElement,
    Filler,
    Tooltip,
    Legend,
    type ChartData,
  } from "chart.js";
  import { I18n, type StatisticsService, type StudySimulation, type StudySimulationDay } from "@decks/core";
  import type { Logger } from "@/utils/logging";
  import { fill } from "./format";
  import {
    LINE_DATASET_DEFAULTS,
    getCategoryXAxis,
    getLinearYAxis,
    getNativeTooltip,
    getObsidianColor,
    withAlpha,
    PALETTE,
  } from "./chartTheme";

  Chart.register(CategoryScale, LinearScale, LineElement, LineController, PointElement, Filler, Tooltip, Legend);

  interface Props {
    selection: StatisticsSelection;
    statisticsService: StatisticsService;
    logger: Logger;
  }

  const { selection, statisticsService, logger }: Props = $props();

  const t = I18n.t;
  const HORIZONS = [
    { days: 30, label: t.statistics.timeframe1Month },
    { days: 90, label: t.statistics.timeframe3Months },
    { days: 365, label: t.statistics.timeframe1Year },
  ];
  /** Days the load sentence averages over. */
  const LOAD_DAYS = 30;
  const dayMonth = new Intl.DateTimeFormat(I18n.code, { day: "numeric", month: "short" });
  const longDate = new Intl.DateTimeFormat(I18n.code, { day: "numeric", month: "long", year: "numeric" });

  type Metric = "reviews" | "remembered";

  let days = $state(90);
  let metric = $state<Metric>("reviews");
  let simulation = $state.raw<StudySimulation | null>(null);
  let loading = $state(false);
  let canvas = $state<HTMLCanvasElement>();
  let chart: Chart<"line"> | null = null;
  let request = 0;

  $effect(() => {
    const chosen = selection;
    const span = days;
    const mine = ++request;
    if (!hasDecks(chosen)) {
      simulation = null;
      loading = false;
      return;
    }
    loading = true;
    // Today and the span after it: the chart starts tomorrow, as the screen's top already covers today.
    statisticsService
      .simulateStudy(chosen, span + 1)
      .then(
        (result) => {
          if (mine === request) simulation = result;
        },
        (error: unknown) => {
          logger.error("[StudySimulationChart] Simulation failed:", error);
          if (mine === request) simulation = null;
        }
      )
      .finally(() => {
        if (mine === request) loading = false;
      });
  });

  const ahead = $derived(simulation?.days.slice(1) ?? []);

  const load = $derived.by(() => {
    const first = ahead.slice(0, LOAD_DAYS);
    if (first.length === 0 || !simulation) return null;
    const reviews = first.reduce((sum, day) => sum + day.reviews + day.repeats, 0) / first.length;
    const cards = first.reduce((sum, day) => sum + day.reviews + day.repeats + day.learned, 0) / first.length;
    const minutes = simulation.secondsPerReview === null ? null : Math.round((cards * simulation.secondsPerReview) / 60);
    return { reviews: Math.round(reviews), minutes };
  });

  const remembered = $derived.by(() => {
    const all = simulation?.days ?? [];
    if (all.length === 0) return null;
    const last = all[all.length - 1];
    return {
      now: Math.round(all[0].remembered),
      end: Math.round(last.remembered),
      date: longDate.format(new Date(`${last.date}T12:00:00`)),
    };
  });

  // A year is drawn by week, so a day's noise doesn't hide the trend.
  function points(all: readonly StudySimulationDay[]): { label: string; reviews: number; learned: number; remembered: number }[] {
    const size = all.length > 120 ? 7 : 1;
    const out = [];
    for (let i = 0; i < all.length; i += size) {
      const group = all.slice(i, i + size);
      const mean = (pick: (day: StudySimulationDay) => number) =>
        group.reduce((sum, day) => sum + pick(day), 0) / group.length;
      out.push({
        label: dayMonth.format(new Date(`${group[0].date}T12:00:00`)),
        reviews: Math.round(mean((day) => day.reviews + day.repeats)),
        learned: Math.round(mean((day) => day.learned)),
        remembered: Math.round(group[group.length - 1].remembered),
      });
    }
    return out;
  }

  function chartData(days: readonly StudySimulationDay[], shown: Metric): ChartData<"line"> {
    const rows = points(days);
    const labels = rows.map((row) => row.label);
    if (shown === "remembered") {
      return {
        labels,
        datasets: [
          {
            ...LINE_DATASET_DEFAULTS,
            label: t.statistics.simulationRememberedSeries,
            data: rows.map((row) => row.remembered),
            backgroundColor: withAlpha(PALETTE.purple, 0.2),
            borderColor: getObsidianColor(PALETTE.purple),
          },
        ],
      };
    }
    return {
      labels,
      datasets: [
        {
          ...LINE_DATASET_DEFAULTS,
          label: t.statistics.simulationReviewsSeries,
          data: rows.map((row) => row.reviews),
          backgroundColor: withAlpha(PALETTE.blue, 0.2),
          borderColor: getObsidianColor(PALETTE.blue),
        },
        {
          ...LINE_DATASET_DEFAULTS,
          fill: false,
          label: t.statistics.newCardsLabel,
          data: rows.map((row) => row.learned),
          borderColor: getObsidianColor(PALETTE.green),
        },
      ],
    };
  }

  $effect(() => {
    if (!canvas) return;
    const data = chartData(ahead, metric);
    if (chart) {
      chart.data = data;
      chart.update();
      return;
    }
    chart = new Chart<"line">(canvas, {
      type: "line",
      data,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: { x: getCategoryXAxis(), y: getLinearYAxis() },
        plugins: {
          legend: { display: true, position: "top" },
          tooltip: getNativeTooltip(),
        },
      },
    });
  });

  onDestroy(() => {
    chart?.destroy();
    chart = null;
  });
</script>

<div class="decks-simulation-chart">
  <h3>{t.statistics.simulationTitle}</h3>
  <p class="decks-chart-subtitle">
    {#if !hasDecks(selection)}
      <span class="decks-loading-indicator">{t.statistics.simulationSelectDeck}</span>
    {:else}
      {t.statistics.simulationSubtitle}
      {#if loading}
        <span class="decks-loading-indicator">{t.statistics.calculating}</span>
      {:else}
        {#if load}
          <strong
            >{load.minutes === null
              ? fill(t.statistics.simulationLoad, { reviews: load.reviews })
              : fill(t.statistics.simulationLoadTime, { reviews: load.reviews, minutes: load.minutes })}</strong
          >
        {/if}
        {#if remembered}
          {fill(t.statistics.simulationRemembered, remembered)}
        {/if}
      {/if}
    {/if}
  </p>
  {#if hasDecks(selection)}
    <div class="decks-chart-controls">
      <label>
        {t.statistics.timeframeLabel}
        <select bind:value={days}>
          {#each HORIZONS as horizon (horizon.days)}
            <option value={horizon.days}>{horizon.label}</option>
          {/each}
        </select>
      </label>
      <label>
        {t.statistics.simulationShowLabel}
        <select bind:value={metric}>
          <option value="reviews">{t.statistics.simulationReviewsSeries}</option>
          <option value="remembered">{t.statistics.simulationRememberedSeries}</option>
        </select>
      </label>
    </div>
  {/if}
  <div class="decks-simulation-canvas">
    <canvas bind:this={canvas}></canvas>
  </div>
</div>

<style>
  .decks-simulation-chart {
    margin: 1rem 0;
    padding: 1rem;
    background: var(--background-primary);
    border-radius: 8px;
  }

  .decks-simulation-canvas {
    position: relative;
    width: 100%;
    height: 300px;
  }

  .decks-chart-subtitle {
    margin: 0 0 1rem 0;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.5;
  }

  .decks-chart-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    margin-bottom: 0.5rem;
  }

  .decks-loading-indicator {
    color: var(--text-muted);
    font-style: italic;
  }
</style>
