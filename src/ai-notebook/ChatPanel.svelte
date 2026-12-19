<script lang="ts">
  import { tick } from "svelte";
  import {
    readLabel,
    CHAT_SET_ID,
    I18n,
    formatPageList,
    isDefaultChatAnswers,
    sourceTitle,
    type AiTurnAction,
    type ChatItem,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";
  import AnswersPanel from "./AnswersPanel.svelte";
  import { icon, markdownAction, type RenderMarkdown } from "./ui";
  import { linkCitations } from "./cite-links";

  interface Props {
    nb: NotebookController;
    renderMarkdown: RenderMarkdown;
    onOpenSet: (id: string) => void;
    onOpenPage: (page: number, anchor: HTMLElement) => void;
    heading?: boolean;
  }

  const { nb, renderMarkdown, onOpenSet, onOpenPage, heading = false }: Props =
    $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));
  const answerMd = $derived(
    markdownAction(renderMarkdown, (el) =>
      linkCitations(
        el,
        pageLabel,
        (page) => I18n.format(t.openPageAt, { page }),
        onOpenPage
      )
    )
  );

  let draft = $state("");
  let box = $state<HTMLTextAreaElement | null>(null);
  let scroller = $state<HTMLElement | null>(null);
  let answersOpen = $state(false);

  const items = $derived(
    nb.chat.filter((c) => !(c.kind === "answer" && c.action?.id === "overview"))
  );
  const overview = $derived(nb.overview);
  const pdf = $derived(nb.ticked.find((s) => s.kind === "pdf"));
  const canAsk = $derived(Boolean(nb.svc.ask));
  const lastItem = $derived(items[items.length - 1]);
  const awaitingReply = $derived(
    lastItem?.kind === "answer" && Boolean(lastItem.check)
  );
  const answersSet = $derived(!isDefaultChatAnswers(nb.answers));
  const answersLabel = $derived.by(() => {
    const a = nb.answers;
    if (isDefaultChatAnswers(a)) return t.answersDefault;
    const parts: string[] = [];
    if (a.style === "tutor") parts.push(t.styleTutor);
    else if (a.style === "custom") parts.push(t.styleCustom);
    if (a.length === "shorter") parts.push(t.lengthShorter);
    else if (a.length === "longer") parts.push(t.lengthLonger);
    if (!a.beyond) parts.push(t.answersSourcesOnly);
    return parts.join(" · ");
  });
  const placeholder = $derived(
    nb.ticked.length > 0 && awaitingReply
      ? t.yourAnswer
      : nb.ticked.length === 0
      ? nb.sources.length === 0
        ? t.noSources
        : t.noTicked
      : nb.ticked.length === 1
        ? I18n.format(t.askAbout, { name: sourceTitle(nb.ticked[0]) })
        : I18n.format(t.askAboutCount, { count: nb.ticked.length })
  );

  $effect(() => {
    void draft;
    void placeholder;
    if (!box) return;
    box.setCssProps({ height: "auto" });
    box.setCssProps({ height: `${Math.min(box.scrollHeight, 160)}px` });
  });

  let overviewAsked = false;
  $effect(() => {
    if (!canAsk || overviewAsked || overview || nb.ticked.length === 0) return;
    if (nb.ticked.some((s) => nb.store.get(s.key).status === "loading")) return;
    overviewAsked = true;
    void nb.writeOverview();
  });

  // Pro embeds long sources in the background, so questions about them are read by meaning.
  // Not before the first question: a scanned PDF is transcribed to be embedded.
  let indexedFor = "";
  $effect(() => {
    if (!canAsk || nb.ticked.length === 0) return;
    if (!nb.chat.some((c) => c.kind === "question")) return;
    if (nb.ticked.some((s) => nb.store.get(s.key).status === "loading")) return;
    const key = nb.ticked.map((s) => `${s.key}:${s.selectedIds.join(",")}`).join("|");
    if (key === indexedFor) return;
    indexedFor = key;
    void nb.indexForChat();
  });

  const explainTerm = $derived.by(() => {
    for (const source of nb.ticked) {
      const row = nb.conceptRows(source).find((r) => r.state === "no_card");
      if (row) return row.term;
    }
    return null;
  });

  $effect(() => {
    void items.length;
    void nb.asking;
    void tick().then(() =>
      scroller?.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" })
    );
  });

  async function send(text = draft, whole = false): Promise<void> {
    const question = text.trim();
    if (!question || nb.asking) return;
    if (text === draft) draft = "";
    await nb.ask(question, { noTicked: t.noTicked, failed: g.chat.failed }, whole);
  }

  function noCards(): void {
    nb.answerPagesWithoutCards(t.suggestNoCards, (pages) =>
      pages.length === 0
        ? t.allPagesCovered
        : I18n.format(t.noCardsAnswer, { pages: formatPageList(pages) })
    );
  }

  function pageLabel(page: number): string {
    return I18n.format(g.reader.selectionPage, { page });
  }

  function gapsAction(
    item: Extract<ChatItem, { kind: "answer" }>
  ): AiTurnAction | null {
    if (item.action?.id === "fill_gaps") return item.action;
    if (item.gaps.length === 0) return null;
    return {
      id: "fill_gaps",
      sourceKey: (pdf ?? nb.ticked[0])?.key ?? null,
      ideas: item.gaps.map((gap) => ({ term: gap.term, page: gap.page })),
      pages: [],
    };
  }

  function gapCount(action: AiTurnAction): number {
    return action.id === "fill_gaps"
      ? action.ideas.length || action.pages.length
      : 0;
  }

  function keydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void send();
    }
  }
</script>

<div class="decks-nb-chat">
  {#if heading}
    <div class="decks-nb-colhead">
      <span class="decks-nb-coltitle">{t.chat}</span>
      <span class="decks-nb-meta"
        >{I18n.format(t.readsSources, { count: nb.ticked.length })}</span
      >
      {@render answersChip()}
    </div>
  {/if}
  <div class="decks-nb-thread" bind:this={scroller}>
    <div class="decks-nb-thread-inner">
      {#if nb.ticked.length > 0}
        <section
          class="decks-nb-overview"
          class:decks-nb-overview-card={!heading}
        >
          <div class="decks-nb-ov">{t.overview}</div>
          {#if overview}
            <div class="decks-nb-answer" use:answerMd={overview.text}></div>
          {:else if nb.overviewBusy}
            <p class="decks-nb-meta decks-nb-pulse">{t.overviewLoading}</p>
          {/if}
          <div class="decks-nb-chiprow">
            <button
              class="decks-nb-chip"
              type="button"
              disabled={nb.asking || !canAsk}
              onclick={() => void send(t.suggestMiss, true)}>{t.suggestMiss}</button
            >
            {#if explainTerm}
              {@const ask = I18n.format(t.suggestExplain, {
                term: explainTerm,
              })}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() => void send(ask)}>{ask}</button
              >
            {/if}
            {#if pdf}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking}
                onclick={noCards}>{t.suggestNoCards}</button
              >
            {/if}
          </div>
        </section>
      {:else}
        <p class="decks-nb-meta decks-nb-empty">
          {nb.sources.length === 0 ? t.noSources : t.noTicked}
        </p>
      {/if}

      {#each items as item (item.id)}
        {#if item.kind === "question"}
          <div class="decks-nb-q" dir="auto">{item.text}</div>
        {:else}
          {@const action = gapsAction(item)}
          <div class="decks-nb-a">
            <div class="decks-nb-answer" use:answerMd={item.text}></div>
            {#if item.beyond}
              <div class="decks-nb-beyond">
                <div class="decks-nb-beyond-head">
                  <span use:icon={"lightbulb"}></span>
                  <span>{t.beyondTitle}</span>
                </div>
                <p class="decks-nb-meta decks-nb-beyond-hint">{t.beyondHint}</p>
                <div class="decks-nb-answer" use:md={item.beyond}></div>
                {#if item.beyondRowId}
                  <span class="decks-nb-tag decks-nb-tag-good">{t.cardMade}</span>
                {:else}
                  <div>
                    <button
                      class="decks-nb-chip"
                      type="button"
                      onclick={() => void nb.makeBeyondCard(item.id)}
                    >
                      <span use:icon={"plus"}></span>
                      {t.cardFromThis}
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
            {#if item.check}
              <div class="decks-nb-turn">
                <div class="decks-nb-turn-head">
                  <span use:icon={"circle-help"}></span>
                  <span>{t.yourTurn}</span>
                </div>
                <div class="decks-nb-answer" use:md={item.check}></div>
              </div>
            {/if}
            {#if item.gaps.length > 0}
              <ul class="decks-nb-gaps">
                {#each item.gaps as gap, i (i)}
                  <li>
                    <span dir="auto">{gap.term}</span>
                    {#if gap.page}<span class="decks-nb-tag"
                        >{I18n.format(g.reader.selectionPage, {
                          page: gap.page,
                        })}</span
                      >{/if}
                  </li>
                {/each}
              </ul>
            {/if}
            <div class="decks-nb-chiprow">
              {#if action && gapCount(action) > 0}
                <button
                  class="decks-nb-chip decks-nb-chip-on"
                  type="button"
                  onclick={() => nb.start(action)}
                >
                  <span use:icon={"sparkles"}></span>
                  {I18n.format(t.makeCardsFor, { count: gapCount(action) })}
                </button>
              {/if}
              {#if item.cardRowId}
                <span class="decks-nb-tag decks-nb-tag-good">{t.cardMade}</span>
              {:else if !item.action}
                <button
                  class="decks-nb-chip decks-nb-chip-fill"
                  type="button"
                  onclick={() => void nb.makeCard(item.id)}
                >
                  <span use:icon={"plus"}></span>
                  {t.makeCard}
                </button>
              {/if}
              {#if item.pages.length > 0}
                <span class="decks-nb-meta decks-nb-cites">
                  {#each item.pages as page, i (page)}
                    <span class="decks-nb-cite">{i + 1}</span>
                    <button
                      class="decks-nb-page-link"
                      type="button"
                      aria-label={I18n.format(t.openPageAt, { page })}
                      onclick={(e) => onOpenPage(page, e.currentTarget)}
                      >{pageLabel(page)}</button
                    >{i < item.pages.length - 1 ? " · " : ""}
                  {/each}
                </span>
              {/if}
            </div>
            {#if item.read}
              <p class="decks-nb-meta decks-nb-read">{readLabel(item.read)}</p>
            {/if}
            {#if item.cardRowId}
              <div class="decks-nb-receipt">
                <span use:icon={"check"}></span>
                <span class="decks-nb-receipt-text"
                  >{I18n.format(t.addedTo, { set: t.setChat })}</span
                >
                <button
                  class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                  type="button"
                  onclick={() => onOpenSet(CHAT_SET_ID)}>{t.open}</button
                >
              </div>
            {/if}
            {#if item.beyondRowId}
              <div class="decks-nb-receipt">
                <span use:icon={"check"}></span>
                <span class="decks-nb-receipt-text"
                  >{I18n.format(t.addedMarked, { set: t.setChat })}</span
                >
                <button
                  class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
                  type="button"
                  onclick={() => onOpenSet(CHAT_SET_ID)}>{t.open}</button
                >
              </div>
            {/if}
          </div>
        {/if}
      {/each}
      {#if nb.asking}
        <p class="decks-nb-meta decks-nb-pulse">{g.chat.asking}</p>
      {/if}
      {#if nb.chatError}
        <div class="decks-nb-error">{nb.chatError}</div>
      {/if}
    </div>
  </div>

  <div class="decks-nb-dock">
  {#if !heading}{@render answersChip()}{/if}
  <form
    class="decks-nb-prompt"
    onsubmit={(e) => {
      e.preventDefault();
      void send();
    }}
  >
    <textarea
      bind:this={box}
      bind:value={draft}
      rows="1"
      {placeholder}
      aria-label={placeholder}
      disabled={!canAsk || nb.ticked.length === 0}
      onkeydown={keydown}
    ></textarea>
    <button
      class="decks-nb-round decks-nb-round-accent"
      type="submit"
      aria-label={g.chat.ask}
      disabled={!canAsk || nb.asking || draft.trim().length === 0}
    >
      <span use:icon={"arrow-up"}></span>
    </button>
  </form>
  </div>
  {#if answersOpen}
    <AnswersPanel {nb} popover={heading} onClose={() => (answersOpen = false)} />
  {/if}
</div>

{#snippet answersChip()}
  <button
    class="decks-nb-answers"
    class:decks-nb-answers-set={answersSet}
    type="button"
    aria-haspopup="dialog"
    aria-label={`${t.answersTitle}: ${answersLabel}`}
    onclick={() => (answersOpen = true)}
  >
    <span use:icon={"sliders-horizontal"}></span>
    <span class="decks-nb-answers-text">{answersLabel}</span>
  </button>
{/snippet}

<style>
  .decks-nb-chat {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
  }

  .decks-nb-colhead {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 16px 2px 20px;
  }

  .decks-nb-coltitle {
    flex: 1;
    font-weight: 600;
  }

  .decks-nb-thread {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .decks-nb-thread-inner {
    max-width: 640px;
    margin: 0 auto;
    padding: 6px 16px 150px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .decks-nb-overview {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .decks-nb-overview-card {
    background: var(--background-primary);
    border-radius: var(--decks-nb-radius);
    padding: 14px;
  }

  .decks-nb-answer {
    line-height: 1.6;
    user-select: text;
  }

  .decks-nb-q {
    align-self: flex-end;
    max-width: 80%;
    background: var(--background-modifier-hover);
    border-radius: 18px 18px 6px 18px;
    padding: 9px 14px;
    white-space: pre-wrap;
    user-select: text;
  }

  .decks-nb-a {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .decks-nb-read {
    margin: 6px 0 0;
  }

  .decks-nb-cites {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .decks-nb-gaps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .decks-nb-gaps li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 12px;
    border-radius: var(--radius-m);
    background: var(--background-secondary);
  }

  .decks-nb-receipt {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px 6px 12px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-good-bg);
    color: var(--decks-nb-good);
    font-size: var(--font-ui-small);
  }

  .decks-nb-receipt-text {
    flex: 1;
    color: var(--text-normal);
  }

  .decks-nb-empty {
    text-align: center;
    padding: 24px 12px;
  }

  .decks-nb-error {
    color: var(--text-error);
    font-size: var(--font-ui-small);
  }

  .decks-nb-dock {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    max-width: 600px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    pointer-events: none;
  }

  .decks-nb-dock > * {
    pointer-events: auto;
  }

  .decks-nb-answers {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: auto;
    min-height: 28px;
    max-width: 100%;
    padding: 2px 12px;
    border-radius: 999px;
    background: var(--background-secondary);
    box-shadow: var(--decks-nb-ring);
    color: var(--text-normal);
    font-size: var(--font-ui-smaller);
    cursor: pointer;
  }

  .decks-nb-answers-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-answers-set {
    background: var(--decks-nb-accent-bg);
    color: var(--text-accent);
    box-shadow: none;
    font-weight: 600;
  }

  .decks-nb-beyond {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1.5px dashed var(--decks-nb-warn);
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-warn-bg);
  }

  .decks-nb-beyond-head,
  .decks-nb-turn-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-ui-small);
    font-weight: 700;
  }

  .decks-nb-beyond-head {
    color: var(--decks-nb-warn);
  }

  .decks-nb-beyond-hint {
    margin: -4px 0 0;
  }

  .decks-nb-turn {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-accent-bg);
  }

  .decks-nb-turn-head {
    color: var(--text-accent);
  }

  .decks-nb-prompt {
    align-self: stretch;
    background: var(--background-primary);
    border-radius: var(--decks-nb-prompt-radius);
    box-shadow: var(--decks-nb-float);
    padding: 6px 6px 6px 16px;
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  .decks-nb-prompt textarea {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    resize: none;
    padding: 7px 0;
    max-height: 160px;
    font-size: var(--font-ui-medium);
    line-height: 1.4;
  }

  .decks-nb-prompt textarea:focus {
    box-shadow: none;
  }
</style>
