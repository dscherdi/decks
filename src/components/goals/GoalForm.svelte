<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { setIcon } from "obsidian";
  import ScopePicker from "../statistics/ScopePicker.svelte";
  import GoalFill from "./GoalFill.svelte";
  import GoalPlanPanel from "./GoalPlanPanel.svelte";
  import {
    dateAfter,
    daysBetween,
    draftProblem,
    draftTerms,
    EVERY_WEEKDAY,
    fillRows,
    fillSummary,
    firstMinutes,
    goalCover,
    goalCoverText,
    goalDate,
    goalDayPlan,
    goalDraft,
    GOAL_LEVELS,
    GoalSearch,
    goalWeekday,
    goalWhen,
    I18n,
    leastMinutes,
    levelName,
    LEVEL_SHARES,
    MAX_GOAL_DAYS,
    minuteChoices,
    newGoalDraft,
    otherLimits,
    sameTerms,
    shownMinutes,
    StatisticsService,
    studyDayKey,
    weekdayNames,
    WEEK_FROM_MONDAY,
    withFill,
    type GoalCover,
    type GoalDayPlan,
    type GoalDraft,
    type GoalLevel,
    type GoalPlan,
    type GoalSearchState,
    type GoalStudy,
    type GoalTerms,
    type ScopeNode,
    type StudyGoal,
  } from "@decks/core";
  import type { IDatabaseService } from "../../database/DatabaseFactory";
  import type { DecksSettings } from "../../settings";

  interface Props {
    /** Everything a goal can cover. */
    scopes: ScopeNode;
    /** What the goal is for, or null while that is still to be picked. */
    cover: GoalCover | null;
    goalOf: (scope: string) => StudyGoal | null;
    db: IDatabaseService;
    settings: DecksSettings;
    holdEscape: (onEscape: () => void) => () => void;
    /** Says whether a goal is being changed or a new one set. */
    onKind: (existing: boolean) => void;
    onSave: (scope: string, terms: GoalTerms, plan: GoalDayPlan | null) => void;
    onRemove: (scope: string) => void;
    onCancel: () => void;
  }

  const { scopes, cover: firstCover, goalOf, db, settings, holdEscape, onKind, onSave, onRemove, onCancel }: Props = $props();

  const t = I18n.t;
  const g = t.goals;
  const locale = I18n.code;
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const names = weekdayNames(locale);
  const LEVEL_NOTES: Record<GoalLevel, string> = { young: g.youngNote, mature: g.matureNote, strong: g.strongNote, mastered: g.masteredNote };

  const today = studyDayKey(new Date(), untrack(() => settings.review.nextDayStartsAt));
  const first = dateAfter(today, 1);
  const last = dateAfter(today, MAX_GOAL_DAYS);
  let cover = $state.raw<GoalCover | null>(untrack(() => firstCover));
  let existing = $state.raw<StudyGoal | null>(untrack(() => (firstCover ? goalOf(firstCover.scope) : null)));
  let draft = $state.raw<GoalDraft>(untrack(() => (existing ? goalDraft(existing, today) : newGoalDraft(today))));
  /** The days shown are the learner's own habit, not a choice they made. */
  let usual = $state(false);
  /** The limit was chosen here, so other decks keep it. */
  let limited = $state(untrack(() => existing !== null));
  let study = $state.raw<GoalStudy | null>(null);
  let loaded = $state(false);
  let filling = $state(false);
  let fillButton = $state<HTMLElement | null>(null);
  let found = $state.raw<GoalSearchState>({ solved: null, ways: null, others: null, failed: false });
  const search = new GoalSearch((state) => (found = state));

  const problem = $derived(draftProblem(today, draft));
  const terms = $derived(draftTerms(draft));
  const plan = $derived(found.solved?.plan ?? null);
  const current = $derived(plan !== null && sameTerms(plan.terms, terms));
  /** The plan asks for something nobody can do, or for nothing at all. */
  const idle = $derived(plan !== null && plan.terms.level !== null && (!plan.reached || plan.load.length === 0));
  const short = $derived(draft.by === "date" && current && found.solved?.fits === false);
  const savable = $derived(problem === null && study !== null && (draft.by === "date" || (current && !idle)));
  /** A level's date with other limits, unless it is reached already; those still being worked out keep their place. */
  const others = $derived(
    draft.by === "date" || terms.minutes === null || (current && plan?.load.length === 0)
      ? []
      : otherLimits(terms.minutes).map((minutes) => ({ minutes, found: found.others?.find((other) => other.minutes === minutes) ?? null }))
  );
  const message = $derived.by(() => {
    if (!cover) return g.pickDate;
    if (found.failed) return g.failed;
    if (loaded && !study) return g.noCards;
    return problem ? I18n.format(g[problem], { date: goalDate(last, locale, today) }) : null;
  });

  function change(next: Partial<GoalDraft>): void {
    draft = { ...draft, ...next };
  }

  onMount(() => {
    if (!existing) loadHabit().catch((error) => console.debug("Could not read the usual study days:", error));
    return () => search.stop();
  });

  async function loadHabit(): Promise<void> {
    const weekdays = await new StatisticsService(db, settings).getStudyWeekdays();
    if (weekdays.length === 0 || existing) return;
    change({ studyDays: weekdays });
    usual = true;
  }

  $effect(() => onKind(existing !== null));

  // A new goal keeps its date and days while it moves to other decks.
  $effect(() => {
    const picked = cover;
    untrack(() => void load(picked));
  });

  async function load(picked: GoalCover | null): Promise<void> {
    search.reset();
    study = null;
    loaded = false;
    if (!picked) return;
    const stillPicked = () => cover === picked;
    try {
      const toPlan = await new StatisticsService(db, settings).getGoalStudy(picked.deckIds);
      if (!stillPicked()) return;
      if (toPlan && !limited) change({ minutes: firstMinutes(toPlan) });
      study = toPlan;
    } catch (error) {
      if (!stillPicked()) return;
      console.error("Could not read the goal's cards:", error);
      search.fail();
    }
    loaded = true;
  }

  /** Moves a new goal to other decks, or opens the goal those have already. */
  function pick(scope: string): void {
    const next = goalCover(scopes, scope);
    if (!next || scope === cover?.scope) return;
    existing = goalOf(scope);
    if (existing) {
      draft = goalDraft(existing, today);
      limited = true;
      usual = false;
    } else {
      change({ cards: null });
    }
    cover = next;
  }

  $effect(() => {
    const now = study;
    const wanted = terms;
    if (!now) return;
    untrack(() => {
      if (problem === null) void search.solve(now, wanted);
      else search.stop();
    });
  });

  function toggle(day: number): void {
    usual = false;
    const { studyDays } = draft;
    change({ studyDays: EVERY_WEEKDAY.filter((other) => (other === day ? !studyDays.includes(day) : studyDays.includes(other))) });
  }

  function setLimit(minutes: number | null): void {
    limited = true;
    change({ minutes });
  }

  function take(offered: GoalPlan): void {
    const { level, targetDate, minutes, cards, fill } = offered.terms;
    limited = true;
    search.take(offered);
    change(level === null ? { date: targetDate, minutes, cards, fill } : { minutes });
  }

  function showFill(show: boolean): void {
    filling = show;
    if (!show) void tick().then(() => fillButton?.focus());
  }

  // Escape leaves the page about filling the days before it closes the window.
  $effect(() => (filling ? holdEscape(() => showFill(false)) : undefined));

  function save(): void {
    if (!cover) return;
    if (plan && current && study) onSave(cover.scope, plan.terms, goalDayPlan({ plan }, study.total));
    else onSave(cover.scope, terms, null);
  }

  function icon(el: HTMLElement, name: string) {
    setIcon(el, name);
  }
</script>

{#snippet segment(by: GoalDraft["by"], label: string)}
  <button type="button" class="decks-goal-segment" class:decks-goal-segment-on={draft.by === by} aria-pressed={draft.by === by} onclick={() => change({ by })}
    >{label}</button
  >
{/snippet}

<p class="decks-goal-sub">
  {study ? I18n.format(g.sub, { total: number.format(study.total), seen: number.format(study.seen) }) : "\u00a0"}
</p>

<div class="decks-goal-columns">
  <div class="decks-goal-settings" class:decks-goal-settings-fill={filling}>
    {#if filling && study}
      <GoalFill
        rows={fillRows(draft, study, plan, t, locale)}
        onSet={(key, value) => change({ fill: withFill(draft.fill, key, value) })}
        onBack={() => showFill(false)}
      />
    {:else}
      <div class="decks-goal-row decks-goal-covers">
        <span class="decks-goal-name">{g.covers}</span>
        {#if existing && cover}
          <span class="decks-goal-covered">
            <strong>{cover.name}</strong>
            <span class="decks-goal-small">{goalCoverText(cover, t, locale)}</span>
          </span>
        {:else}
          <div class="decks-goal-scope">
            <ScopePicker
              tree={scopes}
              scope={cover?.scope ?? ""}
              recent={settings.ui.statisticsRecentScopes}
              {holdEscape}
              parts
              heading={g.setFor}
              note={g.examNote}
              startOpen={cover === null}
              onPick={pick}
            />
          </div>
        {/if}
      </div>

      <div class="decks-goal-block">
        <span class="decks-goal-name">{g.overline}</span>
        <div class="decks-goal-segments" role="group" aria-label={g.overline}>
          {@render segment("date", g.byDate)}
          {@render segment("level", g.toLevel)}
        </div>
      </div>

      {#if draft.by === "date"}
        <label class="decks-goal-row">
          <span class="decks-goal-text">
            <span class="decks-goal-name">{g.date}</span>
            {#if problem === null}
              <span class="decks-goal-small"
                >{I18n.format(g.dateNote, {
                  weekday: goalWeekday(draft.date, locale),
                  when: goalWhen(daysBetween(today, draft.date), locale),
                })}</span
              >
            {/if}
          </span>
          <input
            type="date"
            class="decks-goal-date"
            min={first}
            max={last}
            value={draft.date}
            oninput={(event) => change({ date: event.currentTarget.value })}
          />
        </label>
      {:else}
        <label class="decks-goal-row">
          <span class="decks-goal-text">
            <span class="decks-goal-name">{g.level}</span>
            <span class="decks-goal-small">{LEVEL_NOTES[draft.level]}</span>
          </span>
          <select
            class="dropdown"
            value={draft.level}
            onchange={(event) => change({ level: GOAL_LEVELS[event.currentTarget.selectedIndex] ?? draft.level })}
          >
            {#each GOAL_LEVELS as level (level)}
              <option value={level}>{levelName(level, t)}</option>
            {/each}
          </select>
        </label>
        <label class="decks-goal-row">
          <span class="decks-goal-text">
            <span class="decks-goal-name">{g.levelShare}</span>
            <span class="decks-goal-small"
              >{I18n.format(g.levelNote, { share: percent.format(draft.levelShare), level: levelName(draft.level, t) })}</span
            >
          </span>
          <select
            class="dropdown"
            value={draft.levelShare}
            onchange={(event) => change({ levelShare: LEVEL_SHARES[event.currentTarget.selectedIndex] ?? draft.levelShare })}
          >
            {#each LEVEL_SHARES as share (share)}
              <option value={share}>{percent.format(share)}</option>
            {/each}
          </select>
        </label>
      {/if}

      <div class="decks-goal-block">
        <div class="decks-goal-line">
          <span class="decks-goal-name">{g.studyDays}</span>
          {#if usual}<span class="decks-goal-small">{g.usualDays}</span>{/if}
        </div>
        <div class="decks-goal-days" role="group" aria-label={g.studyDays}>
          {#each WEEK_FROM_MONDAY as weekday (weekday)}
            <button
              type="button"
              class="decks-goal-day"
              class:decks-goal-day-on={draft.studyDays.includes(weekday)}
              aria-pressed={draft.studyDays.includes(weekday)}
              aria-label={names[weekday].long}
              onclick={() => toggle(weekday)}>{names[weekday].short}</button
            >
          {/each}
        </div>
      </div>

      <div class="decks-goal-block">
        <label class="decks-goal-row">
          <span class="decks-goal-text">
            <span class="decks-goal-name">{g.atMost}</span>
            {#if study?.usualMinutes}
              <span class="decks-goal-small">{I18n.format(g.usualDay, { minutes: number.format(shownMinutes(study.usualMinutes)) })}</span>
            {/if}
          </span>
          <select
            class="dropdown"
            value={terms.minutes === null ? "" : String(terms.minutes)}
            onchange={(event) => setLimit(event.currentTarget.value === "" ? null : Number(event.currentTarget.value))}
          >
            {#if draft.by === "date"}<option value="">{g.noLimit}</option>{/if}
            {#each minuteChoices(terms.minutes, leastMinutes(plan)) as choice (choice)}
              <option value={String(choice)}>{I18n.format(g.minutesToday, { minutes: number.format(choice) })}</option>
            {/each}
          </select>
        </label>
        {#if others.length > 0 && study}
          <div class="decks-goal-others" role="group" aria-label={g.otherLimits}>
            {#each others as other (other.minutes)}
              {@const reached = other.found?.plan ?? null}
              <button type="button" class="decks-goal-other" disabled={reached === null} onclick={() => reached && take(reached)}>
                <span class="decks-goal-small">{I18n.format(g.minutesToday, { minutes: number.format(other.minutes) })}</span>
                <strong>{reached ? goalDate(reached.terms.targetDate, locale, today) : other.found ? "–" : "…"}</strong>
              </button>
            {/each}
          </div>
        {/if}
      </div>

      {#if draft.cards !== null && study}
        <div class="decks-goal-row">
          <span class="decks-goal-text">
            <span class="decks-goal-name">{g.cards}</span>
            <span class="decks-goal-small">{I18n.format(g.firstCards, { count: number.format(draft.cards), total: number.format(study.total) })}</span>
          </span>
          <button type="button" onclick={() => change({ cards: null })}>{g.allCards}</button>
        </div>
      {/if}

      <button type="button" class="decks-goal-filling" bind:this={fillButton} disabled={!study} onclick={() => showFill(true)}>
        <span class="decks-goal-chevron" use:icon={"sliders-horizontal"}></span>
        <span class="decks-goal-text">
          <span class="decks-goal-name">{g.filling}</span>
          <span class="decks-goal-small">{fillSummary(draft, study?.decks.length ?? cover?.deckIds.length ?? 1, g, locale)}</span>
        </span>
        <span class="decks-goal-chevron decks-goal-chevron-turns" use:icon={"chevron-right"}></span>
      </button>
    {/if}
  </div>

  <GoalPlanPanel {message} {study} {found} outdated={plan !== null && !current} onTake={take} onLimit={setLimit} />
</div>

<div class="decks-goal-footer">
  {#if existing && cover}
    <button type="button" class="decks-goal-remove" onclick={() => cover && onRemove(cover.scope)}>{g.remove}</button>
  {/if}
  <button type="button" onclick={onCancel}>{t.modals.confirm.cancel}</button>
  <button type="button" class:mod-cta={!short} disabled={!savable} onclick={save}>{short ? g.setAnyway : existing ? g.save : g.set}</button>
</div>
