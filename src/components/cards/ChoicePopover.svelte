<script lang="ts" generics="V extends string">
  import { onMount } from "svelte";

  /** A list to tick values in, with a search field when it is long. */
  interface Choice {
    value: V;
    label: string;
    count?: number;
  }
  interface Props {
    groups: { label?: string; items: Choice[] }[];
    chosen: readonly V[];
    label: string;
    searchLabel?: string;
    empty: string;
    /** One value at a time; a second press takes it off. */
    single?: boolean;
    onChange: (values: V[]) => void;
    onClose: () => void;
  }

  const { groups, chosen, label, searchLabel, empty, single = false, onChange, onClose }: Props = $props();

  let query = $state("");
  let box = $state<HTMLDivElement>();
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    return groups
      .map((group) => ({ ...group, items: q ? group.items.filter((item) => item.label.toLowerCase().includes(q)) : group.items }))
      .filter((group) => group.items.length > 0);
  });

  function toggle(value: V): void {
    const on = chosen.includes(value);
    if (single) onChange(on ? [] : [value]);
    else onChange(on ? chosen.filter((other) => other !== value) : [...chosen, value]);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  onMount(() => box?.querySelector("input")?.focus());
</script>

<div bind:this={box} class="decks-pop" role="dialog" tabindex="-1" aria-label={label} onkeydown={onKey}>
  {#if searchLabel}
    <input bind:value={query} type="text" class="decks-pop-search" placeholder={searchLabel} aria-label={searchLabel} />
  {/if}
  <div class="decks-pop-list">
    {#each shown as group (group.label ?? "")}
      {#if group.label}<div class="decks-pop-group">{group.label}</div>{/if}
      {#each group.items as item (item.value)}
        <label class="decks-pop-row">
          <input type="checkbox" checked={chosen.includes(item.value)} onchange={() => toggle(item.value)} />
          <span class="decks-pop-label" dir="auto">{item.label}</span>
          {#if item.count !== undefined}<span class="decks-pop-note">{item.count}</span>{/if}
        </label>
      {/each}
    {:else}
      <p class="decks-pop-hint">{empty}</p>
    {/each}
  </div>
</div>
