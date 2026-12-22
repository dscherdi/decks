<script lang="ts">
  import { tick } from "svelte";
  import {
    readLabel,
    CHAT_SET_ID,
    I18n,
    fixInstructionFor,
    formatPageList,
    fromCardsLabel,
    isDefaultChatAnswers,
    sourceTitle,
    type AiCitedCard,
    type AiTurnAction,
    type ChatItem,
  } from "@decks/core";
  import type {
    AboutCard,
    AskOptions,
    CardTalk,
    NotebookController,
  } from "./notebook.svelte";
  import AnswersPanel from "./AnswersPanel.svelte";
  import { icon, markdownAction, plainLine, type RenderMarkdown } from "./ui";
  import { linkCitations } from "./cite-links";

  interface Props {
    nb: NotebookController;
    renderMarkdown: RenderMarkdown;
    onOpenSet: (id: string) => void;
    onOpenPage: (page: number, anchor: HTMLElement) => void;
    onOpenCited: (card: AiCitedCard, anchor: HTMLElement) => void;
    onOpenCard: (setId: string, rowId: string) => void;
    heading?: boolean;
  }

  const {
    nb,
    renderMarkdown,
    onOpenSet,
    onOpenPage,
    onOpenCited,
    onOpenCard,
    heading = false,
  }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;
  const md = $derived(markdownAction(renderMarkdown));
  /** Renders an answer and links its page and card citations. */
  function answerMd(
    node: HTMLElement,
    answer: { text: string; cards?: readonly AiCitedCard[] }
  ) {
    let cards = answer.cards ?? [];
    const drawn = markdownAction(renderMarkdown, (el) =>
      linkCitations(
        el,
        {
          label: pageLabel,
          title: (page) => I18n.format(t.openPageAt, { page }),
          onOpen: onOpenPage,
        },
        {
          cards,
          title: (n) => I18n.format(t.cardNamed, { n }),
          onOpen: onOpenCited,
        }
      )
    )(node, answer.text);
    let text = answer.text;
    return {
      update(next: { text: string; cards?: readonly AiCitedCard[] }) {
        if (next.text === text && (next.cards ?? []).length === cards.length)
          return;
        text = next.text;
        cards = next.cards ?? [];
        drawn.update(text);
      },
    };
  }

  let draft = $state("");
  let box = $state<HTMLTextAreaElement | null>(null);
  let scroller = $state<HTMLElement | null>(null);
  let answersOpen = $state(false);
  let dockHeight = $state(0);

  const items = $derived(
    nb.chat.filter((c) => !(c.kind === "answer" && c.action?.id === "overview"))
  );
  const overview = $derived(nb.overview);
  const pdf = $derived(nb.ticked.find((s) => s.kind === "pdf"));
  const missed = $derived(nb.missed);
  const deckCards = $derived(
    nb.ticked.some((s) => (nb.store.deck(s.key)?.cards.length ?? 0) > 0)
  );
  const canAsk = $derived(Boolean(nb.svc.ask));
  const lastItem = $derived(items[items.length - 1]);
  const itemIds = $derived(new Set(items.map((i) => i.id)));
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
  const changing = $derived(nb.changing);
  const changingRow = $derived(
    changing ? nb.session.rows.find((r) => r.id === changing.rowId) : undefined
  );
  /** An exam question cannot become a cloze. */
  const changingQuestion = $derived(changingRow?.cardType === "mcq");
  const placeholder = $derived(
    changing
      ? t.changePlaceholder
      : nb.ticked.length > 0 && awaitingReply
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
    void nb.cardTalk.map((c) => c.status).join();
    void tick().then(() =>
      scroller?.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" })
    );
  });

  // An attached card is waiting for words.
  $effect(() => {
    if (changing) void tick().then(() => box?.focus());
  });

  /** The card the question in the message box is about. */
  let about = $state<AboutCard | null>(null);
  const aboutPrefix = $derived(
    about ? `${I18n.format(t.cardNamed, { n: about.n })}:` : ""
  );

  $effect(() => {
    const card = nb.aboutCard;
    if (!card) return;
    nb.aboutCard = null;
    about = card;
    draft = `${I18n.format(t.cardNamed, { n: card.n })}: `;
    void tick().then(() => {
      box?.focus();
      box?.setSelectionRange(draft.length, draft.length);
    });
  });

  /** The question as typed, and what it asks once the card's name is taken off its start. */
  function aboutOptions(question: string): AskOptions | null {
    if (!about || !question.startsWith(aboutPrefix)) return null;
    return {
      cards: [about.id],
      sent: question.slice(aboutPrefix.length).trim(),
    };
  }

  const nothingAsked = $derived(
    draft.trim().length === 0 || aboutOptions(draft.trim())?.sent === ""
  );

  /** Card changes in the order they were asked, each after the chat entry it followed. */
  const talkAfter = $derived.by(() => {
    const out = new Map<string | null, CardTalk[]>();
    for (const talk of nb.cardTalk)
      out.set(talk.afterId, [...(out.get(talk.afterId) ?? []), talk]);
    return out;
  });
  const talkOrphans = $derived(
    nb.cardTalk.filter((c) => c.afterId !== null && !itemIds.has(c.afterId))
  );

  async function send(text = draft, options?: AskOptions): Promise<void> {
    const question = text.trim();
    if (!question || (text === draft && !options && nothingAsked)) return;
    if (changing) {
      if (text === draft) draft = "";
      await nb.changeCard(question, question);
      return;
    }
    if (nb.asking) return;
    const asked = options ?? aboutOptions(question) ?? {};
    if (text === draft) {
      draft = "";
      about = null;
    }
    await nb.ask(question, asked);
  }

  function quick(kind: "shorter" | "split" | "cloze" | "simpler"): void {
    const said = {
      shorter: t.fixShorter,
      split: t.quickSplit,
      cloze: t.quickCloze,
      simpler: t.quickSimpler,
    }[kind];
    const instruction =
      kind === "split" || kind === "cloze"
        ? fixInstructionFor(kind)
        : kind === "shorter"
          ? t.shorterInstruction
          : t.simplerInstruction;
    void nb.changeCard(said, instruction, kind === "split", kind === "cloze");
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
      sourceKey: (pdf ?? nb.studioTicked[0])?.key ?? null,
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

{#snippet talkBlock(talk: CardTalk)}
  <div class="decks-nb-q decks-nb-q-card">
    <button
      class="decks-nb-qref"
      type="button"
      onclick={() => onOpenCard(talk.setId, talk.childIds?.[0] ?? talk.rowId)}
    >
      <span use:icon={"layers"}></span>
      <span class="decks-nb-qref-text"
        >{I18n.format(t.cardRef, { n: talk.n, front: plainLine(talk.front) })}</span
      >
    </button>
    <span class="decks-nb-q-said" dir="auto">{talk.said}</span>
  </div>
  {#if talk.status === "busy"}
    <p class="decks-nb-meta decks-nb-pulse decks-nb-talk-line">
      {t.changeBusy}
    </p>
  {:else if talk.status === "failed"}
    <div class="decks-nb-error">{talk.error ?? t.changeFailed}</div>
  {:else}
    <div class="decks-nb-a">
      <p class="decks-nb-talk-line">
        {I18n.format(t.changeReply, { count: talk.cards.length })}
      </p>
      <div
        class="decks-nb-proposal"
        class:decks-nb-proposal-done={talk.status !== "ready"}
      >
        <div class="decks-nb-proposal-head">
          <span class="decks-nb-ov"
            >{I18n.format(t.replacesCard, { n: talk.n })}</span
          >
          {#if talk.status === "ready"}
            <button
              class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
              type="button"
              onclick={() => onOpenCard(talk.setId, talk.rowId)}
              >{t.seeCard}</button
            >
          {/if}
        </div>
        {#each talk.cards as card, i (i)}
          <div class="decks-nb-minicard">
            <div class="decks-nb-minicard-front" dir="auto" use:md={card.front}
            ></div>
            <span class="decks-nb-minicard-rule" aria-hidden="true"></span>
            <div class="decks-nb-minicard-back" dir="auto" use:md={card.back}
            ></div>
          </div>
        {/each}
        {#if talk.status === "ready"}
          <div class="decks-nb-proposal-acts">
            <button
              class="decks-nb-btn decks-nb-btn-primary"
              type="button"
              onclick={() => void nb.acceptTalk(talk.id)}
            >
              {I18n.format(t.replaceCard, { count: talk.cards.length })}
            </button>
            <button
              class="decks-nb-btn"
              type="button"
              onclick={() => nb.keepTalk(talk.id)}>{t.keepMine}</button
            >
          </div>
        {:else if talk.status === "replaced"}
          <div class="decks-nb-receipt">
            <span use:icon={"check"}></span>
            <span class="decks-nb-receipt-text"
              >{I18n.format(t.replacedCard, {
                n: talk.n,
                count: talk.cards.length,
              })}</span
            >
            <button
              class="decks-nb-btn decks-nb-btn-text decks-nb-btn-small"
              type="button"
              onclick={() => onOpenSet(talk.setId)}>{t.open}</button
            >
          </div>
        {:else}
          <p class="decks-nb-meta decks-nb-talk-line">
            {I18n.format(t.keptCard, { n: talk.n })}
          </p>
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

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
    <div
      class="decks-nb-thread-inner"
      style:padding-bottom="{Math.max(150, dockHeight + 32)}px"
    >
      {#if nb.ticked.length > 0}
        <section
          class="decks-nb-overview"
          class:decks-nb-overview-card={!heading}
        >
          <div class="decks-nb-ov">{t.overview}</div>
          {#if overview}
            <div class="decks-nb-answer" use:answerMd={overview}></div>
          {:else if nb.overviewBusy}
            <p class="decks-nb-meta decks-nb-pulse">{t.overviewLoading}</p>
          {/if}
          <div class="decks-nb-chiprow">
            {#if missed.length > 0}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() =>
                  void send(I18n.format(t.askMissed, { count: missed.length }), {
                    cards: missed.map((c) => c.id),
                  })}
                >{I18n.format(t.suggestMissed, { count: missed.length })}</button
              >
            {/if}
            {#if deckCards}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() => void send(t.suggestFit, { whole: true })}
                >{t.suggestFit}</button
              >
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() => void send(t.suggestQuiz, { whole: true })}
                >{t.suggestQuiz}</button
              >
            {/if}
            {#if nb.studioTicked.length > 0}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() =>
                  void send(t.suggestMiss, { whole: true, plain: true })}
                >{t.suggestMiss}</button
              >
            {/if}
            {#if explainTerm}
              {@const ask = I18n.format(t.suggestExplain, {
                term: explainTerm,
              })}
              <button
                class="decks-nb-chip"
                type="button"
                disabled={nb.asking || !canAsk}
                onclick={() => void send(ask, {})}>{ask}</button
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

      {#each talkAfter.get(null) ?? [] as talk (talk.id)}{@render talkBlock(
          talk
        )}{/each}
      {#each items as item (item.id)}
        {#if item.kind === "question"}
          <div class="decks-nb-q" dir="auto">{item.text}</div>
        {:else}
          {@const action = gapsAction(item)}
          <div class="decks-nb-a">
            <div class="decks-nb-answer" use:answerMd={item}></div>
            {#if item.beyond}
              <div class="decks-nb-beyond">
                <div class="decks-nb-beyond-head">
                  <span use:icon={"lightbulb"}></span>
                  <span>{t.beyondTitle}</span>
                </div>
                <p class="decks-nb-meta decks-nb-beyond-hint">{t.beyondHint}</p>
                <div class="decks-nb-answer" use:answerMd={{ text: item.beyond, cards: item.cards }}></div>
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
                <div class="decks-nb-answer" use:answerMd={{ text: item.check, cards: item.cards }}></div>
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
              {#if item.cards?.length}
                <span class="decks-nb-meta">{fromCardsLabel(item.cards)}</span>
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
        {#each talkAfter.get(item.id) ?? [] as talk (talk.id)}{@render talkBlock(
            talk
          )}{/each}
      {/each}
      {#each talkOrphans as talk (talk.id)}{@render talkBlock(talk)}{/each}
      {#if nb.asking}
        <p class="decks-nb-meta decks-nb-pulse">{g.chat.asking}</p>
      {/if}
      {#if nb.chatError}
        <div class="decks-nb-error">
          {nb.chatError}
          {#if nb.chatNoCredits && nb.credits}
            <button
              class="decks-nb-btn decks-nb-btn-small decks-nb-chat-buy"
              type="button"
              onclick={() => nb.credits?.buy()}>{I18n.t.credits.buy}</button
            >
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <div
    class="decks-nb-dock"
    class:decks-nb-dock-solid={changing}
    bind:clientHeight={dockHeight}
  >
  {#if changing}
    <div class="decks-nb-quick" role="group" aria-label={t.quickChanges}>
      <button
        class="decks-nb-chip decks-nb-chip-fill"
        type="button"
        onclick={() => quick("shorter")}>{t.fixShorter}</button
      >
      <button
        class="decks-nb-chip decks-nb-chip-fill"
        type="button"
        onclick={() => quick("split")}>{t.quickSplit}</button
      >
      {#if !changingQuestion}
        <button
          class="decks-nb-chip decks-nb-chip-fill"
          type="button"
          onclick={() => quick("cloze")}>{t.quickCloze}</button
        >
      {/if}
      <button
        class="decks-nb-chip decks-nb-chip-fill"
        type="button"
        onclick={() => quick("simpler")}>{t.quickSimpler}</button
      >
    </div>
  {:else if !heading}
    {@render answersChip()}
  {/if}
  <form
    class="decks-nb-prompt"
    class:decks-nb-prompt-card={changing}
    onsubmit={(e) => {
      e.preventDefault();
      void send();
    }}
  >
    {#if changing}
      <div class="decks-nb-cardref">
        <span class="decks-nb-cardref-icon" aria-hidden="true"
          ><span></span><span></span><span></span></span
        >
        <button
          class="decks-nb-cardref-text"
          type="button"
          onclick={() => onOpenCard(changing.setId, changing.rowId)}
        >
          <span class="decks-nb-meta"
            >{I18n.format(t.changingCard, {
              n: changing.n,
              total: changing.total,
            })}</span
          >
          <span class="decks-nb-cardref-front" dir="auto"
            >{plainLine(changingRow?.card.front ?? "")}</span
          >
        </button>
        <button
          class="decks-nb-cardref-x"
          type="button"
          aria-label={t.removeCardRef}
          onclick={() => nb.detachCard()}><span use:icon={"x"}></span></button
        >
      </div>
    {/if}
    <div class="decks-nb-prompt-row">
      <textarea
        bind:this={box}
        bind:value={draft}
        rows="1"
        {placeholder}
        aria-label={placeholder}
        disabled={!changing && (!canAsk || nb.ticked.length === 0)}
        onkeydown={keydown}
      ></textarea>
      <button
        class="decks-nb-round decks-nb-round-accent"
        type="submit"
        aria-label={g.chat.ask}
        disabled={changing
          ? draft.trim().length === 0
          : !canAsk || nb.asking || nothingAsked}
      >
        <span use:icon={"arrow-up"}></span>
      </button>
    </div>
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
    flex-direction: column;
    gap: 8px;
  }

  .decks-nb-prompt-row {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  .decks-nb-prompt-card {
    padding: 8px 6px 6px 8px;
    border-radius: 20px;
  }

  .decks-nb-prompt-card .decks-nb-prompt-row {
    padding-inline-start: 8px;
  }

  .decks-nb-cardref {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 4px 6px 10px;
    border-radius: 14px;
    background: var(--background-secondary);
  }

  .decks-nb-cardref-icon {
    flex: none;
    width: 30px;
    height: 22px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
  }

  .decks-nb-cardref-icon span {
    height: 2px;
    border-radius: 1px;
    background: var(--text-muted);
  }

  .decks-nb-cardref-icon span:nth-child(2) {
    background: var(--interactive-accent);
  }

  .decks-nb-cardref-icon span:nth-child(3) {
    width: 60%;
  }

  .decks-nb-cardref-text {
    flex: 1;
    min-width: 0;
    height: auto;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    border: 0;
    padding: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-cardref-text:hover {
    background: transparent;
  }

  .decks-nb-cardref-text .decks-nb-meta {
    font-size: var(--font-ui-smaller);
  }

  .decks-nb-cardref-front {
    font-size: var(--font-ui-small);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-cardref-x {
    flex: none;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 999px;
    padding: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .decks-nb-dock-solid {
    left: 0;
    right: 0;
    bottom: 0;
    max-width: none;
    padding: 8px 12px 12px;
    align-items: center;
    background: var(--background-secondary);
    border-top: 1px solid var(--background-modifier-border);
    pointer-events: auto;
  }

  :global(.decks-nb-wide) .decks-nb-dock-solid {
    background: var(--background-primary);
    border-radius: 0 0 var(--decks-nb-radius) var(--decks-nb-radius);
  }

  .decks-nb-dock-solid > * {
    width: 100%;
    max-width: 600px;
  }

  .decks-nb-quick {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .decks-nb-quick .decks-nb-chip {
    flex: none;
    white-space: nowrap;
  }

  .decks-nb-q-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 86%;
    padding: 8px 12px 10px;
    white-space: normal;
  }

  .decks-nb-q-said {
    white-space: pre-wrap;
  }

  .decks-nb-qref {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: auto;
    border: 0;
    padding: 0;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    font-size: var(--font-ui-smaller);
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-qref:hover {
    background: transparent;
    color: var(--text-normal);
  }

  .decks-nb-qref-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-talk-line {
    margin: 0;
  }

  .decks-nb-proposal {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: 16px;
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
  }

  .decks-nb-proposal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 26px;
  }

  .decks-nb-proposal-done .decks-nb-minicard {
    opacity: 0.7;
  }

  .decks-nb-minicard {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--background-secondary);
  }

  .decks-nb-minicard-front {
    font-weight: 500;
    line-height: 1.35;
  }

  .decks-nb-minicard-rule {
    height: 2px;
    background: var(--interactive-accent);
  }

  .decks-nb-minicard-back {
    font-size: var(--font-ui-small);
    line-height: 1.45;
    color: var(--text-muted);
  }

  .decks-nb-proposal-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 2px;
  }

  /* Long labels put the two buttons on two rows rather than wrapping inside one. */
  .decks-nb-proposal-acts .decks-nb-btn {
    flex: 1 0 auto;
    white-space: nowrap;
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

  .decks-nb-chat-buy {
    margin-top: 8px;
  }
</style>
