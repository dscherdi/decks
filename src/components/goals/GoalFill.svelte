<script lang="ts">
  import { onMount } from "svelte";
  import { setIcon } from "obsidian";
  import { I18n, type FillKey, type FillRow } from "@decks/core";

  /** How a goal's days are filled: how much of each kind of card a day, and in what order. */
  interface Props {
    rows: readonly FillRow[];
    onSet: (key: FillKey, value: string) => void;
    onBack: () => void;
  }

  const { rows, onSet, onBack }: Props = $props();

  const g = I18n.t.goals;
  const PARTS = [
    { part: "much", name: g.howMuch },
    { part: "order", name: g.inOrder },
  ] as const;
  let back = $state<HTMLElement | null>(null);

  onMount(() => back?.focus());

  function icon(el: HTMLElement, name: string) {
    setIcon(el, name);
  }
</script>

<button type="button" class="decks-goal-back" bind:this={back} onclick={onBack}><span use:icon={"chevron-left"}></span>{g.filling}</button>
<div class="decks-goal-fill">
  {#each PARTS as { part, name } (part)}
    <span class="decks-goal-overline">{name}</span>
    {#each rows.filter((row) => row.part === part) as row (row.key)}
      <label class="decks-goal-row" class:decks-goal-row-short={!row.note}>
        <span class="decks-goal-text">
          <span class="decks-goal-name">{row.name}</span>
          {#if row.note}<span class="decks-goal-small">{row.note}</span>{/if}
        </span>
        <select class="dropdown" value={row.value} onchange={(event) => onSet(row.key, event.currentTarget.value)}>
          {#each row.options as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
    {/each}
  {/each}
</div>
