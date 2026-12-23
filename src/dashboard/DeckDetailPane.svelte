<script lang="ts">
  import { goalText, I18n, levelName, readinessPercent, type TreeNode } from "@decks/core";
  import { setIcon } from "obsidian";
  import type { DeckDetail } from "./types";
  import MasteryRing from "./MasteryRing.svelte";

  interface Props {
    onStudy: (node: TreeNode) => void;
    onCram: (node: TreeNode) => void;
    onBrowse: (node: TreeNode) => void;
    onStatistics: (node: TreeNode) => void;
    onOpenNote: (node: TreeNode) => void;
    /** Opens one review session's own options for the deck or group. */
    onOptions: (node: TreeNode) => void;
    /** Sets the row's goal, or changes the one it has. */
    onGoal: (node: TreeNode) => void;
  }

  const { onStudy, onCram, onBrowse, onStatistics, onOpenNote, onOptions, onGoal }: Props = $props();

  const t = I18n.t;
  const d = t.dashboard;
  const g = t.goals;
  const RING = 2 * Math.PI * 23;
  const percent = new Intl.NumberFormat(I18n.code, { style: "percent" });

  let detail = $state.raw<DeckDetail | null>(null);

  export function show(next: DeckDetail | null): void {
    detail = next;
  }

  // Today's bar is today's own cards; the late ones have their own bar before it.
  const days = $derived.by(() => {
    const current = detail;
    if (!current?.forecast) return [];
    return current.forecast.map((count, day) => (day === 0 ? Math.max(0, count - current.late) : count));
  });
  const daysPeak = $derived(Math.max(1, ...days));
  const lateCut = $derived(detail !== null && days.some((count) => count > 0) && detail.late > daysPeak * 2);
  const peak = $derived(lateCut ? daysPeak : Math.max(daysPeak, detail?.late ?? 0));
  const canOptions = $derived(detail !== null && !detail.exam && !detail.node.customDeck && detail.node.kind !== "section");

  function icon(el: HTMLElement, name: string): void {
    setIcon(el, name);
  }
  const ringPercent = $derived(
    detail?.exam ? readinessPercent(detail.exam.readiness) : (detail?.mastery?.percent ?? 0)
  );
</script>

<aside class="decks-dash-detail" aria-label={detail?.node.name ?? d.pick}>
  {#if !detail}
    <p class="decks-dash-detail-empty">{d.pick}</p>
  {:else}
    {@const node = detail.node}
    <div class="decks-dash-detail-head">
      {#if detail.crumbs.length > 0}
        <span class="decks-dash-crumbs">{detail.crumbs.join(" › ")} ›</span>
      {/if}
      <div class="decks-dash-detail-name">{node.name}</div>
      {#if detail.cardCount !== null}
        <span class="decks-dash-muted">
          {[I18n.format(d.cardCount, { count: detail.cardCount }), detail.profileName].filter(Boolean).join(" · ")}
        </span>
      {/if}
    </div>

    {#if !detail.exam}
      <p class="decks-dash-detail-load">
        {#if detail.due + detail.late + detail.fresh === 0}
          {d.nothing}
        {:else}
          {#if detail.late > 0}
            <span class="decks-dash-late"
              ><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg
              >{detail.late} {d.late}</span
            >
            ·
          {/if}
          {#if detail.late === 0 || detail.due > 0}
            <span class="decks-dash-due">{detail.due} {d.due}</span>
            ·
          {/if}
          <span class="decks-dash-new">{detail.fresh} {d.new}</span>
          · ~{I18n.format(d.shortMinutes, { minutes: detail.minutes })}
        {/if}
      </p>
      {#if detail.late > 0}
        <p class="decks-dash-muted decks-dash-late-line">{I18n.format(d.lateLine, { count: detail.late })}</p>
      {/if}
    {/if}

    {#if detail.exam || detail.mastery}
      <div class="decks-dash-ring-row">
        {#if detail.exam}
          <svg class="decks-dash-ring" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
            <circle class="decks-dash-ring-track" cx="28" cy="28" r="23" fill="none" stroke-width="5"></circle>
            <circle
              class="decks-dash-ring-fill decks-dash-ring-exam"
              cx="28"
              cy="28"
              r="23"
              fill="none"
              stroke-width="5"
              stroke-dasharray="{(ringPercent / 100) * RING} {RING}"
              transform="rotate(-90 28 28)"
            ></circle>
            <text x="28" y="32" text-anchor="middle" class="decks-dash-ring-text">{ringPercent}%</text>
          </svg>
        {:else if detail.mastery}
          <MasteryRing levels={detail.mastery.levels} size={56} />
        {/if}
        <div class="decks-dash-ring-text-col">
          {#if detail.exam}
            {@const exam = detail.exam}
            <span class="decks-dash-muted">
              {I18n.format(t.exam.readinessLabel, {
                percent: ringPercent,
                secure: exam.readiness.secure,
                correct: exam.readiness.correct,
                missed: exam.readiness.missed,
                untried: exam.readiness.untried,
              })}
            </span>
            {#if exam.attempts[0]}
              <strong class:decks-dash-failed={!exam.attempts[0].passed}>
                {Math.round(exam.attempts[0].scorePct)}% {exam.attempts[0].passed ? "✓" : "✗"}
              </strong>
            {:else}
              <span class="decks-dash-muted">{t.exam.noAttempts}</span>
            {/if}
          {:else if detail.mastery}
            <strong>{I18n.format(d.masteryPercent, { percent: detail.mastery.percent })}</strong>
            <span class="decks-dash-muted">
              {t.statistics.cardCountsMature} {detail.mastery.mature} · {t.statistics.screen.levelStrong} {detail.mastery.strong} · {t.statistics.screen.levelMastered} {detail.mastery.mastered}
            </span>
          {/if}
        </div>
      </div>
    {/if}

    {#if detail.forecast && !detail.exam}
      <div class="decks-dash-forecast">
        <span class="decks-dash-overline">{d.next14}</span>
        <div class="decks-dash-forecast-bars" aria-hidden="true">
          {#if detail.late > 0}
            <span
              class="decks-dash-bar decks-dash-bar-late"
              class:decks-dash-bar-cut={lateCut}
              style:--decks-bar={lateCut ? 1 : Math.max(0.06, detail.late / peak)}
            ></span>
          {/if}
          {#each days as count, day (day)}
            <span
              class="decks-dash-bar"
              class:decks-dash-bar-today={day === 0}
              class:decks-dash-bar-empty={count === 0}
              style:--decks-bar={Math.max(0.06, count / peak)}
            ></span>
          {/each}
        </div>
      </div>
    {/if}

    {#if detail.goal || detail.canGoal}
      {@const entry = detail.goal}
      <div class="decks-dash-detail-goal">
        <div class="decks-dash-goal-line">
          <span class="decks-dash-overline">{g.overline}</span>
          <button type="button" class="decks-dash-link" onclick={() => onGoal(node)}>
            {!entry ? g.row : entry.day !== "passed" ? g.edit : entry.goal.level === null ? g.newDate : g.newGoal}
          </button>
        </div>
        {#if entry}
          {@const text = goalText(entry, detail.today, t, I18n.code)}
          {@const passed = entry.day === "passed"}
          {@const { level } = entry.goal}
          {@const onLevel = entry.cards > 0 ? entry.onLevel / entry.cards : 0}
          <span>{passed ? text.by : `${level === null ? text.date : text.by} · ${text.when}`}</span>
          <span class="decks-dash-goal-bar" aria-hidden="true"
            ><i class="decks-dash-goal-seen" style:--decks-bar={entry.cards > 0 ? entry.seen / entry.cards : 0}></i
            >{#if !passed}<i style:--decks-bar={level === null ? (entry.kept ?? 0) : onLevel}></i>{/if}</span
          >
          {#if passed}
            <span class="decks-dash-muted">{text.line}</span>
          {:else}
            <dl class="decks-dash-goal-legend">
              <div>
                <dt><i aria-hidden="true"></i>{level === null ? g.keptThen : levelName(level, t)}</dt>
                <dd>{level === null ? (text.kept ?? "…") : percent.format(onLevel)}</dd>
              </div>
              <div>
                <dt><i class="decks-dash-goal-seen" aria-hidden="true"></i>{g.seenLabel}</dt>
                <dd>{text.seen}</dd>
              </div>
            </dl>
            {#if text.change || text.news}
              <span class="decks-dash-muted">{text.change?.title ?? text.news}</span>
            {:else if text.onTrack}
              <span class="decks-dash-goal-track"><span class="decks-goals-icon" use:icon={"check"}></span>{text.onTrack}</span>
            {/if}
          {/if}
        {/if}
      </div>
    {/if}

    <div class="decks-dash-primary-row">
      <button type="button" class="mod-cta decks-dash-primary" onclick={() => onStudy(node)}>
        {detail.exam ? t.exam.startExam : t.deckList.review}
      </button>
      {#if canOptions}
        <button
          type="button"
          class="decks-dash-options"
          disabled={detail.due + detail.late + detail.fresh === 0}
          aria-label={t.sessionOptions.open}
          title={t.sessionOptions.open}
          onclick={() => onOptions(node)}
          use:icon={"sliders-horizontal"}
        ></button>
      {/if}
    </div>
    <div class="decks-dash-actions">
      {#if detail.canCram}
        <button type="button" onclick={() => onCram(node)}>{t.deckList.cram}</button>
      {/if}
      <button type="button" onclick={() => onBrowse(node)}>{t.deckList.browse}</button>
      <button type="button" onclick={() => onStatistics(node)}>{t.statistics.title}</button>
    </div>
    {#if detail.canOpenNote}
      <button type="button" class="decks-dash-link" onclick={() => onOpenNote(node)}>{t.deckList.openSourceFile}</button>
    {/if}
  {/if}
</aside>
