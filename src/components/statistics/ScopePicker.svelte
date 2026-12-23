<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Platform, setIcon } from "obsidian";
  import {
    I18n,
    findScope,
    scopeDisplayName,
    scopeLocation,
    scopePickerGroups,
    scopePickerPath,
    scopeSize,
    type ScopeKind,
    type ScopeNode,
    type ScopeRow,
  } from "@decks/core";
  import { fill } from "./format";

  interface Props {
    tree: ScopeNode | null;
    scope: string;
    recent: readonly string[];
    holdEscape?: (onEscape: () => void) => () => void;
    /** Offers single decks, folders, tags and packages only, never all decks. */
    parts?: boolean;
    /** Names the choice at the top of the list. */
    heading?: string;
    /** Said under the list. */
    note?: string;
    /** Opens the list right away, for a choice still to be made. */
    startOpen?: boolean;
    onPick: (scope: string) => void;
  }

  const { tree, scope, recent, holdEscape, parts = false, heading: top, note, startOpen = false, onPick }: Props = $props();

  const t = I18n.t;
  const s = t.statistics.screen;
  const ICONS: Record<ScopeKind, string> = {
    all: "layers",
    section: "folder",
    folder: "folder",
    tag: "tag",
    package: "library",
    deck: "layers",
    custom: "list-filter",
  };

  let open = $state(false);
  let path = $state<string[]>([]);
  let query = $state("");
  let root = $state<HTMLElement | null>(null);
  let trigger = $state<HTMLElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);

  const chosen = $derived(tree ? (findScope(tree, scope) ?? (parts ? null : tree)) : null);
  const level = $derived(tree && path.length > 0 ? findScope(tree, path[path.length - 1]) : null);
  const searching = $derived(query.trim() !== "");
  const groups = $derived(tree ? scopePickerGroups(tree, { path, query, recent, parts }) : []);

  function iconOf(node: ScopeNode): string {
    if (node.scope === "section:tags") return "tag";
    if (node.scope === "section:directory") return "library";
    if (node.scope === "section:custom") return "list-filter";
    return ICONS[node.kind];
  }

  function count(node: ScopeNode): string {
    const size = scopeSize(node);
    return fill(size.unit === "cards" ? s.scopeCards : s.scopeDecks, { count: size.count });
  }

  function nameOf(row: ScopeRow): string {
    if (row.label === "everything") return fill(s.scopeEverything, { name: scopeDisplayName(row.node) });
    return row.label === "full" ? scopeDisplayName(row.node) : row.node.name;
  }

  function subOf(row: ScopeRow): string {
    if (row.label !== "everything") return row.location;
    return `${fill(s.scopeDecks, { count: row.node.deckIds.length })} · ${fill(s.scopeCards, { count: row.node.cards })}`;
  }

  function groupTitle(key: string, rows: number): string {
    if (key === "matches") return rows > 0 ? fill(s.scopeMatches, { count: rows }) : s.scopeNoMatches;
    if (key === "recent") return s.scopeRecent;
    if (key === "inside") return s.scopeInside;
    return "";
  }

  const title = $derived(searching || !level ? (top ?? s.scopeTitle) : scopeDisplayName(level));
  const crumbs = $derived.by(() => {
    if (searching || !tree || path.length === 0) return "";
    const section = findScope(tree, path[0]);
    const first = top ?? tree.name;
    return path.length > 1 && section ? `${first} › ${section.name}` : first;
  });

  function show(): void {
    if (!tree) return;
    path = scopePickerPath(tree, scope);
    query = "";
    open = true;
    void tick().then(() => {
      if (!Platform.isMobile) search?.focus();
    });
  }

  onMount(() => {
    if (startOpen) show();
  });

  function hide(): void {
    open = false;
    query = "";
  }

  function choose(row: ScopeRow): void {
    if (row.opens) {
      path = [...path, row.node.scope];
      root?.querySelector<HTMLElement>(".decks-scope-list")?.scrollTo({ top: 0 });
      return;
    }
    hide();
    onPick(row.node.scope);
  }

  function back(): void {
    path = path.slice(0, -1);
  }

  function escape(): void {
    if (searching) query = "";
    else hide();
  }

  // While open, Escape clears the search or closes the popover rather than the whole dialog.
  $effect(() => {
    if (!open) return;
    const doc = root?.doc ?? document;
    const away = (event: PointerEvent): void => {
      if (root && event.target instanceof Node && !root.contains(event.target)) hide();
    };
    const release = holdEscape?.(escape);
    doc.addEventListener("pointerdown", away, true);
    return () => {
      release?.();
      doc.removeEventListener("pointerdown", away, true);
    };
  });

  const PANEL_GAP = 4;
  const PANEL_HEIGHT = 480;

  /** Lays the list over the dialog, on the side of the button with more room, so the dialog keeps its size. */
  function float(panel: HTMLElement) {
    if (!parts) return;
    const win = panel.win;
    const place = (): void => {
      if (!trigger) return;
      const box = trigger.getBoundingClientRect();
      const below = win.innerHeight - box.bottom - 2 * PANEL_GAP;
      const above = box.top - 2 * PANEL_GAP;
      const up = below < PANEL_HEIGHT && above > below;
      const rtl = win.getComputedStyle(panel).direction === "rtl";
      panel.setCssProps({
        "--decks-panel-top": up ? "auto" : `${box.bottom + PANEL_GAP}px`,
        "--decks-panel-bottom": up ? `${win.innerHeight - box.top + PANEL_GAP}px` : "auto",
        "--decks-panel-end": `${rtl ? box.left : win.innerWidth - box.right}px`,
        "--decks-panel-room": `${Math.min(PANEL_HEIGHT, up ? above : below)}px`,
      });
    };
    place();
    win.addEventListener("resize", place);
    win.addEventListener("scroll", place, true);
    return {
      destroy() {
        win.removeEventListener("resize", place);
        win.removeEventListener("scroll", place, true);
      },
    };
  }

  function icon(node: HTMLElement, name: string) {
    setIcon(node, name);
    return {
      update(next: string) {
        node.empty();
        setIcon(node, next);
      },
    };
  }
</script>

<div class="decks-scope" bind:this={root}>
  <button
    type="button"
    class="decks-scope-trigger"
    bind:this={trigger}
    aria-haspopup="dialog"
    aria-expanded={open}
    aria-label={top ?? t.statistics.scope}
    disabled={!tree}
    onclick={() => (open ? hide() : show())}
  >
    <span class="decks-scope-icon" use:icon={chosen ? iconOf(chosen) : parts ? "search" : "layers"}></span>
    <span class="decks-scope-text">
      <span class="decks-scope-name"><bdi>{chosen ? scopeDisplayName(chosen) : parts ? s.scopeSearch : t.statistics.allDecks}</bdi></span>
      {#if !parts && tree && chosen && chosen.kind !== "tag" && scopeLocation(tree, chosen.scope) !== ""}
        <span class="decks-scope-sub"><bdi>{scopeLocation(tree, chosen.scope)}</bdi></span>
      {/if}
    </span>
    {#if chosen && !parts}
      <span class="decks-scope-meta">{count(chosen)}</span>
    {/if}
    <span class="decks-scope-icon" use:icon={"chevron-down"}></span>
  </button>

  {#if open && tree}
    <div class="decks-scope-panel" class:decks-scope-panel-float={parts} use:float role="dialog" aria-label={top ?? s.scopeTitle}>
      <div class="decks-scope-head">
        {#if level && !searching}
          <button type="button" class="decks-scope-back clickable-icon" aria-label={s.scopeBack} onclick={back}>
            <span class="decks-scope-icon" use:icon={"chevron-left"}></span>
          </button>
        {/if}
        <div class="decks-scope-heading">
          <span class="decks-scope-title"><bdi>{title}</bdi></span>
          {#if crumbs}<span class="decks-scope-crumbs">{crumbs}</span>{/if}
        </div>
      </div>
      <label class="decks-scope-search">
        <span class="decks-scope-icon" use:icon={"search"}></span>
        <input type="search" bind:this={search} bind:value={query} placeholder={s.scopeSearch} />
      </label>
      <div class="decks-scope-list">
        {#each groups as group (group.key)}
          {@const heading = groupTitle(group.key, group.rows.length)}
          {#if heading}<div class="decks-scope-group">{heading}</div>{/if}
          {#each group.rows as r (r.key)}
            {@const on = r.node.scope === scope}
            <button
              type="button"
              class="decks-scope-row"
              class:decks-scope-row-on={on}
              aria-current={on ? "true" : undefined}
              onclick={() => choose(r)}
            >
              <span class="decks-scope-icon decks-scope-muted" use:icon={iconOf(r.node)}></span>
              <span class="decks-scope-text">
                <span class="decks-scope-name" class:decks-scope-strong={r.strong}><bdi>{nameOf(r)}</bdi></span>
                {#if subOf(r)}<span class="decks-scope-sub"><bdi>{subOf(r)}</bdi></span>{/if}
              </span>
              {#if r.label !== "everything"}<span class="decks-scope-meta">{count(r.node)}</span>{/if}
              {#if r.opens}
                <span class="decks-scope-icon decks-scope-muted decks-scope-chevron" use:icon={"chevron-right"}></span>
              {:else}
                <span class="decks-scope-radio" class:decks-scope-radio-on={on} aria-hidden="true"></span>
              {/if}
            </button>
          {/each}
        {/each}
      </div>
      {#if note}<p class="decks-scope-note">{note}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .decks-scope {
    position: relative;
    min-width: 0;
  }

  .decks-scope-trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 36px;
    height: auto;
    padding: 4px 10px;
    text-align: start;
  }

  .decks-scope-text {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }

  .decks-scope-name,
  .decks-scope-sub {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .decks-scope-name {
    color: var(--text-normal);
  }

  .decks-scope-strong {
    font-weight: var(--font-semibold);
  }

  .decks-scope-sub,
  .decks-scope-crumbs {
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-scope-meta {
    flex: none;
    font-family: var(--font-monospace);
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-scope-icon {
    display: inline-flex;
    flex: none;
    --icon-size: 16px;
  }

  .decks-scope-muted {
    color: var(--text-muted);
  }

  .decks-scope-chevron:dir(rtl),
  .decks-scope-back:dir(rtl) .decks-scope-icon {
    transform: scaleX(-1);
  }

  .decks-scope-panel {
    position: absolute;
    inset-inline-start: 0;
    top: calc(100% + 4px);
    z-index: var(--layer-popover);
    display: flex;
    flex-direction: column;
    width: min(380px, calc(100vw - 32px));
    max-height: min(480px, 60vh);
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
    box-shadow: var(--shadow-s);
    overflow: hidden;
  }

  .decks-scope-panel-float {
    position: fixed;
    top: var(--decks-panel-top);
    bottom: var(--decks-panel-bottom);
    inset-inline: auto var(--decks-panel-end);
    max-height: var(--decks-panel-room);
  }

  .decks-scope-note {
    margin: 0;
    padding: 8px 12px 10px;
    border-top: 1px solid var(--background-modifier-border);
    font-size: var(--font-ui-smaller);
    line-height: 1.45;
    color: var(--text-muted);
  }

  .decks-scope-head {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 40px;
    padding: 6px 12px 2px;
  }

  .decks-scope-back {
    margin-inline-start: -6px;
  }

  .decks-scope-heading {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .decks-scope-title {
    font-weight: var(--font-semibold);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .decks-scope-search {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 6px 12px 8px;
    padding: 0 8px;
    border-radius: var(--input-radius);
    background: var(--background-modifier-form-field);
    border: var(--input-border-width) solid var(--background-modifier-border);
    color: var(--text-muted);
  }

  .decks-scope-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    padding-inline: 0;
  }

  .decks-scope-list {
    flex: 1;
    overflow-y: auto;
    padding-bottom: 4px;
  }

  .decks-scope-group {
    padding: 10px 12px 4px;
    font-size: var(--font-ui-smaller);
    font-weight: var(--font-semibold);
    color: var(--text-muted);
  }

  .decks-scope-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 40px;
    height: auto;
    padding: 4px 12px;
    border: 0;
    border-radius: 0;
    border-top: 1px solid var(--background-modifier-border);
    background: transparent;
    box-shadow: none;
    text-align: start;
    cursor: pointer;
  }

  .decks-scope-row:hover {
    background: var(--background-modifier-hover);
  }

  .decks-scope-row-on {
    background: var(--background-modifier-active-hover);
  }

  .decks-scope-row-on .decks-scope-name {
    color: var(--text-accent);
  }

  .decks-scope-radio {
    display: grid;
    place-items: center;
    flex: none;
    width: 16px;
    height: 16px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 2px solid var(--text-faint);
  }

  .decks-scope-radio-on {
    border-color: var(--interactive-accent);
  }

  .decks-scope-radio-on::after {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--interactive-accent);
  }
</style>
