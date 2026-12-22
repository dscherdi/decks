<script lang="ts">
  import { goalText, I18n, type GoalEntry } from "@decks/core";
  import { setIcon } from "obsidian";

  interface Props {
    onStudy: (entry: GoalEntry) => void;
    onEdit: (entry: GoalEntry) => void;
    onRemove: (entry: GoalEntry) => void;
  }

  const { onStudy, onEdit, onRemove }: Props = $props();

  const d = I18n.t.dashboard;
  const g = I18n.t.goals;
  const number = new Intl.NumberFormat(I18n.code);

  let goals = $state.raw<readonly GoalEntry[]>([]);
  let today = $state("");

  export function setGoals(entries: readonly GoalEntry[], day: string): void {
    goals = entries;
    today = day;
  }

  function icon(el: HTMLElement, name: string): void {
    setIcon(el, name);
  }
</script>

{#each goals as entry (entry.goal.scope)}
  {@const text = goalText(entry, today, g, I18n.code)}
  {@const passed = entry.day === "passed"}
  {@const total = number.format(entry.cards)}
  <section class="decks-dash-next decks-dash-goal" aria-label={`${g.overline}: ${text.title}`}>
    <div class="decks-dash-next-text">
      <span class="decks-dash-overline">{g.overline}</span>
      <button type="button" class="decks-dash-goal-title" title={g.edit} onclick={() => onEdit(entry)}><span>{text.title}</span></button>
      <span class="decks-dash-next-counts">
        {#if passed}
          {entry.seen >= entry.cards ? I18n.format(g.overAll, { total }) : I18n.format(g.overSeen, { seen: number.format(entry.seen), total })}
        {:else if entry.day === "open"}
          {#if entry.late > 0}
            <span class="decks-dash-late"
              ><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg
              >{number.format(entry.late)} {d.late}</span
            >
            {#if entry.newLeft + entry.due > 0}·{/if}
          {/if}
          {#if entry.newLeft > 0}
            <span class="decks-dash-new">{number.format(entry.newLeft)} {d.new}</span>
            {#if entry.due > 0}·{/if}
          {/if}
          {#if entry.due > 0}<span class="decks-dash-due">{number.format(entry.due)} {d.due}</span>{/if}
          {#if text.time}· {text.time}{/if}
        {:else}
          <strong class="decks-dash-goal-state">
            {#if entry.day === "done"}<span class="decks-dash-goal-icon" aria-hidden="true" use:icon={"check"}></span>{g.doneToday}{:else}{g.dayOff}{/if}
          </strong>
          {#if text.next}· {text.next}{/if}
        {/if}
      </span>
    </div>
    <div class="decks-dash-goal-progress">
      <div class="decks-dash-goal-line">
        {#if !passed && !text.news}
          <strong class="decks-dash-goal-state"><span class="decks-dash-goal-icon" aria-hidden="true" use:icon={"check"}></span>{g.onTrack}</strong>
        {/if}
        <span class="decks-dash-muted">{text.when}</span>
      </div>
      <span class="decks-dash-goal-bar" role="img" aria-label={text.seen}
        ><i style:--decks-bar={entry.cards > 0 ? entry.seen / entry.cards : 0}></i></span
      >
      {#if !passed}<span class="decks-dash-muted">{text.seen}</span>{/if}
    </div>
    {#if entry.day === "open"}
      <button type="button" class="decks-dash-goal-study" onclick={() => onStudy(entry)}>{g.studyToday}</button>
    {/if}
    {#if passed || text.news}
      <div class="decks-dash-goal-news">
        <p>{text.news ?? I18n.format(g.overNote, { decks: entry.deckIds.length })}</p>
        {#if passed}
          <button type="button" onclick={() => onEdit(entry)}>{g.newDate}</button>
          <button type="button" onclick={() => onRemove(entry)}>{g.remove}</button>
        {:else if entry.status === "tooLittleTime"}
          <button type="button" onclick={() => onEdit(entry)}>{g.change}</button>
        {/if}
      </div>
    {/if}
  </section>
{/each}
