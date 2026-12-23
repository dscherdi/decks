<script lang="ts">
  import { goalShare, goalsToday, goalsTodayText, goalText, I18n, type GoalChangeAction, type GoalEntry, type ScopeKind } from "@decks/core";
  import { setIcon } from "obsidian";
  import GoalRing from "./GoalRing.svelte";
  import type { GoalActions } from "./types";

  /** The goals inside What's next: today's part of each, folded away to one line for all of them. */
  interface Props extends GoalActions {
    entries: readonly GoalEntry[];
    /** The study day shown, as `YYYY-MM-DD`. */
    today: string;
  }

  const { entries, today, folded: foldedAtFirst, onFold, onSet, onStudy, onEdit, onRemove, onAccept, onLonger, onWant }: Props = $props();

  /** Goals listed before the rest wait behind one line. */
  const FIRST = 3;
  const d = I18n.t.dashboard;
  const g = I18n.t.goals;
  const number = new Intl.NumberFormat(I18n.code);

  let folded = $state(foldedAtFirst());
  let all = $state(false);
  const shown = $derived(all ? entries : entries.slice(0, FIRST));
  const sum = $derived(goalsToday(entries));
  const summary = $derived(goalsTodayText(sum, entries, g, I18n.code));

  const changed = $derived(
    entries.flatMap((entry) => {
      const { aim, change } = goalText(entry, today, I18n.t, I18n.code);
      return change ? [{ entry, aim, change }] : [];
    })
  );

  function answer(entry: GoalEntry, action: GoalChangeAction): void {
    if (action === "longer") {
      onLonger(entry);
      return;
    }
    if (action !== "ways") onAccept(entry);
    if (action === "edit" || action === "ways") onEdit(entry);
  }

  $effect(() => {
    onWant(folded ? [] : shown.map((entry) => entry.goal.scope));
  });

  function toggleFold(): void {
    folded = !folded;
    onFold(folded);
  }

  function iconOf(kind: ScopeKind): string {
    return kind === "tag" ? "tag" : kind === "package" ? "package" : kind === "deck" ? "file-text" : "folder";
  }

  function icon(el: HTMLElement, name: string) {
    setIcon(el, name);
    return {
      update(next: string) {
        el.empty();
        setIcon(el, next);
      },
    };
  }
</script>

{#snippet late(entry: GoalEntry)}
  {#if entry.day === "open" && entry.late > 0}
    <span class="decks-dash-late"
      ><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg
      >{number.format(entry.late)} {d.late}</span
    >{" · "}
  {/if}
{/snippet}

{#if entries.length === 0}
  <button type="button" class="decks-goals-first" onclick={onSet}>
    <span class="decks-goals-icon decks-goals-accent" use:icon={"target"}></span>
    <span class="decks-goals-name">
      <strong>{g.row}</strong>
      <span class="decks-dash-muted">{g.pickDate}</span>
    </span>
    <span class="decks-goals-icon decks-goals-chevron" use:icon={"chevron-right"}></span>
  </button>
{:else}
  <section class="decks-goals" aria-label={g.goals}>
    <div class="decks-goals-head">
      <button type="button" class="decks-goals-fold decks-dash-overline" aria-expanded={!folded} onclick={toggleFold}>
        {g.goals}<span class="decks-goals-icon" class:decks-goals-chevron={folded} use:icon={folded ? "chevron-right" : "chevron-down"}></span>
      </button>
      {#if !folded}
        <button type="button" class="decks-dash-link decks-goals-set" onclick={onSet}
          ><span class="decks-goals-icon" use:icon={"plus"}></span>{g.row}</button
        >
      {:else if summary || changed.length > 0}
        <span class="decks-goals-sum">
          {changed.length > 0 ? g.changed : summary}
          <GoalRing share={sum.today > 0 ? sum.done / sum.today : entries.some((entry) => entry.day === "done") ? 1 : 0} size={22} />
        </span>
      {/if}
    </div>
    {#if !folded}
      {#if changed.length > 0}
        <div class="decks-goals-changes" role="group" aria-label={g.changed}>
          {#each changed as { entry, aim, change } (entry.goal.scope)}
            <div class="decks-goals-change">
              <span class="decks-dash-muted">{entry.name} · {aim}</span>
              <strong>{change.title}</strong>
              {#if change.text}<span class="decks-dash-muted">{change.text}</span>{/if}
              <div class="decks-goals-answers">
                {#each change.actions as { action, label } (action)}
                  <button type="button" onclick={() => answer(entry, action)}>{label}</button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
      {#each shown as entry (entry.goal.scope)}
        {@const text = goalText(entry, today, I18n.t, I18n.code)}
        {@const passed = entry.day === "passed"}
        <div class="decks-goals-row">
          <GoalRing share={goalShare(entry)} icon={iconOf(entry.kind)} />
          <button type="button" class="decks-goals-name" title={g.edit} onclick={() => onEdit(entry)}>
            <strong>{entry.name}</strong>
            {#if entry.course}<span class="decks-dash-muted">{entry.course}</span>{/if}
            {#if passed}
              <span class="decks-dash-muted">{text.line}</span>
            {:else}
              <span class="decks-dash-muted decks-goals-wide">{text.by} · {text.when}</span>
              <span class="decks-dash-muted decks-goals-narrow">{@render late(entry)}{text.line}</span>
            {/if}
          </button>
          {#if !passed}
            <span class="decks-goals-side decks-goals-wide">
              <span>{@render late(entry)}{text.today}{#if text.time}{" · "}{text.time}{/if}</span>
              <span class="decks-dash-muted">{text.sum}</span>
            </span>
          {/if}
          {#if text.action}
            <button
              type="button"
              class="decks-goals-go"
              aria-label={`${text.action}: ${entry.name}`}
              onclick={() => (passed ? onEdit(entry) : onStudy(entry))}>{text.action}</button
            >
          {:else}
            <span class="decks-goals-no-go decks-goals-wide"></span>
          {/if}
          {#if text.news || passed}
            <p class="decks-goals-news">
              {text.news ?? I18n.format(g.overNote, { decks: entry.deckIds.length })}
              {#if passed}
                <button type="button" class="decks-dash-link" onclick={() => onRemove(entry)}>{g.remove}</button>
              {:else if entry.status === "tooLittleTime"}
                <button type="button" class="decks-dash-link" onclick={() => onEdit(entry)}>{g.change}</button>
              {/if}
            </p>
          {/if}
        </div>
      {/each}
      {#if entries.length > FIRST}
        <button type="button" class="decks-goals-more" aria-expanded={all} onclick={() => (all = !all)}>
          {all ? g.fewer : I18n.format(g.more, { count: entries.length - FIRST })}
          <span class="decks-goals-icon" use:icon={all ? "chevron-up" : "chevron-down"}></span>
        </button>
      {/if}
    {/if}
  </section>
{/if}
