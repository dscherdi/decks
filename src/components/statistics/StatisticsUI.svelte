<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import {
    ALL_SCOPE,
    HELD_LEVELS,
    I18n,
    MATURITY_LEVELS,
    PREDICTION_CHECK_MIN_REVIEWS,
    StatisticsService,
    predictionFallsShort,
    stripAnchorTokens,
    stripInlineMarkdown,
    toLocalDateString,
    type FilterDefinition,
    type FilterRule,
    type HeldLevel,
    type KnowledgePoint,
    type MaturityLevel,
    type RecallToday,
    type StatisticsSelection,
    deckNamesOf,
    findScope,
    isCustomSelection,
    rememberScope,
  } from "@decks/core";
  import DocInfoButton from "../DocInfoButton.svelte";
  import ScopePicker from "./ScopePicker.svelte";
  import KnowledgeChart from "./KnowledgeChart.svelte";
  import YearHeatmap from "./YearHeatmap.svelte";
  import Sentence from "./Sentence.svelte";
  import CardDifficultyChart from "./CardDifficultyChart.svelte";
  import ReviewIntervalsChart from "./ReviewIntervalsChart.svelte";
  import CardsAddedChart from "./CardsAddedChart.svelte";
  import StudySimulationChart from "./StudySimulationChart.svelte";
  import { initChartTheme } from "./chartTheme";
  import {
    AHEAD_DAYS,
    LEECH_RULES,
    forecastByDay,
    levelRules,
    readStatistics,
    scopeRules,
    studyDayKeys,
    type RatingsByDate,
    type StatisticsRead,
  } from "./load";
  import { addDays, daysIn, daysOf, groupingOf, noonOf, streaksOf, type DaySpan, type Timeframe } from "./period";
  import { fill } from "./format";
  import type { IDatabaseService } from "../../database/DatabaseFactory";
  import type { DecksSettings } from "../../settings";
  import type { Logger } from "@/utils/logging";

  interface Props {
    statisticsService: StatisticsService;
    db: IDatabaseService;
    settings: DecksSettings;
    logger: Logger;
    deckFilter?: string;
    /** Latest picks first; the picker lists them on its first level. */
    recentScopes?: string[];
    onRememberScopes?: (recent: string[]) => void;
    /** Routes Escape to the scope picker while it is open; returns the release. */
    holdEscape?: (onEscape: () => void) => () => void;
    onClose?: () => void;
    onOpenCards?: (filter: FilterDefinition) => void;
    onPickDates: (initial: DaySpan, pick: (span: DaySpan) => void) => void;
  }

  const {
    statisticsService,
    db,
    settings,
    logger,
    deckFilter = "",
    recentScopes = [],
    onRememberScopes,
    holdEscape,
    onClose,
    onOpenCards,
    onPickDates,
  }: Props = $props();

  const t = I18n.t;
  const s = t.statistics.screen;
  const locale = I18n.code;

  type Counts = { again: number; hard: number; good: number; easy: number };
  type Bucket = { key: string; label: string; counts: Counts; total: number };
  type ForecastWindow = 7 | 30 | 90;
  type LoadColumn = { key: string; label: string; title: string; due: number; fresh: number };

  const TIMEFRAMES: { value: Timeframe; label: string }[] = [
    { value: "week", label: t.statistics.rangeWeek },
    { value: "30days", label: s.range30Days },
    { value: "3months", label: s.range3Months },
    { value: "12months", label: s.range12Months },
    { value: "all", label: t.statistics.rangeAll },
  ];
  const FORECAST_WINDOWS: ForecastWindow[] = [7, 30, 90];
  /** Below this width the statistics read as sentences that open their charts. */
  const WIDE_FROM = 720;

  let scope = $state(untrack(() => (deckFilter !== "" ? deckFilter : ALL_SCOPE)));
  let recent = $state(untrack(() => [...recentScopes]));
  let timeframe = $state<Timeframe>("3months");
  let picked = $state<DaySpan | null>(null);
  let forecastWindow = $state<ForecastWindow>(7);
  let read = $state.raw<StatisticsRead | null>(null);
  let recall = $state.raw<RecallToday | null>(null);
  let recallToken = 0;
  /** The scope the shown numbers were read for. */
  let loadedScope = "all";
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  let opened = $state<string | null>(null);
  let width = $state(0);

  const wide = $derived(width >= WIDE_FROM);
  let loadToken = 0;

  $effect(() => {
    const nextScope = scope;
    const nextTimeframe = timeframe;
    const nextPicked = picked;
    void load(nextScope, nextTimeframe, nextPicked);
  });

  async function load(scopeValue: string, tf: Timeframe, chosen: DaySpan | null): Promise<void> {
    const token = ++loadToken;
    loading = true;
    loadError = null;
    try {
      const next = await readStatistics(statisticsService, db, settings, scopeValue, tf, chosen, () => token !== loadToken);
      if (!next || token !== loadToken) return;
      // A deck, folder or tag that no longer exists falls back to every deck.
      if (findScope(next.tree, scopeValue) === null) {
        scope = ALL_SCOPE;
        return;
      }
      if (scopeValue !== loadedScope) recall = null;
      read = next;
      loadedScope = scopeValue;
      more = null;
      if (opened === "more") void loadMore();
      void loadRecall(next.selection);
    } catch (error) {
      if (token !== loadToken) return;
      logger.error("[StatisticsUI] Error loading statistics:", error);
      loadError = error instanceof Error ? error.message : String(error);
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  function retry(): void {
    void load(scope, timeframe, picked);
  }

  /** Read after the screen: a deck on FSRS-7 replays every card's history first. */
  async function loadRecall(selection: StatisticsSelection): Promise<void> {
    const token = ++recallToken;
    try {
      const next = await statisticsService.getRecallToday(selection);
      if (token === recallToken) recall = next;
    } catch (error) {
      logger.error("[StatisticsUI] Error loading recall today:", error);
    }
  }

  function pickTimeframe(value: Timeframe): void {
    timeframe = value;
    picked = null;
  }

  function openDates(): void {
    if (!read) return;
    onPickDates(picked ?? read.span, (span) => {
      picked = span;
      timeframe = "dates";
    });
  }

  // The card browser filters by deck; it cannot show a custom deck's cards alone.
  const canOpenCards = $derived(!!onOpenCards && !!read && !isCustomSelection(read.selection));

  function openCards(rules: FilterRule[]): void {
    onOpenCards?.({ version: 1, logic: "AND", rules: [...scopeRules(loadedScope, read?.deckIds ?? []), ...rules] });
  }

  function pickScope(value: string): void {
    const next = rememberScope(recent, value);
    scope = value;
    recent = next;
    onRememberScopes?.(next);
  }

  /** A year's review counts: the load's own where they reach back to its first day, else read from that 1 January. */
  async function yearCounts(year: number): Promise<Map<string, number>> {
    const shown = read;
    if (!shown) return new Map();
    const start = `${year}-01-01`;
    if (start >= shown.countsFrom) return shown.screen.activity;
    // A day more than the calendar count, so the window starts before the year's first midnight.
    const days = daysIn({ from: start, to: toLocalDateString(new Date()) }) + 1;
    return statisticsService.getReviewCountsByDate(days, shown.selection);
  }

  function toggle(key: string): void {
    opened = opened === key ? null : key;
    if (opened === "more" && !more) void loadMore();
  }

  const foldable = (key: string): boolean => !wide || key === "more";
  const shows = (key: string): boolean => (foldable(key) ? opened === key : true);

  // ── Formatting ──────────────────────────────────────────────────────────

  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const dayMonthYear = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  const numericDay = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" });
  const monthName = new Intl.DateTimeFormat(locale, { month: "short" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });

  const share = (part: number, total: number): number => (total > 0 ? (part / total) * 100 : 0);
  const formatCount = (value: number): string => value.toLocaleString(locale);
  const formatPercent = (value: number): string => `${Math.round(value)}%`;

  function formatTime(seconds: number): string {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
  }

  function formatPace(seconds: number): string {
    if (!seconds) return "—";
    return seconds < 1 ? "<1s" : `${seconds.toFixed(1)}s`;
  }

  function formatChange(value: number): string {
    if (value > 0) return `+${formatCount(value)}`;
    if (value < 0) return `−${formatCount(-value)}`;
    return "±0";
  }

  const formatDays = (value: number): string => fill(s.daysValue, { count: value });

  const statistics = $derived(read?.screen.overall ?? null);
  const span = $derived(read?.span ?? null);

  const periodLine = $derived.by(() => {
    if (!span) return "";
    const from = noonOf(span.from);
    const to = noonOf(span.to);
    return fill(s.periodLine, {
      from: from.getFullYear() === to.getFullYear() ? dayMonth.format(from) : dayMonthYear.format(from),
      to: dayMonthYear.format(to),
      days: daysIn(span),
    });
  });

  // ── Today ───────────────────────────────────────────────────────────────

  const pace = $derived(statistics?.averagePace ?? 0);
  const today = $derived(read?.today ?? { due: 0, fresh: 0 });
  const todayCards = $derived(today.due + today.fresh);
  const todayMinutes = $derived(Math.max(1, Math.round((todayCards * (pace || 6)) / 60)));

  // ── Knowledge ───────────────────────────────────────────────────────────

  const LEVEL_LABELS: Record<MaturityLevel, string> = {
    new: t.statistics.cardCountsNew,
    learning: t.statistics.cardCountsLearning,
    young: t.statistics.cardCountsYoung,
    mature: t.statistics.cardCountsMature,
    strong: s.levelStrong,
    mastered: s.levelMastered,
  };
  const LEVEL_HINTS: Record<MaturityLevel, string> = {
    new: s.levelHintNew,
    learning: s.levelHintLearning,
    young: s.levelHintYoung,
    mature: s.levelHintMature,
    strong: s.levelHintStrong,
    mastered: s.levelHintMastered,
  };

  const held = (point: KnowledgePoint | undefined): number =>
    point ? point.levels.young + point.levels.mature + point.levels.strong + point.levels.mastered : 0;
  const knowledge = $derived(read?.knowledge ?? []);
  const knowledgeStart = $derived(knowledge[0]);
  const knowledgeEnd = $derived(knowledge[knowledge.length - 1]);
  const heldNow = $derived(held(knowledgeEnd));
  const heldChange = $derived(heldNow - held(knowledgeStart));
  const knowledgeRows = $derived(
    [...HELD_LEVELS].reverse().map((level: HeldLevel) => ({
      level,
      count: knowledgeEnd?.levels[level] ?? 0,
      change: (knowledgeEnd?.levels[level] ?? 0) - (knowledgeStart?.levels[level] ?? 0),
    }))
  );

  // ── Retention ───────────────────────────────────────────────────────────

  const summary = $derived(read?.summary ?? null);
  const target = $derived(summary?.target ?? null);
  const retentionRows = $derived(
    summary
      ? [
          { key: "young", label: s.retentionYoung, rate: summary.retention.young },
          { key: "mature", label: s.retentionMature, rate: summary.retention.mature },
          { key: "all", label: s.retentionAll, rate: summary.retention.all },
        ]
      : []
  );
  const retained = $derived(summary && summary.retention.all.total > 0 ? summary.retention.all.rate : null);
  /** Below the target by a whole point or more reads as short of it. */
  const below = (rate: number): boolean => target !== null && Math.round(rate) < Math.round(target);

  // ── Recall today ────────────────────────────────────────────────────────

  const RECALL_LABELS = [s.recallUnder50, s.recall50, s.recall70, s.recall85, s.recall95];
  /** The two lowest bands read as at risk. */
  const RECALL_AT_RISK = 2;
  const recallPercent = $derived(recall && recall.cards > 0 ? (recall.expected / recall.cards) * 100 : null);
  const recallRows = $derived(
    recall ? RECALL_LABELS.map((label, band) => ({ band, label, count: recall?.bands[band] ?? 0 })).reverse() : []
  );
  const recallMax = $derived(Math.max(1, ...recallRows.map((row) => row.count)));

  // ── Prediction check ────────────────────────────────────────────────────

  const PREDICTION_LABELS = [s.predictionUnder70, s.prediction70, s.prediction80, s.prediction90, s.prediction95];
  const prediction = $derived(read && read.prediction.reviews >= PREDICTION_CHECK_MIN_REVIEWS ? read.prediction : null);
  const predictionRows = $derived(
    prediction ? PREDICTION_LABELS.map((label, band) => ({ band, label, ...prediction.bands[band] })) : []
  );
  const lossLabel = $derived.by(() => {
    const model = prediction?.model;
    if (!model) return s.predictionLoss;
    return fill(model.trained ? s.predictionTrained : s.predictionStandard, { model: `FSRS-${model.fsrs}` });
  });
  const formatLoss = (value: number | null): string =>
    value === null ? "—" : value.toLocaleString(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 });

  // ── Pace and volume ─────────────────────────────────────────────────────

  function buildReviewBuckets(map: RatingsByDate, period: DaySpan | null): Bucket[] {
    if (!period) return [];
    const days = daysOf(period);
    const grouping = groupingOf(days.length);
    const buckets: Bucket[] = [];
    const index = new Map<string, Bucket>();
    days.forEach((key, i) => {
      const bucketKey = grouping === "day" ? key : grouping === "month" ? key.slice(0, 7) : `w${Math.floor(i / 7)}`;
      let bucket = index.get(bucketKey);
      if (!bucket) {
        const date = noonOf(key);
        bucket = {
          key: bucketKey,
          label: grouping === "month" ? monthName.format(date) : numericDay.format(date),
          counts: { again: 0, hard: 0, good: 0, easy: 0 },
          total: 0,
        };
        index.set(bucketKey, bucket);
        buckets.push(bucket);
      }
      const counts = map.get(key);
      if (counts) {
        bucket.counts.again += counts.again;
        bucket.counts.hard += counts.hard;
        bucket.counts.good += counts.good;
        bucket.counts.easy += counts.easy;
        bucket.total += counts.again + counts.hard + counts.good + counts.easy;
      }
    });
    return buckets;
  }

  const reviewBuckets = $derived(read ? buildReviewBuckets(read.screen.byRating, span) : []);
  const reviewMax = $derived(Math.max(1, ...reviewBuckets.map((b) => b.total)));
  const reviewTotal = $derived(reviewBuckets.reduce((sum, b) => sum + b.total, 0));
  const reviewLabelEvery = $derived(reviewBuckets.length > 20 ? 5 : reviewBuckets.length > 12 ? 2 : 1);
  const ratingTotals = $derived(
    reviewBuckets.reduce<Counts>(
      (acc, b) => ({
        again: acc.again + b.counts.again,
        hard: acc.hard + b.counts.hard,
        good: acc.good + b.counts.good,
        easy: acc.easy + b.counts.easy,
      }),
      { again: 0, hard: 0, good: 0, easy: 0 }
    )
  );
  const reviewSeries = $derived(reviewBuckets.map((b) => b.total));

  // ── Forecast ────────────────────────────────────────────────────────────

  const nextDayStartsAt = $derived(settings.review.nextDayStartsAt);
  const dueAhead = $derived(read ? forecastByDay(read.due.days, AHEAD_DAYS, read.now, nextDayStartsAt) : []);
  const late = $derived(read?.due.late ?? 0);
  /** New cards a day: today's as the deck list offers them, later days within the global cap after due cards. */
  const freshAhead = $derived.by(() => {
    const review = settings.review;
    const cap = review.hasGlobalReviewCap && review.globalReviewCapAmount > 0 ? review.globalReviewCapAmount : Infinity;
    const fresh = read?.fresh ?? [];
    return dueAhead.map((count, day) => (day === 0 ? Math.min(today.fresh, fresh[0] ?? 0) : Math.min(fresh[day] ?? 0, Math.max(0, cap - count))));
  });
  const dayKeys = $derived(read ? studyDayKeys(AHEAD_DAYS, read.now, nextDayStartsAt) : []);

  const loadColumns = $derived.by<LoadColumn[]>(() => {
    const days = forecastWindow;
    const weekly = days > 31;
    const columns: LoadColumn[] = [];
    if (dayKeys.length === 0) return columns;
    for (let start = 0; start < days; start += weekly ? 7 : 1) {
      const end = Math.min(days, start + (weekly ? 7 : 1));
      let dueCount = 0;
      let freshCount = 0;
      for (let day = start; day < end; day++) {
        dueCount += dueAhead[day] ?? 0;
        freshCount += freshAhead[day] ?? 0;
      }
      const date = noonOf(dayKeys[start]);
      const label = days <= 7 ? weekday.format(date) : numericDay.format(date);
      columns.push({
        key: `${days}-${start}`,
        label,
        title: fill(s.barLoad, { label, due: dueCount, fresh: freshCount }),
        due: dueCount,
        fresh: freshCount,
      });
    }
    return columns;
  });
  const loadLabelEvery = $derived(loadColumns.length > 20 ? 5 : loadColumns.length > 10 ? 3 : 1);
  const loadMax = $derived(Math.max(1, late, ...loadColumns.map((c) => c.due + c.fresh)));
  const windowDue = $derived(loadColumns.reduce((sum, c) => sum + c.due, 0));
  const windowFresh = $derived(loadColumns.reduce((sum, c) => sum + c.fresh, 0));
  const windowReviews = $derived(windowDue + late);
  const perDay = $derived(Math.round((windowReviews + windowFresh) / forecastWindow));
  const perDayMinutes = $derived(Math.max(1, Math.round((perDay * (pace || 6)) / 60)));
  /** The busiest coming day, today left out: today is not "ahead". */
  const heaviestAhead = $derived.by(() => {
    let best = -1;
    let bestCount = 0;
    for (let day = 1; day < forecastWindow; day++) {
      const count = (dueAhead[day] ?? 0) + (freshAhead[day] ?? 0);
      if (count > bestCount) {
        best = day;
        bestCount = count;
      }
    }
    if (best < 0 || !dayKeys[best]) return null;
    const date = noonOf(dayKeys[best]);
    return best < 7 ? weekday.format(date) : dayMonth.format(date);
  });
  const forecastSeries = $derived(dueAhead.slice(0, 14).map((count, day) => count + (freshAhead[day] ?? 0)));

  // ── Levels ──────────────────────────────────────────────────────────────

  const levels = $derived(read?.levels ?? null);
  const levelCount = $derived(levels ? MATURITY_LEVELS.reduce((sum, level) => sum + levels[level], 0) : 0);
  const levelRows = $derived(MATURITY_LEVELS.map((level) => ({ level, count: levels?.[level] ?? 0 })));

  // ── Trouble ─────────────────────────────────────────────────────────────

  const deckNames = $derived(read ? deckNamesOf(read.tree) : new Map<string, string>());
  const trouble = $derived(read?.trouble ?? { total: 0, cards: [] });
  const plainFront = (front: string): string =>
    stripInlineMarkdown(stripAnchorTokens(front)).replace(/\s+/g, " ").trim();

  // ── Habit ───────────────────────────────────────────────────────────────

  const activity = $derived(read?.screen.activity ?? new Map<string, number>());
  const streaks = $derived(read ? streaksOf(activity, read.now) : { current: 0, longest: 0 });
  const daysStudied = $derived.by(() => {
    if (!span) return 0;
    let count = 0;
    for (const [day, reviews] of activity) if (reviews > 0 && day >= span.from && day <= span.to) count += 1;
    return count;
  });
  const everStudied = $derived([...activity.values()].some((count) => count > 0));

  // ── More charts ─────────────────────────────────────────────────────────

  interface MoreCharts {
    stability: Map<string, number>;
    hours: Map<number, number>;
    success: Map<number, number>;
  }
  let more = $state.raw<MoreCharts | null>(null);

  async function loadMore(): Promise<void> {
    if (!read) return;
    const chosen = read.selection;
    try {
      initChartTheme();
      more = {
        stability: await statisticsService.getStabilityDistribution(chosen),
        hours: await statisticsService.getReviewsByHour(chosen),
        success: await statisticsService.getSuccessRatesByHour(chosen),
      };
    } catch (error) {
      logger.error("[StatisticsUI] Error loading more charts:", error);
    }
  }

  const STABILITY_BUCKETS = ["0-1d", "1-3d", "3-7d", "1-2w", "2-4w", "1-3m", "3-6m", "6m-1y", "1y+"] as const;
  const stabilityLabels = (() => {
    const unit = (n: number, u: "day" | "week" | "month" | "year") =>
      new Intl.NumberFormat(locale, { style: "unit", unit: u, unitDisplay: "narrow" }).format(n);
    return [
      `<${unit(1, "day")}`,
      `1–${unit(3, "day")}`,
      `3–${unit(7, "day")}`,
      `1–${unit(2, "week")}`,
      `2–${unit(4, "week")}`,
      `1–${unit(3, "month")}`,
      `3–${unit(6, "month")}`,
      `6–${unit(12, "month")}`,
      `${unit(1, "year")}+`,
    ];
  })();
  const stabilityBars = $derived(
    STABILITY_BUCKETS.map((key, i) => ({ key, label: stabilityLabels[i], count: more?.stability.get(key) ?? 0 }))
  );
  const stabilityMax = $derived(Math.max(1, ...stabilityBars.map((b) => b.count)));
  const hourBars = $derived(
    Array.from({ length: 24 }, (_, hour) => ({
      hour,
      count: more?.hours.get(hour) ?? 0,
      success: more?.success.get(hour) ?? 0,
    }))
  );
  const hourMax = $derived(Math.max(1, ...hourBars.map((b) => b.count)));
  const answers = $derived(statistics?.answerButtons ?? { again: 0, hard: 0, good: 0, easy: 0 });
  const answerTotal = $derived(answers.again + answers.hard + answers.good + answers.easy);

  // ── States ──────────────────────────────────────────────────────────────

  const isEmpty = $derived(statistics !== null && levelCount === 0 && statistics.reviewStats.totalReviews === 0);
  /** Cards, but none ever studied: nothing to chart yet, and no rate worth a 0%. */
  const noHistory = $derived(statistics !== null && levelCount > 0 && levelCount === (levels?.new ?? 0) && !everStudied);
</script>

{#snippet head(key: string, overline: string, sentence: Snippet, spark?: Snippet)}
  {#if foldable(key)}
    <button class="decks-stats-head decks-stats-head-fold" type="button" aria-expanded={opened === key} onclick={() => toggle(key)}>
      <span class="decks-stats-head-text">
        <span class="decks-stats-overline">{overline}</span>
        <span class="decks-stats-sentence">{@render sentence()}</span>
      </span>
      {#if spark}{@render spark()}{/if}
      <svg class="decks-stats-chevron" class:decks-stats-chevron-open={opened === key} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg>
    </button>
  {:else}
    <div class="decks-stats-head">
      <span class="decks-stats-head-text">
        <span class="decks-stats-overline">{overline}</span>
        <span class="decks-stats-sentence">{@render sentence()}</span>
      </span>
      {#if spark}{@render spark()}{/if}
    </div>
  {/if}
{/snippet}

{#snippet sparkline(values: number[], tone: "due" | "accent", label: string)}
  {@const top = Math.max(1, ...values)}
  <svg class="decks-stats-spark decks-stats-spark-{tone}" width="60" height="24" viewBox="0 0 60 24" role="img" aria-label={label}>
    {#each values as value, i (i)}
      {@const w = 60 / Math.max(1, values.length)}
      {#if value > 0}
        <rect x={i * w + 0.4} y={22 - (value / top) * 20} width={Math.max(0.5, w - 0.8)} height={(value / top) * 20} />
      {/if}
    {/each}
  </svg>
{/snippet}

{#snippet levelsCard()}
  <section class="decks-stats-card">
    {#snippet levelsSentence()}
      <Sentence
        template={s.levelsSentence}
        params={{
          total: levelCount,
          strong: formatCount(levels?.strong ?? 0),
          mastered: formatCount(levels?.mastered ?? 0),
          new: formatCount(levels?.new ?? 0),
        }}
        tones={{ new: "new" }}
      />
    {/snippet}
    {@render head("levels", s.levelsTitle, levelsSentence)}
    {#if shows("levels")}
      <div class="decks-stats-body">
        <div class="decks-stats-split" role="img" aria-label={s.levelsTitle}>
          {#each levelRows as row (row.level)}
            {#if row.count > 0}
              <span class="decks-stats-split-seg decks-stats-level-{row.level}" style="--decks-share: {share(row.count, levelCount)}%"></span>
            {/if}
          {/each}
        </div>
        <ul class="decks-stats-list">
          {#each levelRows as row (row.level)}
            <li>
              <button class="decks-stats-level-row" type="button" disabled={!canOpenCards} onclick={() => openCards(levelRules(row.level))}>
                <span class="decks-stats-dot decks-stats-level-{row.level}"></span>
                <span class="decks-stats-level-name">{LEVEL_LABELS[row.level]} <span class="decks-stats-hint">{LEVEL_HINTS[row.level]}</span></span>
                <span class="decks-stats-count">{formatCount(row.count)}</span>
                <span class="decks-stats-share">{formatPercent(share(row.count, levelCount))}</span>
                {#if canOpenCards}
                  <svg class="decks-stats-go" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg>
                {/if}
              </button>
            </li>
          {/each}
        </ul>
        <p class="decks-stats-caption">{s.levelsCaption}</p>
      </div>
    {/if}
  </section>
{/snippet}

<div class="decks-stats-root" class:decks-stats-wide={wide} bind:clientWidth={width}>
  <div class="decks-stats-top">
    <div class="decks-stats-titlebar decks-statistics-title-row">
      <h2 class="decks-stats-title">{t.statistics.title}</h2>
      <DocInfoButton path="organizing/statistics" />
    </div>
    <div class="decks-stats-controls">
      <div class="decks-stats-scope">
        <ScopePicker tree={read?.tree ?? null} {scope} {recent} {holdEscape} onPick={pickScope} />
      </div>
      <div class="decks-stats-chips" role="group" aria-label={t.statistics.timeframe}>
        {#each TIMEFRAMES as option (option.value)}
          <button
            class="decks-stats-chip"
            class:decks-stats-chip-on={timeframe === option.value}
            type="button"
            aria-pressed={timeframe === option.value}
            onclick={() => pickTimeframe(option.value)}>{option.label}</button
          >
        {/each}
        <button
          class="decks-stats-chip"
          class:decks-stats-chip-on={timeframe === "dates"}
          type="button"
          aria-pressed={timeframe === "dates"}
          disabled={!read}
          onclick={openDates}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /></svg>
          {s.rangeDates}
        </button>
      </div>
      {#if periodLine}<span class="decks-stats-period">{periodLine}</span>{/if}
    </div>
  </div>

  <div class="decks-stats-scroll">
    {#if loadError && !read}
      <div class="decks-stats-state">
        <p>{fill(s.loadFailed, { error: loadError })}</p>
        <button type="button" onclick={retry}>{t.statistics.tryAgain}</button>
      </div>
    {:else if !read}
      <div class="decks-stats-state"><p>{t.statistics.loading}</p></div>
    {:else if isEmpty || noHistory}
      <div class="decks-stats-state">
        <p>{t.statistics.noneYet}</p>
        <p class="decks-stats-caption">{t.statistics.noneYetHint}</p>
      </div>
      {#if noHistory}
        <div class="decks-stats-grid">{@render levelsCard()}</div>
      {/if}
    {:else if statistics}
      {#if loading}
        <p class="decks-stats-updating">{t.statistics.updating}</p>
      {:else if loadError}
        <p class="decks-stats-updating">{fill(s.loadFailed, { error: loadError })}</p>
      {/if}

      <div class="decks-stats-grid">
        <!-- Today: what the deck list offers now; the days after are the forecast's. -->
        <section class="decks-stats-card decks-stats-span">
          {#snippet todaySentence()}
            {#if todayCards > 0}
              <Sentence
                template={s.todaySentence}
                params={{ due: today.due, fresh: formatCount(today.fresh), minutes: todayMinutes }}
                tones={{ due: "due", fresh: "new" }}
              />
            {:else}
              {s.todayNone}
            {/if}
          {/snippet}
          {#snippet todaySpark()}{@render sparkline(forecastSeries, "due", s.sparkDue)}{/snippet}
          <div class="decks-stats-head">
            <span class="decks-stats-head-text">
              <span class="decks-stats-overline">{t.statistics.today}</span>
              <span class="decks-stats-sentence">{@render todaySentence()}</span>
            </span>
            {@render todaySpark()}
          </div>
        </section>

        <!-- Recall today: each studied card's chance of recall now -->
        <section class="decks-stats-card">
          {#snippet recallSentence()}
            {#if !recall}
              {t.statistics.calculating}
            {:else if recallPercent !== null}
              <Sentence
                template={s.recallSentence}
                params={{ expected: Math.round(recall.expected), cards: recall.cards, percent: formatPercent(recallPercent) }}
                tones={{ percent: "due" }}
              />
            {:else}
              {s.recallNone}
            {/if}
          {/snippet}
          {#snippet recallSpark()}
            {#if recall && recall.cards > 0}{@render sparkline(recall.bands, "accent", s.sparkRecall)}{/if}
          {/snippet}
          {@render head("recall", s.recallTitle, recallSentence, recallSpark)}
          {#if shows("recall") && recall && recall.cards > 0}
            <div class="decks-stats-body">
              <p class="decks-stats-caption">{s.recallCaption}</p>
              {#each recallRows as row (row.band)}
                <div class="decks-stats-meter">
                  <div class="decks-stats-meter-head">
                    <span class="decks-stats-meter-name">{row.label}</span>
                    <strong class="decks-stats-meter-value">{formatCount(row.count)}</strong>
                  </div>
                  <div class="decks-stats-track">
                    {#if row.count > 0}
                      <span
                        class="decks-stats-fill"
                        class:decks-stats-fill-accent={row.band >= RECALL_AT_RISK}
                        class:decks-stats-fill-short={row.band < RECALL_AT_RISK}
                        style="--decks-share: {share(row.count, recallMax)}%"
                      ></span>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </section>

        <!-- Knowledge -->
        <section class="decks-stats-card">
          {#snippet knowledgeSentence()}
            {#if heldNow > 0}
              <Sentence
                template={s.knowledgeSentence}
                params={{
                  held: heldNow,
                  strong: formatCount(knowledgeEnd?.levels.strong ?? 0),
                  mastered: formatCount(knowledgeEnd?.levels.mastered ?? 0),
                  change: formatChange(heldChange),
                }}
                tones={{ change: heldChange > 0 ? "due" : heldChange < 0 ? "danger" : undefined }}
              />
            {:else}
              {s.knowledgeNone}
            {/if}
          {/snippet}
          {@render head("knowledge", s.knowledgeTitle, knowledgeSentence)}
          {#if shows("knowledge")}
            <div class="decks-stats-body">
              <p class="decks-stats-caption">{s.knowledgeCaption}</p>
              {#if knowledge.length > 0 && span}
                <KnowledgeChart
                  points={knowledge}
                  label={fill(s.knowledgeChart, {
                    from: dayMonthYear.format(noonOf(span.from)),
                    to: dayMonthYear.format(noonOf(span.to)),
                  })}
                  formatDate={(date) => dayMonth.format(date)}
                />
              {/if}
              <ul class="decks-stats-list">
                {#each knowledgeRows as row (row.level)}
                  <li class="decks-stats-know-row">
                    <span class="decks-stats-dot decks-stats-level-{row.level}"></span>
                    <span class="decks-stats-level-name">{LEVEL_LABELS[row.level]} <span class="decks-stats-hint">{LEVEL_HINTS[row.level]}</span></span>
                    <span class="decks-stats-count">{formatCount(row.count)}</span>
                    <span class="decks-stats-change" class:decks-stats-up={row.change > 0} class:decks-stats-down={row.change < 0}
                      >{formatChange(row.change)}</span
                    >
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </section>

        <!-- Retention -->
        <section class="decks-stats-card">
          {#snippet retentionSentence()}
            {#if retained !== null && target !== null}
              <Sentence
                template={s.retentionSentence}
                params={{ percent: formatPercent(retained), target: formatPercent(target) }}
                tones={{ percent: below(retained) ? "warning" : "due" }}
              />
            {:else if retained !== null}
              <Sentence template={s.holding} params={{ percent: formatPercent(retained) }} tones={{ percent: "due" }} />
            {:else}
              {s.retentionNone}
            {/if}
          {/snippet}
          {@render head("retention", t.statistics.retention, retentionSentence)}
          {#if shows("retention")}
            <div class="decks-stats-body">
              {#if target !== null}
                <p class="decks-stats-caption">{fill(s.retentionCaption, { target: formatPercent(target) })}</p>
              {/if}
              {#each retentionRows as row (row.key)}
                <div class="decks-stats-meter">
                  <div class="decks-stats-meter-head">
                    <span class="decks-stats-meter-name">{row.label}</span>
                    <span class="decks-stats-meter-sub">{fill(s.reviewCount, { count: row.rate.total })}</span>
                    <strong
                      class="decks-stats-meter-value"
                      class:decks-stats-ok={row.rate.total > 0 && target !== null && !below(row.rate.rate)}
                      class:decks-stats-short={row.rate.total > 0 && below(row.rate.rate)}
                      >{row.rate.total > 0 ? formatPercent(row.rate.rate) : "—"}</strong
                    >
                  </div>
                  <div class="decks-stats-track">
                    {#if row.rate.total > 0}
                      <span class="decks-stats-fill" class:decks-stats-fill-short={below(row.rate.rate)} style="--decks-share: {row.rate.rate}%"></span>
                    {/if}
                    {#if target !== null}
                      <span class="decks-stats-target" style="--decks-share: {target}%"></span>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </section>

        <!-- Prediction check: logged recall chances against what was remembered -->
        <section class="decks-stats-card">
          {#snippet predictionSentence()}
            {#if prediction}
              <Sentence
                template={s.predictionSentence}
                params={{ expected: formatPercent(prediction.expected * 100), actual: formatPercent(prediction.actual * 100) }}
                tones={{ actual: predictionFallsShort(prediction) ? "warning" : "due" }}
              />
            {:else}
              {s.predictionNone}
            {/if}
          {/snippet}
          {@render head("prediction", s.predictionTitle, predictionSentence)}
          {#if shows("prediction") && prediction}
            <div class="decks-stats-body">
              <p class="decks-stats-caption">{s.predictionCaption}</p>
              <table class="decks-stats-table">
                <thead>
                  <tr>
                    <th scope="col">{s.predictionExpected}</th>
                    <th scope="col" class="decks-stats-table-num">{s.predictionReviews}</th>
                    <th scope="col" class="decks-stats-table-num">{s.predictionRemembered}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each predictionRows as row (row.band)}
                    <tr>
                      <th scope="row">{row.label}</th>
                      <td class="decks-stats-table-num">{formatCount(row.reviews)}</td>
                      <td class="decks-stats-table-num decks-stats-table-strong"
                        >{row.reviews > 0 ? formatPercent(share(row.remembered, row.reviews)) : "—"}</td
                      >
                    </tr>
                  {/each}
                </tbody>
              </table>
              <div class="decks-stats-loss">
                <span>{lossLabel}</span>
                <span class="decks-stats-loss-value">{formatLoss(prediction.logLoss)}</span>
              </div>
            </div>
          {/if}
        </section>

        <!-- Forecast -->
        <section class="decks-stats-card">
          {#snippet forecastSentence()}
            <Sentence
              template={heaviestAhead ? s.forecastAheadHeaviest : s.forecastAhead}
              params={{ reviews: windowReviews, fresh: formatCount(windowFresh), days: forecastWindow, day: heaviestAhead ?? "" }}
              tones={{ fresh: "new" }}
            />
          {/snippet}
          {@render head("forecast", s.forecastTitle, forecastSentence)}
          {#if shows("forecast")}
            <div class="decks-stats-body">
              <div class="decks-stats-segmented" role="group" aria-label={s.forecastTitle}>
                {#each FORECAST_WINDOWS as days (days)}
                  <button
                    type="button"
                    class="decks-stats-segment"
                    class:decks-stats-segment-on={forecastWindow === days}
                    aria-pressed={forecastWindow === days}
                    onclick={() => (forecastWindow = days)}>{formatDays(days)}</button
                  >
                {/each}
              </div>
              <div class="decks-stats-chart" class:decks-stats-chart-dense={loadColumns.length > 20} role="img" aria-label={s.forecastChart}>
                {#if late > 0}
                  <div class="decks-stats-col decks-stats-col-late">
                    <div class="decks-stats-col-track">
                      <div class="decks-stats-stack" style="--decks-bar: {share(late, loadMax)}%" title={fill(s.legendLate, { count: late })}>
                        <span class="decks-stats-seg decks-stats-fill-again" style="--decks-share: 100%"></span>
                      </div>
                    </div>
                    <span class="decks-stats-col-label">{s.forecastLate}</span>
                  </div>
                {/if}
                {#each loadColumns as column, i (column.key)}
                  <div class="decks-stats-col">
                    <div class="decks-stats-col-track">
                      <div
                        class="decks-stats-stack"
                        class:decks-stats-stack-empty={column.due + column.fresh === 0}
                        style="--decks-bar: {share(column.due + column.fresh, loadMax)}%"
                        title={column.title}
                      >
                        {#if column.due > 0}
                          <span class="decks-stats-seg decks-stats-fill-due" style="--decks-share: {share(column.due, column.due + column.fresh)}%"></span>
                        {/if}
                        {#if column.fresh > 0}
                          <span class="decks-stats-seg decks-stats-seg-new" style="--decks-share: {share(column.fresh, column.due + column.fresh)}%"></span>
                        {/if}
                      </div>
                    </div>
                    <span class="decks-stats-col-label">{i % loadLabelEvery === 0 ? column.label : ""}</span>
                  </div>
                {/each}
              </div>
              <ul class="decks-stats-legend">
                {#if late > 0}
                  <li><span class="decks-stats-dot decks-stats-fill-again"></span>{fill(s.legendLate, { count: formatCount(late) })}</li>
                {/if}
                <li><span class="decks-stats-dot decks-stats-fill-due"></span>{fill(s.legendDue, { count: formatCount(windowDue) })}</li>
                <li><span class="decks-stats-dot decks-stats-dot-new"></span>{fill(s.legendNew, { count: formatCount(windowFresh) })}</li>
              </ul>
              {#if perDay >= 1}
                <p class="decks-stats-caption">
                  <Sentence template={s.forecastDaily} params={{ perDay: formatCount(perDay), minutes: perDayMinutes }} />
                </p>
              {/if}
              <p class="decks-stats-caption">{s.forecastNewNote}</p>
            </div>
          {/if}
        </section>

        {@render levelsCard()}

        <!-- Pace and volume -->
        <section class="decks-stats-card">
          {#snippet paceSentence()}
            <Sentence
              template={pace > 0 ? s.paceSentence : s.volumeSentence}
              params={{ seconds: pace.toFixed(1), count: formatCount(reviewTotal) }}
            />
          {/snippet}
          {#snippet paceSpark()}{@render sparkline(reviewSeries, "accent", s.sparkReviews)}{/snippet}
          {@render head("reviews", s.paceTitle, paceSentence, paceSpark)}
          {#if shows("reviews")}
            <div class="decks-stats-body">
              <p class="decks-stats-caption">{fill(s.reviewsInPeriod, { count: formatCount(reviewTotal) })}</p>
              {#if reviewTotal === 0}
                <p class="decks-stats-caption">{t.statistics.noReviewsInPeriod}</p>
              {:else}
                <div class="decks-stats-chart" class:decks-stats-chart-dense={reviewBuckets.length > 20} role="img" aria-label={t.statistics.reviewsOverTime}>
                  {#each reviewBuckets as bucket, i (bucket.key)}
                    <div class="decks-stats-col">
                      <div class="decks-stats-col-track">
                        <div
                          class="decks-stats-stack"
                          class:decks-stats-stack-empty={bucket.total === 0}
                          style="--decks-bar: {share(bucket.total, reviewMax)}%"
                          title={fill(s.barReviews, { label: bucket.label, count: bucket.total })}
                        >
                          <span class="decks-stats-seg decks-stats-fill-again" style="--decks-share: {share(bucket.counts.again, bucket.total)}%"></span>
                          <span class="decks-stats-seg decks-stats-fill-hard" style="--decks-share: {share(bucket.counts.hard, bucket.total)}%"></span>
                          <span class="decks-stats-seg decks-stats-fill-good" style="--decks-share: {share(bucket.counts.good, bucket.total)}%"></span>
                          <span class="decks-stats-seg decks-stats-fill-easy" style="--decks-share: {share(bucket.counts.easy, bucket.total)}%"></span>
                        </div>
                      </div>
                      <span class="decks-stats-col-label">{i % reviewLabelEvery === 0 ? bucket.label : ""}</span>
                    </div>
                  {/each}
                </div>
                <ul class="decks-stats-legend">
                  <li><span class="decks-stats-dot decks-stats-fill-again"></span>{t.statistics.againSeries} <strong>{formatCount(ratingTotals.again)}</strong></li>
                  <li><span class="decks-stats-dot decks-stats-fill-hard"></span>{t.statistics.hardSeries} <strong>{formatCount(ratingTotals.hard)}</strong></li>
                  <li><span class="decks-stats-dot decks-stats-fill-good"></span>{t.statistics.goodSeries} <strong>{formatCount(ratingTotals.good)}</strong></li>
                  <li><span class="decks-stats-dot decks-stats-fill-easy"></span>{t.statistics.easySeries} <strong>{formatCount(ratingTotals.easy)}</strong></li>
                </ul>
              {/if}
            </div>
          {/if}
        </section>

        <!-- Trouble cards -->
        <section class="decks-stats-card">
          {#snippet troubleSentence()}
            {#if trouble.total > 0}
              <Sentence
                template={s.troubleSentence}
                params={{ count: trouble.total, shown: trouble.cards.length }}
                tones={{ count: "danger" }}
              />
            {:else}
              {s.troubleNone}
            {/if}
          {/snippet}
          {@render head("trouble", s.troubleTitle, troubleSentence)}
          {#if shows("trouble") && trouble.total > 0}
            <div class="decks-stats-body">
              <ul class="decks-stats-list">
                {#each trouble.cards as card (card.id)}
                  <li class="decks-stats-trouble-row">
                    <span class="decks-stats-trouble-text">
                      <span class="decks-stats-trouble-front">{plainFront(card.front)}</span>
                      <span class="decks-stats-hint">{deckNames.get(card.deckId) ?? ""}</span>
                    </span>
                    <span class="decks-stats-lapses">{fill(s.lapses, { count: card.lapses })}</span>
                  </li>
                {/each}
              </ul>
              {#if canOpenCards}
                <button class="decks-stats-link" type="button" onclick={() => openCards(LEECH_RULES)}
                  >{fill(s.troubleSeeAll, { count: trouble.total })}</button
                >
              {/if}
            </div>
          {/if}
        </section>

        <!-- Habit -->
        <section class="decks-stats-card decks-stats-span">
          {#snippet habitSentence()}
            <Sentence
              template={streaks.current > 0 ? s.streakPeriodSentence : s.noStreakPeriodSentence}
              params={{ current: streaks.current, total: daysStudied }}
              tones={{ current: "due" }}
            />
          {/snippet}
          {@render head("streak", s.habitTitle, habitSentence)}
          {#if shows("streak") && span}
            <div class="decks-stats-body decks-stats-habit">
              <YearHeatmap getYearCounts={yearCounts} firstYear={read?.firstYear ?? new Date().getFullYear()} token={read} />
              <div class="decks-stats-tiles">
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatDays(streaks.current)}</span>
                  <span class="decks-stats-tile-label">{t.statistics.currentStreak}</span>
                </div>
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatDays(streaks.longest)}</span>
                  <span class="decks-stats-tile-label">{t.statistics.longestStreak}</span>
                </div>
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatCount(daysStudied)}</span>
                  <span class="decks-stats-tile-label">{t.statistics.daysStudied}</span>
                </div>
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatTime(statistics.totalReviewTime)}</span>
                  <span class="decks-stats-tile-label">{t.statistics.timeInPeriod}</span>
                </div>
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatPace(statistics.averagePace)}</span>
                  <span class="decks-stats-tile-label">{t.statistics.averagePerCard}</span>
                </div>
                <div class="decks-stats-tile">
                  <span class="decks-stats-tile-value">{formatCount(summary?.learned ?? 0)}</span>
                  <span class="decks-stats-tile-label">{s.newLearned}</span>
                </div>
              </div>
            </div>
          {/if}
        </section>

        <!-- More charts -->
        <section class="decks-stats-card decks-stats-span">
          {#snippet moreSentence()}{s.moreSentence}{/snippet}
          {@render head("more", s.moreTitle, moreSentence)}
          {#if shows("more")}
            <div class="decks-stats-body decks-stats-more">
              {#if !more}
                <p class="decks-stats-caption">{t.statistics.loading}</p>
              {:else}
                <div class="decks-stats-more-row">
                  <div class="decks-stats-more-part">
                    <span class="decks-stats-more-title">{s.memoryStrength}</span>
                    <p class="decks-stats-caption">{s.memoryCaption}</p>
                    <div class="decks-stats-chart decks-stats-chart-short" role="img" aria-label={s.memoryStrength}>
                      {#each stabilityBars as bar (bar.key)}
                        <div class="decks-stats-col">
                          <div class="decks-stats-col-track">
                            <div
                              class="decks-stats-stack decks-stats-level-mature"
                              class:decks-stats-stack-empty={bar.count === 0}
                              style="--decks-bar: {share(bar.count, stabilityMax)}%"
                              title="{bar.label}: {formatCount(bar.count)}"
                            ></div>
                          </div>
                          <span class="decks-stats-col-label">{bar.label}</span>
                        </div>
                      {/each}
                    </div>
                  </div>
                  <div class="decks-stats-more-part">
                    <span class="decks-stats-more-title">{s.timeOfDay}</span>
                    <p class="decks-stats-caption">{s.timeOfDayCaption}</p>
                    <div class="decks-stats-chart decks-stats-chart-short decks-stats-chart-dense" role="img" aria-label={s.timeOfDay}>
                      {#each hourBars as bar (bar.hour)}
                        <div class="decks-stats-col">
                          <div class="decks-stats-col-track">
                            <div
                              class="decks-stats-stack decks-stats-fill-easy"
                              class:decks-stats-stack-empty={bar.count === 0}
                              style="--decks-bar: {share(bar.count, hourMax)}%"
                              title={fill(s.barHour, { hour: bar.hour, count: bar.count, percent: formatPercent(bar.success) })}
                            ></div>
                          </div>
                          <span class="decks-stats-col-label">{bar.hour % 6 === 0 ? bar.hour : ""}</span>
                        </div>
                      {/each}
                    </div>
                  </div>
                  <div class="decks-stats-more-part">
                    <span class="decks-stats-more-title">{t.statistics.answerButtons}</span>
                    <p class="decks-stats-caption">{s.answerButtonsCaption}</p>
                    {#each [
                      { key: "again", label: t.statistics.againSeries, count: answers.again },
                      { key: "hard", label: t.statistics.hardSeries, count: answers.hard },
                      { key: "good", label: t.statistics.goodSeries, count: answers.good },
                      { key: "easy", label: t.statistics.easySeries, count: answers.easy },
                    ] as row (row.key)}
                      <div class="decks-stats-meter">
                        <div class="decks-stats-meter-head">
                          <span class="decks-stats-meter-name">{row.label}</span>
                          <span class="decks-stats-meter-sub">{formatCount(row.count)}</span>
                          <strong class="decks-stats-meter-value">{formatPercent(share(row.count, answerTotal))}</strong>
                        </div>
                        <div class="decks-stats-track">
                          <span class="decks-stats-fill decks-stats-fill-{row.key}" style="--decks-share: {share(row.count, answerTotal)}%"></span>
                        </div>
                      </div>
                    {/each}
                  </div>
                </div>
                <div class="decks-stats-legacy">
                  <div class="decks-stats-legacy-chart">
                    <CardDifficultyChart {logger} {statisticsService} selection={read.selection} />
                  </div>
                  <div class="decks-stats-legacy-chart">
                    <ReviewIntervalsChart {logger} {statisticsService} selection={read.selection} />
                  </div>
                  <div class="decks-stats-legacy-chart decks-stats-span">
                    <CardsAddedChart {logger} {statisticsService} selection={read.selection} />
                  </div>
                  <div class="decks-stats-legacy-chart decks-stats-span">
                    <StudySimulationChart {logger} {statisticsService} selection={read.selection} />
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </section>
      </div>
    {/if}
  </div>

  <div class="decks-stats-actions">
    <a href="https://www.buymeacoffee.com/dscherdil0">
      <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="40" />
    </a>
    {#if onClose}
      <button class="mod-cta" type="button" onclick={() => onClose()}>{s.close}</button>
    {/if}
  </div>
</div>

<style>
  .decks-stats-root {
    --decks-stats-due: color-mix(in srgb, var(--color-green) 60%, var(--text-normal));
    --decks-stats-new: color-mix(in srgb, var(--color-blue) 85%, var(--text-normal));
    --decks-stats-danger: color-mix(in srgb, var(--color-red) 75%, var(--text-normal));
    --decks-stats-warning: color-mix(in srgb, var(--color-orange) 65%, var(--text-normal));
    --decks-level-new: var(--background-modifier-border);
    --decks-level-learning: color-mix(in srgb, var(--background-modifier-border) 65%, var(--text-muted));
    --decks-level-young: color-mix(in srgb, var(--background-modifier-border) 35%, var(--text-muted));
    --decks-level-mature: color-mix(in srgb, var(--interactive-accent) 45%, var(--background-primary));
    --decks-level-strong: var(--interactive-accent);
    --decks-level-mastered: color-mix(in srgb, var(--interactive-accent) 65%, var(--text-normal));
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
    min-height: 0;
    padding: 16px 20px 0;
    box-sizing: border-box;
    font-family: var(--font-interface);
    color: var(--text-normal);
  }

  .decks-stats-top {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: none;
  }

  .decks-stats-titlebar {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .decks-stats-title {
    margin: 0;
    font-size: var(--h3-size);
    font-weight: 600;
  }

  .decks-stats-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
  }

  .decks-stats-scope {
    width: 340px;
    max-width: 100%;
  }

  .decks-stats-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .decks-stats-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: var(--font-ui-small);
    box-shadow: none;
    border: 1px solid var(--background-modifier-border);
    background: var(--interactive-normal);
    color: var(--text-normal);
  }

  .decks-stats-chip-on {
    background: var(--interactive-accent);
    border-color: var(--interactive-accent);
    color: var(--text-on-accent);
  }

  .decks-stats-chip-on:hover {
    background: var(--interactive-accent-hover);
  }

  .decks-stats-period {
    margin-inline-start: auto;
    font-size: var(--font-ui-small);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    /* Reaches into the side padding so an overlay scrollbar, hovered too, sits beside the cards. */
    margin-inline-end: -14px;
    padding-inline-end: 14px;
    padding-bottom: 12px;
  }

  /* Styled scrollbars take their own width, so they need no room. */
  :global(body.styled-scrollbars) .decks-stats-scroll {
    margin-inline-end: 0;
    padding-inline-end: 0;
  }

  .decks-stats-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 40px 16px;
    color: var(--text-muted);
    text-align: center;
  }

  .decks-stats-state p {
    margin: 0;
  }

  .decks-stats-updating {
    margin: 0 0 8px;
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-stats-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    align-items: start;
  }

  .decks-stats-wide .decks-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }

  .decks-stats-wide .decks-stats-span {
    grid-column: 1 / -1;
  }

  .decks-stats-card {
    display: flex;
    flex-direction: column;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
    overflow: hidden;
  }

  .decks-stats-head {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    text-align: start;
    color: inherit;
    font: inherit;
  }

  button.decks-stats-head-fold {
    height: auto;
    border: none;
    border-radius: 0;
    background: none;
    box-shadow: none;
    cursor: pointer;
  }

  button.decks-stats-head-fold:hover {
    background: var(--background-modifier-hover);
  }

  .decks-stats-head-text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .decks-stats-overline {
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .decks-stats-sentence {
    font-size: var(--font-ui-medium);
    line-height: 1.45;
    color: var(--text-normal);
    white-space: normal;
  }

  .decks-stats-chevron {
    flex: none;
    color: var(--text-muted);
    transition: transform 0.15s ease;
  }

  .decks-stats-chevron-open {
    transform: rotate(90deg);
  }

  .decks-stats-spark {
    flex: none;
  }

  .decks-stats-spark-due {
    fill: var(--color-green);
  }

  .decks-stats-spark-accent {
    fill: var(--interactive-accent);
  }

  .decks-stats-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 14px 14px;
  }

  .decks-stats-head-fold + .decks-stats-body {
    padding-top: 12px;
    border-top: 1px solid var(--background-modifier-border);
  }

  .decks-stats-caption {
    margin: 0;
    font-size: var(--font-ui-small);
    line-height: 1.4;
    color: var(--text-muted);
  }

  .decks-stats-list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .decks-stats-dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }

  .decks-stats-dot-new {
    box-sizing: border-box;
    border: 1.5px dashed var(--color-blue);
    background: var(--background-primary);
  }

  .decks-stats-level-new {
    background: var(--decks-level-new);
  }

  .decks-stats-level-learning {
    background: var(--decks-level-learning);
  }

  .decks-stats-level-young {
    background: var(--decks-level-young);
  }

  .decks-stats-level-mature {
    background: var(--decks-level-mature);
  }

  .decks-stats-level-strong {
    background: var(--decks-level-strong);
  }

  .decks-stats-level-mastered {
    background: var(--decks-level-mastered);
  }

  .decks-stats-fill-due,
  .decks-stats-fill-good {
    background: var(--color-green);
  }

  .decks-stats-fill-again {
    background: var(--color-red);
  }

  .decks-stats-fill-hard {
    background: var(--color-orange);
  }

  .decks-stats-fill-easy {
    background: var(--color-blue);
  }

  .decks-stats-split {
    display: flex;
    gap: 2px;
    height: 12px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--background-secondary);
  }

  .decks-stats-split-seg {
    width: var(--decks-share);
  }

  .decks-stats-level-row,
  .decks-stats-know-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    font-size: var(--font-ui-medium);
    color: var(--text-normal);
  }

  .decks-stats-know-row {
    min-height: 28px;
  }

  button.decks-stats-level-row {
    height: auto;
    min-height: 38px;
    padding: 0 2px;
    border: none;
    border-top: 1px solid var(--background-modifier-border);
    border-radius: 0;
    background: none;
    box-shadow: none;
    text-align: start;
    font: inherit;
    cursor: pointer;
  }

  button.decks-stats-level-row:hover:not(:disabled) {
    background: var(--background-modifier-hover);
  }

  button.decks-stats-level-row:disabled {
    cursor: default;
    opacity: 1;
  }

  .decks-stats-level-name {
    flex: 1;
    min-width: 0;
  }

  .decks-stats-hint {
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-stats-count {
    font-size: var(--font-ui-small);
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-share,
  .decks-stats-change {
    width: 44px;
    text-align: end;
    font-size: var(--font-ui-smaller);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }

  .decks-stats-up {
    color: var(--decks-stats-due);
  }

  .decks-stats-down {
    color: var(--decks-stats-danger);
  }

  .decks-stats-go {
    flex: none;
    color: var(--text-muted);
  }

  .decks-stats-go:dir(rtl),
  .decks-stats-chevron:not(.decks-stats-chevron-open):dir(rtl) {
    transform: scaleX(-1);
  }

  .decks-stats-meter {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .decks-stats-meter-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: var(--font-ui-medium);
  }

  .decks-stats-meter-name {
    flex: 1;
    min-width: 0;
  }

  .decks-stats-meter-sub {
    font-size: var(--font-ui-smaller);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }

  .decks-stats-meter-value {
    min-width: 40px;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-ok {
    color: var(--decks-stats-due);
  }

  .decks-stats-short {
    color: var(--decks-stats-warning);
  }

  .decks-stats-track {
    position: relative;
    height: 8px;
    border-radius: 999px;
    background: var(--background-secondary);
  }

  .decks-stats-fill {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--decks-share);
    border-radius: 999px;
    background: var(--color-green);
  }

  .decks-stats-fill.decks-stats-fill-short,
  .decks-stats-fill.decks-stats-fill-hard {
    background: var(--color-orange);
  }

  .decks-stats-fill.decks-stats-fill-again {
    background: var(--color-red);
  }

  .decks-stats-fill.decks-stats-fill-easy {
    background: var(--color-blue);
  }

  .decks-stats-fill.decks-stats-fill-accent {
    background: var(--interactive-accent);
  }

  .decks-stats-target {
    position: absolute;
    inset-block: -3px;
    inset-inline-start: var(--decks-share);
    width: 2px;
    background: var(--text-normal);
  }

  .decks-stats-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    border-radius: var(--radius-m);
    background: var(--background-secondary);
    overflow: hidden;
    font-size: var(--font-ui-small);
  }

  .decks-stats-table th,
  .decks-stats-table td {
    padding: 7px 10px;
    border-bottom: 1px solid var(--background-modifier-border);
    text-align: start;
    font-weight: normal;
  }

  .decks-stats-table tbody tr:last-child > * {
    border-bottom: none;
  }

  .decks-stats-table thead th {
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    color: var(--text-muted);
  }

  .decks-stats-table th:first-child {
    width: 100%;
  }

  .decks-stats-table tbody th,
  .decks-stats-table .decks-stats-table-strong {
    font-weight: 600;
  }

  .decks-stats-table .decks-stats-table-num {
    text-align: end;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-loss {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-stats-loss-value {
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-segmented {
    display: flex;
    gap: 2px;
    max-width: 320px;
    padding: 3px;
    border-radius: var(--radius-m);
    background: var(--background-secondary);
  }

  .decks-stats-segment {
    flex: 1;
    height: 26px;
    border: none;
    border-radius: var(--radius-s);
    background: none;
    box-shadow: none;
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-stats-segment-on {
    color: var(--text-normal);
    background: var(--background-primary);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.16);
  }

  .decks-stats-chart {
    direction: ltr;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    overflow-x: auto;
  }

  .decks-stats-col {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 8px;
  }

  .decks-stats-col-late {
    flex: 0 0 auto;
    min-width: 30px;
    margin-inline-end: 6px;
  }

  /* The baseline runs under every column, so an empty day reads as zero rather than missing. */
  .decks-stats-col-track {
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 110px;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .decks-stats-chart-short .decks-stats-col-track {
    height: 80px;
  }

  .decks-stats-stack {
    display: flex;
    flex-direction: column-reverse;
    width: 100%;
    height: var(--decks-bar);
    min-height: 1px;
    overflow: hidden;
    border-radius: 3px 3px 0 0;
  }

  .decks-stats-stack-empty {
    min-height: 0;
  }

  .decks-stats-seg {
    width: 100%;
    height: var(--decks-share);
  }

  /* Planned new cards are outlined: a plan, not cards already due. */
  /* Dashes drawn as backgrounds: iOS WebKit drops the sides of a tall dashed border. */
  .decks-stats-seg-new {
    background:
      repeating-linear-gradient(90deg, var(--color-blue) 0 4px, transparent 4px 7px) top / 100% 1.5px no-repeat,
      repeating-linear-gradient(180deg, var(--color-blue) 0 4px, transparent 4px 7px) left / 1.5px 100% no-repeat,
      repeating-linear-gradient(180deg, var(--color-blue) 0 4px, transparent 4px 7px) right / 1.5px 100% no-repeat,
      var(--background-primary);
  }

  /* An unlabelled column keeps the label's height, so every bar stands on the same line. */
  .decks-stats-col-label {
    min-height: 1.3em;
    font-size: var(--font-ui-smaller);
    line-height: 1.3;
    color: var(--text-muted);
    white-space: nowrap;
  }

  /* The end labels hang inward, so the chart's edge never clips them. */
  .decks-stats-chart-dense .decks-stats-col:first-child .decks-stats-col-label {
    align-self: flex-start;
  }

  .decks-stats-chart-dense .decks-stats-col:last-child .decks-stats-col-label {
    align-self: flex-end;
  }

  .decks-stats-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-stats-legend li {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .decks-stats-legend strong {
    color: var(--text-normal);
    font-weight: 600;
  }

  .decks-stats-trouble-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 4px 0;
    border-bottom: 1px solid var(--background-modifier-border);
    font-size: var(--font-ui-medium);
  }

  .decks-stats-trouble-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .decks-stats-trouble-front {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-stats-lapses {
    flex: none;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-red) 12%, transparent);
    color: var(--decks-stats-danger);
    font-size: var(--font-ui-smaller);
    font-weight: 600;
  }

  button.decks-stats-link {
    align-self: flex-start;
    height: auto;
    padding: 4px 0;
    border: none;
    background: none;
    box-shadow: none;
    color: var(--text-accent);
    font-size: var(--font-ui-medium);
    cursor: pointer;
  }

  button.decks-stats-link:hover {
    text-decoration: underline;
  }

  .decks-stats-habit {
    gap: 16px;
  }

  .decks-stats-wide .decks-stats-habit {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
  }

  .decks-stats-wide .decks-stats-habit > :global(.decks-heatmap) {
    flex: 2 1 520px;
  }

  .decks-stats-tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    flex: 1 1 320px;
  }

  .decks-stats-tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border-radius: var(--radius-m);
    background: var(--background-secondary);
  }

  .decks-stats-tile-value {
    font-size: var(--font-ui-large);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .decks-stats-tile-label {
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-stats-more {
    gap: 20px;
  }

  .decks-stats-more-row,
  .decks-stats-legacy {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
  }

  .decks-stats-wide .decks-stats-more-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .decks-stats-wide .decks-stats-legacy {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .decks-stats-more-part {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .decks-stats-more-title {
    font-weight: 600;
  }

  .decks-stats-legacy-chart {
    min-width: 0;
  }

  .decks-stats-legacy-chart :global(h3) {
    margin: 0 0 6px;
    font-size: var(--font-ui-medium);
    font-weight: 600;
  }

  .decks-stats-actions {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 -20px;
    padding: 12px 20px;
    border-top: 1px solid var(--background-modifier-border);
  }

  @media (max-width: 480px) {
    .decks-stats-root {
      padding: 12px 12px 0;
    }

    .decks-stats-scroll {
      margin-inline-end: -10px;
      padding-inline-end: 10px;
    }

    .decks-stats-actions {
      margin: 0 -12px;
      padding: 10px 12px;
    }

    .decks-stats-chips {
      flex-wrap: nowrap;
      overflow-x: auto;
    }

    .decks-stats-chip {
      flex: none;
    }

    .decks-stats-scope {
      max-width: none;
      width: 100%;
    }
  }

  /* A mouse widens the overlay scrollbar on hover, so the end side keeps the wide layout's 14px. */
  @media (max-width: 480px) and (hover: hover) {
    .decks-stats-root {
      padding-inline-end: 14px;
    }

    .decks-stats-scroll {
      margin-inline-end: -14px;
      padding-inline-end: 14px;
    }

    .decks-stats-actions {
      margin-inline-end: -14px;
      padding-inline-end: 14px;
    }
  }
</style>
