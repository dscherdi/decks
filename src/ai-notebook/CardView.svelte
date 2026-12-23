<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { Menu } from "obsidian";
  import {
    I18n,
    setLabel,
    sourceTitle,
    type AiNotebookSource,
    type StudioSet,
  } from "@decks/core";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import CardFlags from "./CardFlags.svelte";
  import WrongNote from "./WrongNote.svelte";
  import {
    icon,
    isCloze,
    markdownAction,
    plainLine,
    type RenderMarkdown,
  } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    rowId: string;
    renderMarkdown: RenderMarkdown;
    onClose: () => void;
    onOpenPage: (source: AiNotebookSource, page: number) => void;
    onChange: (row: StagedRow, n: number, total: number) => void;
  }

  const {
    nb,
    set,
    rowId,
    renderMarkdown,
    onClose,
    onOpenPage,
    onChange,
  }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));

  // Fixed when the view opens, so skipping a card does not move it out from under you.
  const order = untrack(() => nb.orderedRows(set).map((r) => r.id));
  /** The cards that wait for a decision when the view opens, gone through in order from "Compare". */
  const toCheck = untrack(() => {
    const ids = new Set(
      nb
        .liveRows(set)
        .filter((r) => nb.undecided(r))
        .map((r) => r.id)
    );
    return order.filter((id) => ids.has(id));
  });
  const checkingThrough = untrack(() => toCheck.includes(rowId));
  let current = $state(untrack(() => rowId));
  let editing = $state(false);
  let front = $state("");
  let back = $state("");
  let root = $state<HTMLElement | null>(null);

  const byId = $derived(new Map(nb.session.rows.map((r) => [r.id, r])));
  const childrenOf = $derived.by(() => {
    const out = new Map<string, string[]>();
    for (const r of nb.session.rows)
      if (r.parentId)
        out.set(r.parentId, [...(out.get(r.parentId) ?? []), r.id]);
    return out;
  });

  /** A card a fix replaced reads as its replacements. */
  function resolve(id: string): string[] {
    const row = byId.get(id);
    if (!row) return [];
    const kids = childrenOf.get(id);
    if (!row.keep && !row.saved && kids && kids.length > 0)
      return kids.flatMap(resolve);
    return [id];
  }

  const ids = $derived(order.flatMap(resolve));
  const shownId = $derived(
    ids.includes(current) ? current : (resolve(current)[0] ?? ids[0])
  );
  const row = $derived(shownId ? byId.get(shownId) : undefined);
  const index = $derived(shownId ? ids.indexOf(shownId) : -1);
  const total = $derived(ids.length);
  const source = $derived(row ? nb.sourceOf(row) : undefined);
  const check = $derived(
    row && row.cardType === "mcq" ? nb.session.checkOf(row) : null
  );
  const mcq = $derived(check?.valid ? (check.mcq?.options ?? null) : null);
  const scenario = $derived(check?.valid ? (check.scenario ?? null) : null);
  /** The scenario question on show; each scenario opens on its first. */
  let picked = $state<{ id: string; n: number } | null>(null);
  const questionAt = $derived(
    scenario && picked && picked.id === shownId
      ? Math.min(picked.n, scenario.questions.length - 1)
      : 0
  );
  const question = $derived(scenario ? scenario.questions[questionAt] : null);
  const position = $derived(
    I18n.format(scenario ? t.scenarioNumber : t.cardNumber, {
      n: index + 1,
      total,
    })
  );
  const typeLabel = $derived(
    scenario
      ? t.scenarioLabel
      : row?.cardType === "mcq"
        ? t.typeMcq
        : row && isCloze(row.card.front)
          ? t.typeCloze
          : t.typeBasic
  );
  const stateLabel = $derived(
    row?.saved ? g.savedBadge : row?.keep ? t.cardKept : t.skipped
  );
  const flagged = $derived(
    row ? nb.needsLook(row) || Boolean(row.parentId && !row.saved) : false
  );

  const undecided = $derived(row ? nb.undecided(row) : false);
  const wording = $derived(
    row && !nb.findingFor(row) ? nb.wordingFor(row) : null
  );
  /** The card stands above what the checks said about it. */
  const noted = $derived(row ? undecided || nb.worthFor(row) !== null : false);
  const suggestion = $derived(row ? nb.suggestionFor(row) : null);
  const newFront = $derived(
    Boolean(row && suggestion && suggestion.front !== row.card.front)
  );
  const checkAt = $derived(undecided && row ? toCheck.indexOf(row.id) + 1 : 0);
  const subtitle = $derived(
    checkAt > 0
      ? `${setLabel(set)} · ${I18n.format(t.check.ofToCheck, { n: checkAt, total: toCheck.length })}`
      : setLabel(set)
  );

  $effect(() => {
    if (!row && ids.length === 0) onClose();
  });

  /** After a decision: the next card to check, then the ones passed over, then back to the list. */
  async function decide(how: "suggested" | "keep" | "skip"): Promise<void> {
    if (!row) return;
    if (how === "suggested") await nb.useSuggestion(row);
    else if (how === "keep") nb.keepAsIs(row.id);
    else nb.setKeep(row.id, false);
    if (!checkingThrough) return;
    const at = toCheck.indexOf(current) + 1;
    const next = [...toCheck.slice(at), ...toCheck.slice(0, at)].find((id) => {
      const other = byId.get(id);
      return other !== undefined && nb.undecided(other);
    });
    if (next) current = next;
    else onClose();
  }

  onMount(() => {
    root?.focus();
  });

  function rtl(): boolean {
    return root ? getComputedStyle(root).direction === "rtl" : false;
  }

  function go(step: number): void {
    if (editing || index < 0) return;
    const next = ids[index + step];
    if (next) current = next;
  }

  function startEdit(): void {
    if (!row || row.saved) return;
    front = row.card.front;
    back = row.card.back;
    editing = true;
  }

  function saveEdit(): void {
    if (row && front.trim()) nb.edit(row, front, back);
    editing = false;
    root?.focus();
  }

  function cancelEdit(): void {
    editing = false;
    root?.focus();
  }

  function openMenu(anchor: HTMLElement): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item.setTitle(t.editText).setIcon("pencil").onClick(startEdit)
    );
    const box = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: box.left, y: box.bottom + 4 });
  }

  function keydown(event: KeyboardEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("textarea, input")) {
      if (event.key === "Escape") cancelEdit();
      return;
    }
    if (event.key === "Escape") onClose();
    else if (event.key === "ArrowRight") go(rtl() ? -1 : 1);
    else if (event.key === "ArrowLeft") go(rtl() ? 1 : -1);
    else return;
    event.preventDefault();
  }
</script>

{#snippet place(row: StagedRow)}
  {#if source && row.card.page}
    {@const page = row.card.page}
    <button
      class="decks-nb-cardview-source"
      type="button"
      onclick={() => onOpenPage(source, page)}
    >
      <span use:icon={source.kind === "pdf" ? "file-text" : "file"}></span>
      <span class="decks-nb-cardview-source-text" dir="auto"
        >{sourceTitle(source)} · {I18n.format(g.reader.selectionPage, {
          page,
        })}</span
      >
    </button>
  {:else}
    <span class="decks-nb-cardview-source-none"></span>
  {/if}
{/snippet}

<div
  class="decks-nb-cardview"
  role="dialog"
  aria-modal="true"
  aria-label={position}
  tabindex="-1"
  bind:this={root}
  onkeydown={keydown}
>
  <div class="decks-nb-cardview-col" class:decks-nb-cardview-editing={editing}>
    <header class="decks-nb-cardview-head">
      <button
        class="decks-nb-round"
        type="button"
        aria-label={t.close}
        onclick={onClose}><span use:icon={"x"}></span></button
      >
      <div class="decks-nb-cardview-title">
        <span class="decks-nb-cardview-n">{position}</span>
        <span class="decks-nb-meta" dir="auto">{subtitle}</span>
      </div>
      {#if row && !row.saved && !undecided}
        <button
          class="decks-nb-btn decks-nb-btn-text decks-nb-cardview-keep"
          type="button"
          disabled={editing}
          onclick={() => nb.setKeep(row.id, !row.keep)}
        >
          <span use:icon={row.keep ? "x" : "check"}></span>
          {row.keep ? t.skip : t.keep}
        </button>
      {/if}
      <button
        class="decks-nb-round"
        type="button"
        aria-label={t.cardMenu}
        aria-haspopup="menu"
        disabled={!row || row.saved || editing}
        onclick={(e) => openMenu(e.currentTarget)}
        ><span use:icon={"more-horizontal"}></span></button
      >
    </header>
    <div class="decks-nb-cardview-progress" aria-hidden="true">
      <span style:width="{total > 0 ? ((index + 1) / total) * 100 : 0}%"
      ></span>
    </div>

    {#if row}
      <div
        class="decks-nb-cardview-main"
        class:decks-nb-cardview-main-wrong={noted && !editing}
      >
        <section
          class="decks-nb-cardview-card"
          class:decks-nb-cardview-off={!row.keep && !row.saved}
          aria-label={typeLabel}
        >
          {#if editing}
            <textarea
              class="decks-nb-cardview-edit decks-nb-cardview-edit-front"
              bind:value={front}
              rows="3"
              aria-label={t.front}
            ></textarea>
            <div class="decks-nb-cardview-rule" aria-hidden="true"></div>
            <textarea
              class="decks-nb-cardview-edit"
              bind:value={back}
              rows="6"
              aria-label={t.back}
            ></textarea>
          {:else if scenario && question}
            <details class="decks-nb-case" open>
              <summary dir="auto">{plainLine(row.card.front)}</summary>
              {#if scenario.shared}<div
                  class="decks-nb-case-text"
                  dir="auto"
                  use:md={scenario.shared}
                ></div>{/if}
            </details>
            {#if scenario.questions.length > 1}
              <div
                class="decks-nb-case-tabs"
                role="tablist"
                aria-label={t.scenarioQuestions}
              >
                {#each scenario.questions as _, i (i)}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={i === questionAt}
                    aria-label={I18n.format(t.questionTab, { n: i + 1 })}
                    onclick={() => (picked = { id: row.id, n: i })}
                  >
                    {i === questionAt
                      ? I18n.format(t.questionTab, { n: i + 1 })
                      : i + 1}
                  </button>
                {/each}
              </div>
            {/if}
            <div
              class="decks-nb-cardview-front decks-nb-case-stem"
              dir="auto"
              use:md={question.stem}
            ></div>
            <div
              class="decks-nb-cardview-rule decks-nb-case-rule"
              aria-hidden="true"
            ></div>
            <ul class="decks-nb-cardview-options">
              {#each question.options as option, i (i)}
                <li class:decks-nb-cardview-right={option.correct}>
                  <span use:icon={option.correct ? "check" : "minus"}></span>
                  <span dir="auto" use:md={option.text}></span>
                </li>
              {/each}
            </ul>
            {#if question.explanation}
              <div class="decks-nb-case-why">
                <span class="decks-nb-case-why-label">{t.whyLabel}</span>
                <div dir="auto" use:md={question.explanation}></div>
              </div>
            {/if}
          {:else}
            <div
              class="decks-nb-cardview-front"
              dir="auto"
              use:md={row.card.front}
            ></div>
            <div class="decks-nb-cardview-rule" aria-hidden="true"></div>
            {#if mcq}
              <ul class="decks-nb-cardview-options">
                {#each mcq as option, i (i)}
                  <li class:decks-nb-cardview-right={option.correct}>
                    <span use:icon={option.correct ? "check" : "minus"}></span>
                    <span dir="auto" use:md={option.text}></span>
                  </li>
                {/each}
              </ul>
            {:else}
              <div
                class="decks-nb-cardview-back"
                dir="auto"
                use:md={row.card.back}
              ></div>
            {/if}
          {/if}
          {#if flagged && !editing && !noted}
            <div class="decks-nb-cardview-flags"><CardFlags {nb} {row} /></div>
          {/if}
          {#if !noted || editing}
            <div class="decks-nb-cardview-meta">
              <span>{typeLabel}</span>
              <span class="decks-nb-cardview-sep" aria-hidden="true"></span>
              <span>{stateLabel}</span>
            </div>
          {/if}
        </section>
        {#if noted && !editing}
          <WrongNote {nb} {row} {renderMarkdown} {onOpenPage} />
        {/if}
        {#if wording && row.card.page && !editing && checkingThrough}
          <div class="decks-nb-cardview-place">{@render place(row)}</div>
        {/if}
      </div>

      {#if !undecided || editing || !checkingThrough}
        <div class="decks-nb-cardview-nav">
          <button
            class="decks-nb-round decks-nb-cardview-step"
            type="button"
            aria-label={t.previousCard}
            disabled={index <= 0 || editing}
            onclick={() => go(-1)}
            ><span class="decks-nb-flip" use:icon={"chevron-left"}></span></button
          >
          {@render place(row)}
          {#if !row.saved}
            <button
              class="decks-nb-btn decks-nb-btn-wash decks-nb-cardview-change"
              type="button"
              aria-label={t.changeInChat}
              disabled={editing}
              onclick={() => onChange(row, index + 1, total)}
            >
              <span use:icon={"message-square"}></span>
              <span class="decks-nb-cardview-change-label">{t.changeInChat}</span>
            </button>
          {/if}
          <button
            class="decks-nb-round decks-nb-cardview-step"
            type="button"
            aria-label={t.nextCard}
            disabled={index >= total - 1 || editing}
            onclick={() => go(1)}
            ><span class="decks-nb-flip" use:icon={"chevron-right"}></span></button
          >
        </div>
      {/if}
    {/if}
    {#if nb.error}<p class="decks-nb-cardview-error">{nb.error}</p>{/if}

    {#if row && undecided && !editing}
      <footer class="decks-nb-cardview-decide">
        {#if suggestion}
          <button
            class="decks-nb-btn decks-nb-btn-primary"
            type="button"
            onclick={() => void decide("suggested")}
            >{wording
              ? t.check.useSuggestedQuestion
              : newFront
                ? t.check.useSuggestedCard
                : t.check.useSuggested}</button
          >
        {/if}
        <button
          class="decks-nb-btn"
          type="button"
          onclick={() => void decide("keep")}>{t.check.keepAsIs}</button
        >
        <button
          class="decks-nb-btn"
          type="button"
          onclick={() => void decide("skip")}>{t.skipCard}</button
        >
      </footer>
    {/if}
    {#if row && editing}
      <footer class="decks-nb-dockbar">
        <button
          class="decks-nb-btn decks-nb-dock-side"
          type="button"
          onclick={cancelEdit}>{t.cancel}</button
        >
        <button
          class="decks-nb-btn decks-nb-btn-primary decks-nb-dock-main"
          type="button"
          disabled={!front.trim()}
          onclick={saveEdit}>{t.saveText}</button
        >
      </footer>
    {/if}
  </div>
</div>

<style>
  .decks-nb-cardview {
    position: absolute;
    inset: 0;
    z-index: 16;
    background: var(--background-secondary);
    display: flex;
    justify-content: center;
    outline: none;
    container: decks-nb-cardview / inline-size;
  }

  .decks-nb-cardview-col {
    --decks-nb-edge: 16px;
    --decks-nb-dock-bg: var(--background-secondary);
    width: 100%;
    max-width: 600px;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 10px 16px var(--decks-nb-foot);
  }

  .decks-nb-cardview-editing {
    padding-bottom: 0;
  }

  .decks-nb-cardview-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
  }

  .decks-nb-cardview-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .decks-nb-cardview-title > span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-cardview-n {
    font-weight: 600;
  }

  .decks-nb-cardview-keep {
    flex: none;
    padding: 0 8px;
    gap: 4px;
    font-size: var(--font-ui-small);
  }

  .decks-nb-cardview-progress {
    flex: none;
    margin-top: 8px;
    height: 4px;
    border-radius: 999px;
    background: var(--background-modifier-hover);
    overflow: hidden;
  }

  .decks-nb-cardview-progress span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--interactive-accent);
    transition: width 0.2s ease;
  }

  .decks-nb-cardview-main {
    flex: 0 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  /* The card, its comparison and the page's words scroll as one; the inset keeps the card's shadow whole. */
  .decks-nb-cardview-main-wrong {
    gap: 14px;
    margin: 0 -16px;
    padding: 0 16px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .decks-nb-cardview-main-wrong .decks-nb-cardview-card {
    flex: none;
    min-height: 0;
    overflow: visible;
    padding-bottom: 24px;
  }

  .decks-nb-cardview-place {
    display: flex;
    justify-content: center;
  }

  .decks-nb-cardview-place .decks-nb-cardview-source {
    flex: 0 1 auto;
  }

  .decks-nb-cardview-decide {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 12px;
  }

  .decks-nb-cardview-decide .decks-nb-btn {
    flex: 1 1 auto;
    min-height: 40px;
  }

  /* Sized to its content, so the row below follows the card instead of the window's foot. */
  .decks-nb-cardview-card {
    flex: 0 1 auto;
    min-height: min(260px, 40vh);
    margin-top: 16px;
    overflow-y: auto;
    background: var(--background-primary);
    border-radius: 20px;
    box-shadow:
      var(--decks-nb-ring),
      0 14px 34px -18px rgba(0, 0, 0, 0.45);
    padding: 26px 24px 16px;
    display: flex;
    flex-direction: column;
    user-select: text;
  }

  .decks-nb-cardview-off .decks-nb-cardview-front,
  .decks-nb-cardview-off .decks-nb-cardview-back,
  .decks-nb-cardview-off .decks-nb-cardview-options,
  .decks-nb-cardview-off .decks-nb-case,
  .decks-nb-cardview-off .decks-nb-case-why {
    opacity: 0.6;
  }

  .decks-nb-cardview-front {
    font-size: 1.3em;
    font-weight: 500;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .decks-nb-cardview-rule {
    flex: none;
    height: 2px;
    background: var(--interactive-accent);
    margin: 20px 0 18px;
  }

  .decks-nb-cardview-back {
    font-size: 1.08em;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .decks-nb-cardview-options {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 1.05em;
  }

  .decks-nb-cardview-options li {
    display: flex;
    align-items: baseline;
    gap: 10px;
    color: var(--text-muted);
  }

  .decks-nb-cardview-options li.decks-nb-cardview-right {
    color: var(--text-normal);
  }

  .decks-nb-cardview-right :global(svg) {
    color: var(--decks-nb-good);
  }

  .decks-nb-case {
    flex: none;
    border-radius: var(--radius-m);
    background: var(--background-secondary);
    padding: 12px 14px;
  }

  .decks-nb-case summary {
    font-weight: 600;
    cursor: pointer;
    overflow-wrap: anywhere;
  }

  .decks-nb-case-text {
    margin-top: 8px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .decks-nb-case-tabs {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 14px;
  }

  .decks-nb-case-tabs button {
    min-width: 40px;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: var(--background-modifier-hover);
    box-shadow: none;
    color: var(--text-normal);
    font-size: var(--font-ui-small);
    cursor: pointer;
  }

  .decks-nb-case-tabs button[aria-selected="true"] {
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }

  .decks-nb-case-stem {
    margin-top: 14px;
    font-size: 1.15em;
  }

  .decks-nb-case-rule {
    margin: 16px 0 14px;
  }

  .decks-nb-case-why {
    margin-top: 16px;
    font-size: var(--font-ui-small);
    line-height: 1.45;
    color: var(--text-muted);
  }

  .decks-nb-case-why-label {
    display: block;
    font-size: var(--font-ui-smaller);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin-bottom: 2px;
  }

  .decks-nb-cardview-edit {
    width: 100%;
    border-radius: var(--radius-m);
    font-size: var(--font-ui-medium);
    line-height: 1.45;
    padding: 10px 12px;
    resize: vertical;
  }

  .decks-nb-cardview-edit-front {
    font-weight: 500;
  }

  .decks-nb-cardview-flags {
    margin-top: 16px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .decks-nb-cardview-meta {
    margin-top: auto;
    padding-top: 16px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--font-ui-smaller);
    color: var(--text-muted);
  }

  .decks-nb-cardview-sep {
    width: 1px;
    height: 14px;
    background: var(--background-modifier-border);
  }

  .decks-nb-cardview-nav {
    flex: none;
    margin-top: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .decks-nb-cardview-nav .decks-nb-cardview-step {
    width: 40px;
    height: 40px;
    background: transparent;
  }

  .decks-nb-cardview-nav .decks-nb-cardview-step:disabled {
    opacity: 0.3;
  }

  .decks-nb-cardview-source {
    flex: 1;
    min-width: 88px;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    color: var(--text-normal);
    font-size: var(--font-ui-small);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
  }

  .decks-nb-cardview-source-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-cardview-source-none {
    flex: 1;
  }

  /* Gives way before the source chip does: a long label ends in an ellipsis. */
  .decks-nb-cardview-change {
    flex: 0 1 auto;
    min-width: 34px;
    min-height: 34px;
    padding: 0 12px;
    font-size: 14px;
    white-space: nowrap;
  }

  .decks-nb-cardview-change > span:first-child {
    flex: none;
  }

  .decks-nb-cardview-change-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* A narrow view keeps the row on one line: the change button shows its icon only. */
  @container decks-nb-cardview (max-width: 420px) {
    .decks-nb-cardview-change {
      width: 34px;
      padding: 0;
    }

    .decks-nb-cardview-change-label {
      display: none;
    }
  }

  .decks-nb-cardview-error {
    flex: none;
    margin: 8px 0 0;
    color: var(--text-error);
    font-size: var(--font-ui-small);
  }
</style>
