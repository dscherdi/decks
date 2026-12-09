<script lang="ts">
  import type { StatisticsSelection } from "@decks/core";
  import { hasDecks } from "./load";
  import { onMount, onDestroy } from "svelte";
  import {
    Chart,
    CategoryScale,
    LinearScale,
    BarElement,
    BarController,
    Title,
    Tooltip,
    Legend,
    type TooltipItem,
  } from "chart.js";
  import { StatisticsService } from "@decks/core";
  import { Logger } from "@/utils/logging";
  import { I18n } from "@decks/core";
  import {
    BAR_DATASET_DEFAULTS,
    getCategoryXAxis,
    getLinearYAxis,
    getNativeTooltip,
    getObsidianColor,
    PALETTE,
  } from "./chartTheme";

  const t = I18n.t;

  // Register Chart.js components
  Chart.register(
    CategoryScale,
    LinearScale,
    BarElement,
    BarController,
    Title,
    Tooltip,
    Legend
  );

  export let selection: StatisticsSelection = [];
  export let statisticsService: StatisticsService;
  export let logger: Logger;

  export const showPercentiles = "50"; // "50", "95", "all"

  let canvas: HTMLCanvasElement;
  let chart: Chart | null = null;
  let intervalData: Map<string, number> | null = null;

  onMount(async () => {
    createChart();
    if (hasDecks(selection)) {
      await loadData();
      updateChart();
    }
  });

  onDestroy(() => {
    if (chart) {
      chart.destroy();
    }
  });

  async function loadData() {
    try {
      intervalData = await statisticsService.getIntervalDistribution(selection);
      logger.debug("[ReviewIntervalsChart] Loaded interval data:", intervalData.size);
    } catch (error) {
      logger.error("[ReviewIntervalsChart] Error loading interval data:", error);
      intervalData = new Map();
    }
  }

  function processChartData() {
    if (!intervalData || intervalData.size === 0) {
      const mutedColor = getObsidianColor("--text-muted");
      return {
        labels: [t.statistics.noData],
        datasets: [
          {
            label: t.statistics.cardPlural,
            data: [0],
            backgroundColor: mutedColor,
            borderColor: mutedColor,
            borderWidth: 1,
          },
        ],
      };
    }

    const id = intervalData;
    // Define bucket ranges to match database aggregation
    const bucketRanges = [
      "1d",
      "2-3d",
      "4-7d",
      "1-2w",
      "2-3w",
      "1-2m",
      "2-4m",
      "4-6m",
      "6m-1y",
      "1y+",
    ];

    // Filter out empty buckets and get data
    const labels: string[] = [];
    const data: number[] = [];

    bucketRanges.forEach((label) => {
      const count = id.get(label) || 0;
      if (count > 0) {
        labels.push(label);
        data.push(count);
      }
    });

    const blue = getObsidianColor(PALETTE.blue);
    return {
      labels,
      datasets: [
        {
          ...BAR_DATASET_DEFAULTS,
          label: t.statistics.numberOfCards,
          data,
          backgroundColor: blue,
          borderColor: blue,
          borderWidth: 1,
        },
      ],
    };
  }

  function createChart() {
    if (!canvas) return;

    const data = processChartData();

    chart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: data.labels,
        datasets: data.datasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ...getCategoryXAxis(),
            title: {
              display: true,
              text: t.statistics.intervalRange,
            },
          },
          y: {
            ...getLinearYAxis(),
            title: {
              display: true,
              text: t.statistics.numberOfCards,
            },
          },
        },
        plugins: {
          title: {
            display: true,
            text: t.statistics.reviewIntervalDistribution,
          },
          legend: {
            display: true,
            position: "top",
          },
          tooltip: {
            ...getNativeTooltip(),
            callbacks: {
              label: function (context: TooltipItem<"bar">) {
                const value = context.parsed.y;
                const dataset = context.dataset;
                const total = (dataset.data as number[]).reduce(
                  (sum: number, val: number) => sum + val,
                  0
                );
                const percentage =
                  total > 0 ? (((value ?? 0) / total) * 100).toFixed(1) : "0";
                return I18n.format(t.statistics.cardCountsTooltip, {
                  label: dataset.label ?? "",
                  count: value ?? 0,
                  percent: percentage,
                });
              },
            },
          },
        },
      },
    });
  }

  function updateChart() {
    if (!chart) return;

    const data = processChartData();
    chart.data.labels = data.labels;
    chart.data.datasets = data.datasets;
    chart.update();
  }
</script>

<h3>{t.statistics.reviewIntervalsTitle}</h3>
<p class="decks-chart-subtitle">
  {#if !hasDecks(selection)}
    <span class="decks-loading-indicator">{t.statistics.selectDeckIntervals}</span>
  {:else}
    <span class="decks-chart-description">
      {t.statistics.reviewIntervalsSubtitle}
    </span>
  {/if}
</p>
<div class="decks-review-intervals-chart">
  <canvas bind:this={canvas} height="300"></canvas>
</div>

<style>
  .decks-review-intervals-chart {
    width: 100%;
    height: 300px;
    margin: 1rem 0;
  }

  .decks-review-intervals-chart canvas {
    max-width: 100%;
    max-height: 300px;
  }

  .decks-chart-subtitle {
    margin: 0 0 1rem 0;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.5;
  }

  .decks-loading-indicator {
    color: var(--text-muted);
    font-style: italic;
  }
</style>
