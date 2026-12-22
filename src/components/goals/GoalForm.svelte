<script lang="ts">
  import { onMount, untrack } from "svelte";
  import {
    ASSUMED_SECONDS,
    dateAfter,
    daysBetween,
    EVERY_WEEKDAY,
    formatSegments,
    goalDate,
    goalLoadText,
    GoalSearch,
    goalWeekday,
    goalWhen,
    hasStudyDay,
    I18n,
    MAX_GOAL_DAYS,
    minuteChoices,
    sameTerms,
    shownMinutes,
    StatisticsService,
    studyDayKey,
    weekBars,
    weekdayNames,
    WEEK_FROM_MONDAY,
    type GoalPlan,
    type GoalSearchState,
    type GoalStudy,
    type GoalTerms,
    type SolvedGoal,
  } from "@decks/core";
  import type { IDatabaseService } from "../../database/DatabaseFactory";
  import type { DecksSettings } from "../../settings";
  import type { GoalTarget } from "./GoalModal";

  interface Props {
    target: GoalTarget;
    db: IDatabaseService;
    settings: DecksSettings;
    onSave: (terms: GoalTerms, solved: SolvedGoal | null) => void;
    onRemove: () => void;
    onCancel: () => void;
  }

  const { target, db, settings, onSave, onRemove, onCancel }: Props = $props();

  /** A new goal starts a month ahead, so a plan shows before anything is picked. */
  const FIRST_DAYS = 30;
  /** Bars get thinner gaps when the weeks are many. */
  const MANY_WEEKS = 16;

  const t = I18n.t;
  const g = t.goals;
  const locale = I18n.code;
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const names = weekdayNames(locale);

  const today = studyDayKey(new Date(), untrack(() => settings.review.nextDayStartsAt));
  const first = dateAfter(today, 1);
  const last = dateAfter(today, MAX_GOAL_DAYS);
  const existing = untrack(() => target.goal);

  let date = $state(existing && existing.targetDate >= first ? existing.targetDate : dateAfter(today, FIRST_DAYS));
  let days = $state.raw<readonly number[]>(existing?.studyDays ?? EVERY_WEEKDAY);
  let minutes = $state<number | null>(existing?.minutes ?? null);
  let cards = $state<number | null>(existing?.cards ?? null);
  /** The days shown are the learner's own habit, not a choice they made. */
  let usual = $state(false);
  let study = $state.raw<GoalStudy | null>(null);
  let loaded = $state(false);
  let found = $state.raw<GoalSearchState>({ solved: null, ways: null, failed: false });
  const search = new GoalSearch((state) => (found = state));

  const dated = $derived(date >= first && date <= last);
  const valid = $derived(dated && hasStudyDay(today, date, days));
  const terms = $derived<GoalTerms>({ targetDate: date, studyDays: days, minutes, cards });
  const solved = $derived(found.solved);
  const short = $derived(valid && solved !== null && !solved.fits);

  onMount(() => {
    void load();
    return () => search.stop();
  });

  async function load(): Promise<void> {
    const stats = new StatisticsService(db, settings);
    try {
      const [weekdays, toPlan] = await Promise.all([existing ? [] : stats.getStudyWeekdays(), stats.getGoalStudy(target.deckIds)]);
      if (weekdays.length > 0) {
        days = weekdays;
        usual = true;
      }
      study = toPlan;
    } catch (error) {
      console.error("Could not read the goal's cards:", error);
      search.fail();
    }
    loaded = true;
  }

  $effect(() => {
    const now = study;
    const wanted = terms;
    if (!now) return;
    untrack(() => {
      if (valid) void search.solve(now, wanted);
      else search.stop();
    });
  });

  function toggle(day: number): void {
    usual = false;
    days = EVERY_WEEKDAY.filter((other) => (other === day ? !days.includes(day) : days.includes(other)));
  }

  function take(plan: GoalPlan): void {
    search.take(plan);
    date = plan.terms.targetDate;
    minutes = plan.terms.minutes;
    cards = plan.terms.cards;
  }

  const day = (value: string): string => goalDate(value, locale);
  const share = (plan: GoalPlan): string => percent.format(plan.cards > 0 ? plan.remembered / plan.cards : 0);
  const bars = $derived(solved ? weekBars(solved.plan.weeks) : []);
  const weekMinutes = (weeks: GoalPlan["weeks"], index: number): string =>
    number.format(shownMinutes(weeks[index].newMinutes + weeks[index].reviewMinutes));
  const saveLabel = $derived(short ? g.setAnyway : existing ? g.save : g.set);
</script>

{#snippet strong(template: string, params: Record<string, string | number>, marked: string[])}
  {#each formatSegments(template, params, locale) as part, i (i)}{#if part.name && marked.includes(part.name)}<strong>{part.text}</strong>{:else}{part.text}{/if}{/each}
{/snippet}

{#snippet way(title: string, note: string, action: string, plan: GoalPlan)}
  <div class="decks-goal-way">
    <span class="decks-goal-text">
      <span class="decks-goal-name">{title}</span>
      <span class="decks-goal-small">{note}</span>
    </span>
    <button type="button" class="decks-goal-use" onclick={() => take(plan)}>{action}</button>
  </div>
{/snippet}

<div class="decks-goal-body">
  <div class="decks-goal-intro">
    <span class="decks-goal-small">{study ? I18n.format(g.sub, { total: study.total, seen: number.format(study.seen) }) : "\u00a0"}</span>
    <span class="decks-goal-small">{g.note}</span>
  </div>

  <div class="decks-goal-rows">
    <label class="decks-goal-row">
      <span class="decks-goal-text">
        <span class="decks-goal-name">{g.date}</span>
        {#if dated}
          <span class="decks-goal-small"
            >{I18n.format(g.dateNote, { weekday: goalWeekday(date, locale), when: goalWhen(daysBetween(today, date), locale) })}</span
          >
        {/if}
      </span>
      <input type="date" class="decks-goal-date" min={first} max={last} bind:value={date} />
    </label>
    <div class="decks-goal-row decks-goal-days-row">
      <span class="decks-goal-text">
        <span class="decks-goal-name">{g.studyDays}</span>
        {#if usual}<span class="decks-goal-small">{g.usualDays}</span>{/if}
      </span>
      <div class="decks-goal-days" role="group" aria-label={g.studyDays}>
        {#each WEEK_FROM_MONDAY as weekday (weekday)}
          <button
            type="button"
            class="decks-goal-day"
            class:decks-goal-day-on={days.includes(weekday)}
            aria-pressed={days.includes(weekday)}
            aria-label={names[weekday].long}
            onclick={() => toggle(weekday)}><span>{names[weekday].short}</span></button
          >
        {/each}
      </div>
    </div>
    <label class="decks-goal-row">
      <span class="decks-goal-text">
        <span class="decks-goal-name">{g.time}</span>
        <span class="decks-goal-small">{g.timeNote}</span>
      </span>
      <select class="dropdown" bind:value={minutes}>
        <option value={null}>{g.noLimit}</option>
        {#each minuteChoices(minutes) as choice (choice)}
          <option value={choice}>{I18n.format(g.aboutMinutes, { minutes: number.format(choice) })}</option>
        {/each}
      </select>
    </label>
    {#if cards !== null && study}
      <div class="decks-goal-row">
        <span class="decks-goal-text">
          <span class="decks-goal-name">{g.cards}</span>
          <span class="decks-goal-small">{I18n.format(g.firstCards, { count: number.format(cards), total: number.format(study.total) })}</span>
        </span>
        <button type="button" onclick={() => (cards = null)}>{g.allCards}</button>
      </div>
    {/if}
  </div>

  <div class="decks-goal-plan" aria-live="polite">
    {#if found.failed}
      <p class="decks-goal-small">{g.failed}</p>
    {:else if loaded && !study}
      <p class="decks-goal-small">{g.noCards}</p>
    {:else if !valid}
      <p class="decks-goal-small">{g.noDays}</p>
    {:else if !solved || !study}
      <p class="decks-goal-small">{g.working}</p>
    {:else if !solved.fits}
      {@const plan = solved.plan}
      {@const ways = found.ways}
      <strong class="decks-goal-headline">{I18n.format(g.tooLittle, { total: number.format(plan.cards) })}</strong>
      <p>
        {@render strong(
          g.tooLittleText,
          { date: day(date), seen: number.format(plan.seen), total: number.format(plan.cards), perDay: number.format(plan.newPerDay), percent: share(plan) },
          ["seen", "percent"]
        )}
      </p>
      {#if !ways}
        <p class="decks-goal-small">{g.working}</p>
      {:else if ways.moreTime || ways.laterDate || ways.fewerCards}
        <div class="decks-goal-ways" role="group" aria-label={g.makeItFit}>
          {#if ways.moreTime}
            {@const more = ways.moreTime}
            {@render way(
              I18n.format(g.moreTime, { minutes: number.format(more.terms.minutes ?? 0) }),
              I18n.format(g.moreTimeNote, { perDay: number.format(more.newPerDay), busy: number.format(shownMinutes(more.busiestMinutes)) }),
              g.useTime,
              more
            )}
          {/if}
          {#if ways.laterDate}
            {@const later = ways.laterDate}
            {@render way(
              I18n.format(g.laterDate, { date: day(later.terms.targetDate) }),
              I18n.format(g.laterDateNote, { perDay: number.format(later.newPerDay), minutes: number.format(shownMinutes(later.averageMinutes)) }),
              g.useDate,
              later
            )}
          {/if}
          {#if ways.fewerCards}
            {@const fewer = ways.fewerCards}
            {@render way(
              I18n.format(g.fewerCards, { count: number.format(fewer.cards) }),
              I18n.format(g.fewerCardsNote, { percent: share(fewer), date: day(date) }),
              I18n.format(g.useCards, { count: number.format(fewer.cards) }),
              fewer
            )}
          {/if}
        </div>
      {/if}
    {:else}
      {@const plan = solved.plan}
      <div class="decks-goal-result">
        <div class="decks-goal-facts">
          <strong class="decks-goal-headline">{plan.newPerDay > 0 ? I18n.format(g.perDay, { count: plan.newPerDay }) : g.onlyReviews}</strong>
          <p>{goalLoadText(plan, g, locale)}</p>
          <p>
            {plan.lastNewDate
              ? I18n.format(g.allSeenBy, { total: number.format(plan.cards), date: day(plan.lastNewDate) })
              : I18n.format(g.allSeen, { total: number.format(plan.cards) })}
          </p>
          <p>{@render strong(g.remember, { date: day(date), percent: share(plan) }, ["percent"])}</p>
          <p class="decks-goal-small">
            {study.secondsPerReview === null
              ? I18n.format(g.assumedPace, { seconds: number.format(ASSUMED_SECONDS) })
              : I18n.format(g.ownPace, { seconds: number.format(Math.max(1, Math.round(plan.secondsPerCard))) })}
          </p>
        </div>
        {#if bars.length > 1}
          <div class="decks-goal-weeks">
            <span class="decks-goal-small">{g.weeks}</span>
            <div class="decks-goal-chart" class:decks-goal-chart-dense={bars.length > MANY_WEEKS} aria-hidden="true">
              {#each bars as bar, i (i)}
                <span class="decks-goal-week">
                  {#if bar.fresh > 0}<i class="decks-goal-week-new" style:--decks-bar={bar.fresh / 100}></i>{/if}
                  <i class="decks-goal-week-review" style:--decks-bar={bar.review / 100}></i>
                </span>
              {/each}
            </div>
            <div class="decks-goal-ends">
              <span>{I18n.format(g.thisWeek, { minutes: weekMinutes(plan.weeks, 0) })}</span>
              <span>{I18n.format(g.finalWeek, { minutes: weekMinutes(plan.weeks, plan.weeks.length - 1) })}</span>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<div class="decks-goal-footer">
  {#if existing}
    <button type="button" class="decks-goal-remove" onclick={onRemove}>{g.remove}</button>
  {/if}
  <button type="button" onclick={onCancel}>{t.modals.confirm.cancel}</button>
  <button
    type="button"
    class:mod-cta={!short}
    disabled={!valid || !study}
    onclick={() => onSave(terms, solved && sameTerms(solved.plan.terms, terms) ? solved : null)}>{saveLabel}</button
  >
</div>
