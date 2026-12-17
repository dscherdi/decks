<script lang="ts">
  import {
    I18n,
    fixInstructionFor,
    setLabel,
    sourceTitle,
    type GeneratedCard,
    type StudioSet,
  } from "@decks/core";
  import type { StagedRow } from "./session.svelte";
  import type { NotebookController } from "./notebook.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    row: StagedRow;
    renderMarkdown: RenderMarkdown;
    onClose: () => void;
    onRead: (sourceKey: string | null, page: number) => void;
  }

  const { nb, set, row, renderMarkdown, onClose, onRead }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));

  let front = $state("");
  let back = $state("");
  let instruction = $state("");
  let suggestion = $state<{ cards: GeneratedCard[]; split: boolean } | null>(
    null
  );
  let loadedFor = "";

  $effect.pre(() => {
    if (loadedFor === row.id) return;
    loadedFor = row.id;
    front = row.card.front;
    back = row.card.back;
  });

  const rows = $derived(nb.rowsOf(set));
  const position = $derived(rows.findIndex((r) => r.id === row.id) + 1);
  const source = $derived(
    nb.sources.find((s) => s.key === row.sourceKey) ?? nb.sources[0]
  );
  const busy = $derived(nb.fixing.has(row.id));

  function current(): StagedRow {
    return nb.session.rows.find((r) => r.id === row.id) ?? row;
  }

  async function ask(
    kind: "shorter" | "split" | "cloze" | "custom"
  ): Promise<void> {
    nb.edit(current(), front, back);
    const text =
      kind === "split"
        ? fixInstructionFor("split")
        : kind === "cloze"
          ? fixInstructionFor("cloze")
          : kind === "shorter"
            ? t.shorterInstruction
            : instruction.trim();
    if (!text) return;
    const cards = await nb.suggest(
      current(),
      text,
      kind === "split",
      kind === "cloze"
    );
    suggestion = cards.length > 0 ? { cards, split: kind === "split" } : null;
  }

  async function use(): Promise<void> {
    if (!suggestion) return;
    await nb.useSuggestion(current(), suggestion.cards, suggestion.split);
    onClose();
  }

  function done(): void {
    nb.edit(current(), front, back);
    onClose();
  }
</script>

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && done()}
>
  <div class="decks-nb-sheet" role="dialog" aria-modal="true">
    <div class="decks-nb-grab"></div>
    <div>
      <p class="decks-nb-meta decks-nb-where">
        {I18n.format(t.cardOf, {
          set: setLabel(set),
          n: position,
          total: rows.length,
        })}
      </p>
      <h3 class="decks-nb-sheet-title">{t.editCard}</h3>
    </div>
    <label>
      <span class="decks-nb-label">{t.front}</span>
      <textarea
        class="decks-nb-field decks-nb-area"
        rows="2"
        bind:value={front}
        disabled={row.saved}
      ></textarea>
    </label>
    <label>
      <span class="decks-nb-label">{t.back}</span>
      <textarea
        class="decks-nb-field decks-nb-area"
        rows="4"
        bind:value={back}
        disabled={row.saved}
      ></textarea>
    </label>
    {#if source && row.card.page}
      {@const page = row.card.page}
      <div class="decks-nb-provenance">
        <span use:icon={source.kind === "pdf" ? "file-text" : "file"}></span>
        <span class="decks-nb-meta"
          >{sourceTitle(source)} · {I18n.format(g.reader.selectionPage, {
            page,
          })}</span
        >
        {#if source.kind === "pdf"}
          <button
            class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
            type="button"
            onclick={() => onRead(source.key, page)}>{t.openPage}</button
          >
        {/if}
      </div>
    {/if}

    {#if !row.saved}
      <div class="decks-nb-fix">
        <span class="decks-nb-label">{t.fixWithAi}</span>
        <div class="decks-nb-fix-row">
          <input
            class="decks-nb-field"
            type="text"
            bind:value={instruction}
            placeholder={t.fixPlaceholder}
            aria-label={t.fixWithAi}
          />
          <button
            class="decks-nb-btn"
            type="button"
            disabled={busy || !instruction.trim()}
            onclick={() => void ask("custom")}>{t.fixAsk}</button
          >
        </div>
        <div class="decks-nb-chiprow">
          <button
            class="decks-nb-chip"
            type="button"
            disabled={busy}
            onclick={() => void ask("shorter")}>{t.fixShorter}</button
          >
          <button
            class="decks-nb-chip"
            type="button"
            disabled={busy}
            onclick={() => void ask("split")}>{t.fixSplit}</button
          >
          <button
            class="decks-nb-chip"
            type="button"
            disabled={busy}
            onclick={() => void ask("cloze")}>{t.fixCloze}</button
          >
          {#if busy}<span class="decks-nb-meta">{g.fixApplying}</span>{/if}
        </div>
        {#if suggestion}
          <div class="decks-nb-suggestion">
            <span class="decks-nb-ov"
              >{suggestion.cards.length > 1
                ? I18n.format(t.suggestionCards, {
                    count: suggestion.cards.length,
                  })
                : t.suggestion}</span
            >
            {#each suggestion.cards as card, i (i)}
              <div class="decks-nb-suggested">
                <div class="decks-nb-suggested-front" use:md={card.front}></div>
                <div class="decks-nb-suggested-back" use:md={card.back}></div>
              </div>
            {/each}
            <div class="decks-nb-chiprow">
              <button
                class="decks-nb-btn decks-nb-btn-primary decks-nb-btn-small"
                type="button"
                onclick={() => void use()}>{t.useThis}</button
              >
              <button
                class="decks-nb-btn decks-nb-btn-small"
                type="button"
                onclick={() => (suggestion = null)}>{t.keepMine}</button
              >
            </div>
          </div>
        {/if}
      </div>
    {/if}
    {#if nb.error}<p class="decks-nb-error">{nb.error}</p>{/if}

    <div class="decks-nb-actions">
      {#if !row.saved}
        <button
          class="decks-nb-btn"
          type="button"
          onclick={() => {
            nb.setKeep(row.id, !current().keep);
            done();
          }}>{current().keep ? t.skipCard : t.keepCard}</button
        >
      {/if}
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        onclick={done}>{t.done}</button
      >
    </div>
  </div>
</div>

<style>
  .decks-nb-where {
    margin: 0 0 2px;
  }

  .decks-nb-area {
    resize: vertical;
    line-height: 1.4;
  }

  .decks-nb-provenance {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-muted);
  }

  .decks-nb-fix {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .decks-nb-fix .decks-nb-label {
    margin-bottom: 0;
  }

  .decks-nb-fix-row {
    display: flex;
    gap: 8px;
  }

  .decks-nb-suggestion {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-accent-bg);
  }

  .decks-nb-suggested {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .decks-nb-suggested-front {
    font-weight: 600;
  }

  .decks-nb-suggested-back {
    color: var(--text-muted);
  }

  .decks-nb-actions {
    display: flex;
    gap: 8px;
  }

  .decks-nb-actions .decks-nb-btn-primary {
    flex: 1;
  }

  .decks-nb-error {
    color: var(--text-error);
    margin: 0;
  }
</style>
