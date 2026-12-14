<script lang="ts">
  import { I18n, readinessPercent, type TreeNode } from "@decks/core";
  import type { DeckDetail } from "./types";
  import MasteryRing from "./MasteryRing.svelte";

  interface Props {
    onStudy: (node: TreeNode) => void;
    onCram: (node: TreeNode) => void;
    onBrowse: (node: TreeNode) => void;
    onStatistics: (node: TreeNode) => void;
    onOpenNote: (node: TreeNode) => void;
  }

  const { onStudy, onCram, onBrowse, onStatistics, onOpenNote }: Props = $props();

  const t = I18n.t;
  const d = t.dashboard;
  const RING = 2 * Math.PI * 23;

  let detail = $state.raw<DeckDetail | null>(null);

  export function show(next: DeckDetail | null): void {
    detail = next;
  }

  const peak = $derived(Math.max(1, ...(detail?.forecast ?? [])));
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
        {#if detail.due + detail.fresh === 0}
          {d.nothing}
        {:else}
          <span class="decks-dash-due">{detail.due} {d.due}</span>
          ·
          <span class="decks-dash-new">{detail.fresh} {d.new}</span>
          · ~{I18n.format(d.shortMinutes, { minutes: detail.minutes })}
        {/if}
      </p>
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
          {#each detail.forecast as count, day (day)}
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

    <button type="button" class="mod-cta decks-dash-primary" onclick={() => onStudy(node)}>
      {detail.exam ? t.exam.startExam : t.deckList.review}
    </button>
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
