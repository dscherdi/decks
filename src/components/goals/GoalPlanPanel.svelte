<script lang="ts">
  import { setIcon } from "obsidian";
  import {
    anywayText,
    goalDate,
    I18n,
    levelShares,
    longToday,
    misfitText,
    PART_KINDS,
    paceText,
    planHeadline,
    shownMinutes,
    wayTexts,
    type DayCards,
    type GoalPlan,
    type GoalSearchState,
    type GoalStudy,
  } from "@decks/core";
  import GoalRoad from "./GoalRoad.svelte";

  /** What a goal's settings come to: today's part, the way to its date, and what would be known by then. */
  interface Props {
    /** Said instead of a plan. */
    message: string | null;
    study: GoalStudy | null;
    found: GoalSearchState;
    /** The settings have changed since the plan was worked out. */
    outdated: boolean;
    onTake: (plan: GoalPlan) => void;
    onLimit: (minutes: number) => void;
  }

  const { message, study, found, outdated, onTake, onLimit }: Props = $props();

  const t = I18n.t;
  const g = t.goals;
  const locale = I18n.code;
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const KIND_NAMES: Record<keyof DayCards, string> = { due: t.dashboard.due, fresh: t.dashboard.new, late: t.dashboard.late };

  const minutesText = (minutes: number): string => I18n.format(g.minutesToday, { minutes: number.format(shownMinutes(minutes)) });

  function icon(el: HTMLElement, name: string) {
    setIcon(el, name);
  }
</script>

{#snippet warning(title: string, text: string | null)}
  <div class="decks-goal-warning">
    <span class="decks-goal-warning-icon" use:icon={"info"}></span>
    <div class="decks-goal-text">
      <strong>{title}</strong>
      {#if text}<span class="decks-goal-small">{text}</span>{/if}
    </div>
  </div>
{/snippet}

{#snippet todayPart(plan: GoalPlan)}
  {@const part = plan.today}
  {@const cards = part ? part.due + part.fresh + part.late : 0}
  <div class="decks-goal-block">
    <div class="decks-goal-line">
      <span class="decks-goal-small">{I18n.t.statistics.today}</span>
      <span>{part === null ? g.dayOff : cards === 0 ? g.doneToday : minutesText(part.minutes)}</span>
    </div>
    {#if part && cards > 0}
      <span class="decks-goal-share" aria-hidden="true">
        {#each PART_KINDS as kind (kind)}
          {#if part[kind] > 0}<i class={`decks-goal-part-${kind}`} style:--decks-share={part[kind]}></i>{/if}
        {/each}
      </span>
      <span class="decks-goal-key">
        {#each PART_KINDS as kind (kind)}
          <span><i class={`decks-goal-part-${kind}`}></i><strong>{number.format(part[kind])}</strong>{KIND_NAMES[kind]}</span>
        {/each}
      </span>
    {/if}
  </div>
{/snippet}

{#snippet known(plan: GoalPlan, title: string)}
  {@const shares = levelShares(plan, t)}
  {#if shares.length > 0}
    <div class="decks-goal-block">
      <div class="decks-goal-line">
        <span class="decks-goal-small">{I18n.format(title, { date: goalDate(plan.terms.targetDate, locale, study?.today) })}</span>
        <span>{I18n.format(g.remembered, { percent: percent.format(plan.cards > 0 ? plan.remembered / plan.cards : 0) })}</span>
      </div>
      <span class="decks-goal-share" aria-hidden="true">
        {#each shares as share (share.level)}
          {#if share.percent > 0}<i class={`decks-goal-level-${share.level}`} style:--decks-share={share.percent}></i>{/if}
        {/each}
      </span>
      <span class="decks-goal-key">
        {#each shares as share (share.level)}
          <span><i class={`decks-goal-level-${share.level}`}></i>{share.name}<strong>{percent.format(share.percent / 100)}</strong></span>
        {/each}
      </span>
    </div>
  {/if}
{/snippet}

<section class="decks-goal-plan" aria-label={g.plan} aria-live="polite" aria-busy={outdated}>
  {#if message}
    <p class="decks-goal-small">{message}</p>
  {:else if !study || !found.solved}
    <p class="decks-goal-small">{g.working}</p>
  {:else}
    {@const { plan, fits } = found.solved}
    {@const today = study.today}
    <div class="decks-goal-found" class:decks-goal-outdated={outdated}>
      {#if plan.terms.level !== null && !plan.reached}
        {@render warning(I18n.format(g.levelFar, { minutes: number.format(plan.terms.minutes ?? 0) }), null)}
        {@render todayPart(plan)}
      {:else if plan.terms.level !== null && plan.load.length === 0}
        <p class="decks-goal-headline">{I18n.format(g.levelThere, { share: percent.format(plan.levelShare) })}</p>
      {:else if !fits}
        {@const misfit = misfitText(plan, today, g, locale)}
        {@const ways = found.ways ? wayTexts(found.ways, today, g, locale) : null}
        {@render warning(misfit.title, misfit.text)}
        {#if ways === null}
          <p class="decks-goal-small">{g.working}</p>
        {:else if ways.length > 0}
          <div class="decks-goal-ways" role="group" aria-label={g.whatWorks}>
            <span class="decks-goal-small">{g.whatWorks}</span>
            {#each ways as way (way.title)}
              <button type="button" class="decks-goal-way" onclick={() => onTake(way.plan)}>
                <span class="decks-goal-text"><strong>{way.title}</strong><span class="decks-goal-small">{way.note}</span></span>
                <span class="decks-goal-chevron" use:icon={"chevron-right"}></span>
              </button>
            {/each}
          </div>
        {/if}
        {@render known(plan, g.onDateAsIs)}
        <p class="decks-goal-small">{anywayText(plan, g)}</p>
      {:else}
        {@const headline = planHeadline(plan, today, g, locale)}
        {@const long = longToday(plan, study)}
        <div>
          <p class="decks-goal-headline">{headline.title}</p>
          <p class="decks-goal-load">{headline.load}</p>
        </div>
        {#if long}
          {@const why = [
            long.late === null ? null : I18n.format(g.lateToday, { count: long.late }),
            long.longest === null ? null : I18n.format(g.longestBefore, { minutes: number.format(shownMinutes(long.longest)) }),
          ].filter((line) => line !== null)}
          <div class="decks-goal-block">
            {@render warning(I18n.format(g.longToday, { minutes: number.format(shownMinutes(long.minutes)) }), why.join(" ") || null)}
            <button type="button" class="decks-goal-use" onclick={() => onLimit(long.use)}>{I18n.format(g.useLimit, { minutes: number.format(long.use) })}</button>
          </div>
        {:else}
          {@render todayPart(plan)}
        {/if}
        <GoalRoad {plan} {today} legend={long !== null || plan.today === null} />
        {@render known(plan, g.onDate)}
        <p class="decks-goal-small">{plan.terms.level !== null ? g.daily : paceText(study, g, locale)}</p>
      {/if}
    </div>
  {/if}
</section>
