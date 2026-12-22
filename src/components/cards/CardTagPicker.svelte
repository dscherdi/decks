<script lang="ts">
  import { onMount } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { cardTagState, I18n, normalizeCardTag, type CardTagChange, type Flashcard } from "@decks/core";

  /** Puts tags on the given cards or takes them off; their notes are never written. */
  interface Props {
    cards: Flashcard[];
    /** Every tag in the collection, the ones put on cards first. */
    tags: string[];
    onSave: (change: CardTagChange) => Promise<void>;
    onClose: () => void;
  }

  const { cards, tags, onSave, onClose }: Props = $props();

  const s = I18n.t.cardBrowser;

  let query = $state("");
  let saving = $state(false);
  let input = $state<HTMLInputElement>();
  let panel = $state<HTMLDivElement>();
  /** Tags typed here that no card has yet. */
  let created = $state<string[]>([]);
  /** What each touched tag should become for every card. */
  const wanted = new SvelteMap<string, boolean>();

  const typed = $derived(normalizeCardTag(query));
  const all = $derived([...created, ...tags]);
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    return q ? all.filter((tag) => tag.includes(typed ?? q)) : all;
  });
  const canCreate = $derived(typed !== null && !all.includes(typed));

  interface Row {
    tag: string;
    checked: boolean | "mixed";
    note: string;
    locked: boolean;
  }

  function rowFor(tag: string): Row {
    const { on, fixed } = cardTagState(cards, tag);
    const total = cards.length;
    const want = wanted.get(tag);
    const count = want === true ? total : want === false ? fixed : on;
    const locked = fixed === total;
    return {
      tag,
      checked: count === 0 ? false : count === total ? true : "mixed",
      note: locked ? s.inNote : count > 0 && count < total ? I18n.format(s.onSome, { count, total }) : "",
      locked,
    };
  }

  const rows = $derived(shown.map(rowFor));

  function create(): void {
    if (!typed) return;
    if (!all.includes(typed)) created = [typed, ...created];
    wanted.set(typed, true);
    query = "";
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Enter" && !event.isComposing && event.target === input) {
      event.preventDefault();
      if (query.trim()) create();
      else void save();
    }
  }

  async function save(): Promise<void> {
    if (saving) return;
    saving = true;
    const entries = [...wanted];
    await onSave({
      add: entries.filter(([, on]) => on).map(([tag]) => tag),
      remove: entries.filter(([, on]) => !on).map(([tag]) => tag),
    });
    saving = false;
  }

  onMount(() => {
    input?.focus();
    panel?.scrollIntoView({ block: "nearest" });
  });
</script>

<div
  bind:this={panel}
  class="decks-pop decks-pop-tags"
  role="dialog"
  tabindex="-1"
  aria-label={cards.length === 1 ? s.tagCard : I18n.format(s.tagCards, { count: cards.length })}
  onkeydown={onKey}
>
  <input
    bind:this={input}
    bind:value={query}
    type="text"
    class="decks-pop-search"
    autocapitalize="none"
    autocomplete="off"
    placeholder={s.findOrCreateTag}
    aria-label={s.findOrCreateTag}
  />
  <div class="decks-pop-list">
    {#if canCreate}
      <button type="button" class="decks-pop-row decks-pop-create" onclick={create}>
        + {I18n.format(s.createTag, { tag: `#${typed}` })}
      </button>
    {:else if query.trim() && !typed}
      <p class="decks-pop-hint">{s.invalidTag}</p>
    {/if}
    {#each rows as row (row.tag)}
      <label class="decks-pop-row" class:decks-pop-locked={row.locked}>
        <input
          type="checkbox"
          checked={row.checked === true}
          indeterminate={row.checked === "mixed"}
          disabled={row.locked}
          onchange={() => wanted.set(row.tag, row.checked !== true)}
        />
        <span class="decks-pop-label" dir="auto">#{row.tag}</span>
        {#if row.note}<span class="decks-pop-note">{row.note}</span>{/if}
      </label>
    {/each}
  </div>
  <p class="decks-pop-hint">{s.keptWithCards}</p>
  <div class="decks-pop-foot">
    <button type="button" class="mod-cta" disabled={saving || wanted.size === 0} onclick={save}>{s.saveTags}</button>
  </div>
</div>
