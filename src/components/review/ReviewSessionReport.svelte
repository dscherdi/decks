<script lang="ts">
  import { I18n, formatSegments, type RatingLabel, type SessionReport } from "@decks/core";
  import type { Flashcard } from "../../database/types";
  import { titleText } from "../../utils/title-text";

  export let report: SessionReport;
  /** Cards still due when the round ended; 0 hides "Another round" for review. */
  export let stillDue = 0;
  export let roundMinutes = 0;
  export let busy = false;
  export let onAnotherRound: () => void;
  export let onCram: () => void;
  export let onClose: () => void;
  export let onOpenCard: (card: Flashcard) => void;
  export let renderTitle: (source: string, el: HTMLElement) => void;

  const r = I18n.t.review;
  const t = r.report;
  const MISSED_SHOWN = 3;

  type Action = { label: string; hint: string; run: () => void };

  const locale = I18n.code;
  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: "percent" });

  function duration(ms: number): string {
    const s = ms / 1000;
    if (s < 100) {
      return new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "second",
        unitDisplay: "short",
        maximumFractionDigits: s < 10 ? 1 : 0,
      }).format(s);
    }
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "minute",
      unitDisplay: "short",
      maximumFractionDigits: 1,
    }).format(s / 60);
  }

  function clock(ms: number): string {
    const total = Math.round(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = (total % 60).toString().padStart(2, "0");
    return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${s}` : `${m}:${s}`;
  }

  $: cram = report.kind === "cram";
  $: offerRound = cram || (report.kind === "time-up" && stillDue > 0);
  $: title = cram ? t.cramComplete : report.kind === "time-up" ? t.timeUp : t.complete;
  $: summary = cram
    ? [
        ...formatSegments(t.drilled, { count: report.cards, time: clock(report.elapsedMs), answers: report.answers }, locale),
        { text: " ", value: false },
        ...(report.againAnswers > 0
          ? formatSegments(t.cramAgain, { times: report.againAnswers, count: report.missed.length }, locale)
          : formatSegments(t.nothingToAgain, {}, locale)),
      ]
    : [
        ...formatSegments(t.reviewed, { count: report.cards, time: clock(report.elapsedMs) }, locale),
        { text: " ", value: false },
        ...(report.missed.length > 0
          ? formatSegments(t.wentToAgain, { count: report.missed.length }, locale)
          : formatSegments(t.nothingToAgain, {}, locale)),
      ];
  $: stats = cram
    ? [
        { value: percent.format(report.accuracy / 100), label: t.answeredGood },
        { value: decimal.format(report.cards > 0 ? report.answers / report.cards : 0), label: t.answersPerCard },
        { value: duration(report.answers > 0 ? report.elapsedMs / report.answers : 0), label: t.perAnswer },
      ]
    : [
        { value: percent.format(report.accuracy / 100), label: t.correct },
        { value: `${report.newCards} · ${report.reviewCards}`, label: t.newReview },
        { value: duration(report.cards > 0 ? report.elapsedMs / report.cards : 0), label: t.perCard },
      ];
  $: ratingKeys = (cram ? ["again", "good"] : ["again", "hard", "good", "easy"]) as RatingLabel[];
  $: ratings = ratingKeys.map((key) => ({ key, label: r[key], count: report.ratings[key] }));
  $: barLabel = ratings.map((rating) => `${rating.label} ${rating.count}`).join(", ");
  $: missedShown = report.missed.slice(0, MISSED_SHOWN);
  $: missedMore = report.missed.length - missedShown.length;
  $: next = cram
    ? t.cramNoSchedule
    : stillDue > 0
      ? I18n.format(t.stillDue, { count: stillDue })
      : t.nothingDue;
  $: roundTime = new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" }).format(roundMinutes);
  $: anotherRound = {
    label: t.anotherRound,
    hint: cram
      ? I18n.format(t.cramHint, { count: report.cards })
      : I18n.format(t.roundHint, { count: stillDue, time: roundTime }),
    run: onAnotherRound,
  } satisfies Action;
  $: close = { label: r.close, hint: "", run: onClose } satisfies Action;
  $: primary = offerRound ? anotherRound : close;
  $: secondary = offerRound ? close : { label: t.cramTheseCards, hint: "", run: onCram };

  /** Space and Enter run the main button, as Space reveals during review. */
  export function runPrimary(): void {
    if (!busy) primary.run();
  }
</script>

<div class="decks-report">
  <section class="decks-report-card" aria-live="polite">
    <div class="decks-report-head">
      <span class="decks-report-mark" aria-hidden="true">
        {#if report.kind === "time-up"}
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15.5 14"></polyline></svg>
        {:else}
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="8 12.5 11 15.5 16 9.5"></polyline></svg>
        {/if}
      </span>
      <div class="decks-report-headline">
        <h2 class="decks-report-title">{title}</h2>
        <p class="decks-report-summary">
          {#each summary as part}{#if part.value}<strong>{part.text}</strong>{:else}{part.text}{/if}{/each}
        </p>
      </div>
    </div>

    <div class="decks-report-stats">
      {#each stats as stat}
        <div class="decks-report-stat">
          <span class="decks-report-stat-value">{stat.value}</span>
          <span class="decks-report-stat-label">{stat.label}</span>
        </div>
      {/each}
    </div>

    <div class="decks-report-ratings">
      <div class="decks-report-bar" role="img" aria-label={barLabel}>
        {#each ratings as rating}
          {#if rating.count > 0}
            <span class="decks-report-seg decks-report-{rating.key}" style:flex-grow={rating.count}></span>
          {/if}
        {/each}
      </div>
      <div class="decks-report-legend">
        {#each ratings as rating}
          <span class="decks-report-legend-item">
            <span class="decks-report-dot decks-report-{rating.key}"></span>{rating.label}
            <strong>{rating.count}</strong>
          </span>
        {/each}
      </div>
    </div>

    {#if missedShown.length > 0}
      <div class="decks-report-missed">
        <h3 class="decks-report-missed-title">{cram ? t.hardestTitle : t.missedTitle}</h3>
        <ul class="decks-report-missed-list">
          {#each missedShown as miss (miss.card.id)}
            <li class="decks-report-missed-row">
              <span
                class="decks-report-missed-front"
                use:titleText={{ text: miss.card.front, render: renderTitle }}
              ></span>
              <span class="decks-report-missed-count">{I18n.format(t.againTimes, { count: miss.again })}</span>
              <button
                type="button"
                class="decks-report-open clickable-icon"
                aria-label={r.openSource}
                title={r.openSource}
                on:click={() => onOpenCard(miss.card)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"></path><path d="M20 4l-9 9"></path><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"></path></svg>
              </button>
            </li>
          {/each}
        </ul>
        {#if missedMore > 0}
          <span class="decks-report-more">{I18n.format(t.more, { count: missedMore })}</span>
        {/if}
      </div>
    {/if}

    <p class="decks-report-next">{next}</p>
  </section>
</div>

<div class="decks-report-actions">
  <button type="button" class="decks-report-secondary" disabled={busy} on:click={secondary.run}>
    {secondary.label}
  </button>
  <button type="button" class="decks-report-primary mod-cta" disabled={busy} on:click={primary.run}>
    <span>{primary.label}</span>
    {#if primary.hint}<span class="decks-report-hint">{primary.hint}</span>{/if}
    <kbd class="decks-report-kbd">{r.spaceShortcut}</kbd>
  </button>
</div>

<style>
  .decks-report {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 16px var(--decks-review-gutter, 20px) 0;
  }

  .decks-report-card {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: var(--decks-review-column, 720px);
    margin: 0 auto;
    box-sizing: border-box;
    padding: 24px 28px;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 12px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
  }

  .decks-report-head {
    display: flex;
    align-items: flex-start;
    gap: 14px;
  }

  .decks-report-mark {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--interactive-accent);
    background: hsla(var(--interactive-accent-hsl), 0.14);
  }

  .decks-report-headline {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .decks-report-title {
    margin: 0;
    font-size: 1.25em;
    font-weight: 650;
    line-height: 1.3;
  }

  .decks-report-summary {
    margin: 0;
    color: var(--text-muted);
    line-height: 1.5;
  }

  .decks-report-summary strong,
  .decks-report-legend strong {
    color: var(--text-normal);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .decks-report-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .decks-report-stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--background-secondary);
  }

  .decks-report-stat-value {
    font-size: 1.5em;
    font-weight: 650;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
  }

  .decks-report-stat-label,
  .decks-report-legend,
  .decks-report-more,
  .decks-report-missed-title {
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-report-ratings {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .decks-report-bar {
    display: flex;
    gap: 2px;
    height: 10px;
    border-radius: 5px;
    overflow: hidden;
    background: var(--background-modifier-border);
  }

  .decks-report-seg {
    flex: 1 1 0;
  }

  .decks-report-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
  }

  .decks-report-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .decks-report-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .decks-report-again {
    background: #e74c3c;
  }

  .decks-report-hard {
    background: #f39c12;
  }

  .decks-report-good {
    background: #27ae60;
  }

  .decks-report-easy {
    background: #3498db;
  }

  .decks-report-missed {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .decks-report-missed-title {
    margin: 0;
    font-weight: 600;
  }

  .decks-report-missed-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--background-modifier-border);
    border-radius: 10px;
    overflow: hidden;
  }

  .decks-report-missed-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding-inline-start: 14px;
  }

  .decks-report-missed-row + .decks-report-missed-row {
    border-top: 1px solid var(--background-modifier-border);
  }

  .decks-report-missed-front {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .decks-report-missed-count {
    flex: none;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    color: var(--text-error);
    background: rgba(var(--color-red-rgb), 0.12);
  }

  .decks-report-open {
    flex: none;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
  }

  .decks-report-next {
    margin: 0;
    color: var(--text-muted);
  }

  .decks-report-actions {
    display: flex;
    gap: 12px;
    flex-shrink: 0;
    width: 100%;
    max-width: var(--decks-review-column, 720px);
    box-sizing: border-box;
    margin: 0 auto;
    padding: 16px var(--decks-review-gutter, 20px) 20px;
  }

  .decks-report-secondary,
  .decks-report-primary {
    min-height: 48px;
    border-radius: var(--radius-m);
    font-size: 15px;
    cursor: pointer;
  }

  .decks-report-secondary {
    flex: 0 1 auto;
    padding: 0 18px;
  }

  .decks-report-primary {
    flex: 1 1 auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 4px 10px;
    padding: 6px 20px;
    font-weight: 600;
  }

  .decks-report-hint {
    font-weight: 500;
    opacity: 0.85;
  }

  .decks-report-kbd {
    font-family: var(--font-monospace);
    font-size: var(--font-ui-smaller);
    padding: 1px 6px;
    border-radius: var(--radius-s);
    color: var(--text-normal);
    background: var(--background-primary);
  }

  @media (max-width: 480px) {
    .decks-report-card {
      padding: 20px 18px;
    }

    .decks-report-stats {
      gap: 8px;
    }

    .decks-report-stat {
      padding: 10px;
    }
  }
</style>
