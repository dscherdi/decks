import type {
  AiCitedCard,
  AiNotebook,
  AiSessionTurn,
  AiTurnAction,
  AskedDeck,
  CardOutcome,
  ChatRead,
  ChatTurn,
  AiSourceKind,
  CardOrigin,
  CardVerdict,
  FormatIssue,
  GeneratedCard,
  GeneratedCardType,
  IDatabaseService,
  McqCheck,
  ThreadBlock,
} from "@decks/core";
import {
  checkCardFormat,
  checkGeneratedMcq,
  generateDeckId,
  isChatOrigin,
  isQuestionShaped,
  mayBeWrong,
  withoutChat,
  turnAnswerText,
  generatedCardId,
  insertAfter,
  lastResultBlock,
  localRowId,
  newTurnId,
  nextRowCounter,
  notebookSources,
  primarySourceColumns,
  pruneBlocks,
  renumberCards,
  sourceKeyFor,
  studioSourcesOf,
  supersededIds,
  threadFromTurns,
  turnsFromThread,
  withoutCardCitations,
} from "@decks/core";

/** A card's formatting faults, by object: cards are replaced, never edited in place. */
const formatCache = new WeakMap<GeneratedCard, FormatIssue[]>();

/**
 * The page a card is allowed to claim: one the source actually contained, or
 * none at all.
 *
 * The model reads the `[p. N]` labels in the text it was handed, and can get
 * them wrong. A card citing a page nobody sent would send the reader somewhere
 * the material never was, so an unverifiable page is dropped rather than shown
 * — a wrong page is worse than no page.
 *
 * Checked once, when the card is staged, so a card read back from the database
 * keeps the page it was already checked for.
 */
export function claimedPage(
  card: GeneratedCard,
  sourced: ReadonlySet<number>
): number | undefined {
  const page = card.page;
  if (page === undefined || !sourced.has(page)) return undefined;
  return page;
}

/** A generated card and what has been decided about it. */
export interface StagedRow {
  /** Stable for the row's life. The pile used to be keyed by array index,
   *  which a discard in the middle quietly reassigned. */
  id: string;
  card: GeneratedCard;
  keep: boolean;
  saved: boolean;
  /** The rubric's judgement. Absent while it runs and when it could not run:
   *  an unjudged card is not a passing one. */
  verdict?: CardVerdict;
  /** The row this replaced, and how — a fix drops its parent, never deletes it. */
  parentId?: string;
  origin: CardOrigin;
  /** The ledger concept this card was generated for, when one was named. */
  conceptId?: string;
  /** Questions and flashcards share a notebook, so each row knows which it is. */
  cardType: GeneratedCardType;
  /** The notebook source it came from; null for cards from before notebooks. */
  sourceKey: string | null;
}

export interface AddOptions {
  cardType?: GeneratedCardType;
  sourceKey?: string | null;
}

export interface SessionSource {
  kind: AiSourceKind;
  ref: string;
  /** The PDF's hash, which the concept ledger is keyed by. */
  hash: string | null;
  selectedIds: string[];
}

const EMPTY_SOURCE: SessionSource = {
  kind: "note",
  ref: "",
  hash: null,
  selectedIds: [],
};

/**
 * A generation session: the pile, and where it came from.
 *
 * The pile used to live in the page's own state and was lost the moment you
 * navigated away — a round of generation is minutes of waiting and real money,
 * and leaving the screen threw it away. It is written to the database instead,
 * which is also what lets it reach another device, and what the hub reads.
 *
 * Created by the screen rather than provided app-wide: nothing needs it in
 * memory between visits, because the database is where it lives.
 */
export class AiSession {
  /** Null until the first write — opening the screen leaves nothing behind. */
  id = $state<string | null>(null);
  rows = $state<StagedRow[]>([]);
  /** The conversation: prompts, the rounds they produced, and chat answers.
   *  Append-only — a later round supersedes an earlier one, it never edits it. */
  blocks = $state<ThreadBlock[]>([]);
  /** The type new rows take when the caller does not say. */
  cardType = $state<GeneratedCardType>("basic");
  source = $state<SessionSource>({ ...EMPTY_SOURCE });
  /** Its name and sources; a session from before notebooks gets its one source here on restore. */
  notebook = $state<AiNotebook>({ sources: [] });
  /** The deck this session last saved to, so a reopened session saves there again. */
  deckId = $state<string | null>(null);

  private counter = 0;
  private blockCounter = 0;
  /** When each prompt or answer was actually made. Kept beside the thread
   *  because a block carries no time of its own, and deriving it at save time
   *  would stamp the whole conversation with the moment it was last written. */
  private saidAt = new Map<string, string>();
  /** Rows taken off the pile (Clear, Undo) since the last write; stored as discarded. */
  private dropped = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Rows in a round a later refinement replaced.
   *
   * Derived, never stored — the same reason core derives the block ids. Marking
   * the rows instead would write them to the database as "discarded", and a
   * round the app collapsed is not a card the reader turned down: it would put
   * the keep rate on the floor with decisions nobody made.
   */
  get supersededRowIds(): Set<string> {
    const gone = supersededIds(this.blocks);
    const out = new Set<string>();
    for (const b of this.blocks) {
      if (b.kind === "result" && gone.has(b.id))
        for (const id of b.rowIds) out.add(id);
    }
    return out;
  }

  /** Cards kept and not yet written to the vault — what Save would write. The
   *  header says a superseded round is collapsed, so Save must not offer it. */
  get pending(): StagedRow[] {
    const gone = this.supersededRowIds;
    return this.rows.filter((r) => r.keep && !r.saved && !gone.has(r.id));
  }

  get savedCount(): number {
    return this.rows.filter((r) => r.saved).length;
  }

  add(
    card: GeneratedCard,
    origin: CardOrigin = "generate",
    blockId?: string,
    conceptId?: string,
    options: AddOptions = {}
  ): StagedRow {
    const row: StagedRow = {
      id: `gen-${this.counter++}`,
      card,
      keep: true,
      saved: false,
      origin,
      cardType: options.cardType ?? this.cardType,
      sourceKey: options.sourceKey ?? null,
      ...(conceptId ? { conceptId } : {}),
    };
    this.rows = [...this.rows, row];
    if (blockId) this.attach(blockId, row.id);
    return row;
  }

  /** Put a row in a round. Children of a fix sit directly after the row they
   *  replaced, so the thread reads in the order the cards were proposed. */
  attach(blockId: string, rowId: string, afterRowId?: string): void {
    this.blocks = this.blocks.map((b) => {
      if (b.id !== blockId || b.kind !== "result") return b;
      return {
        ...b,
        rowIds: afterRowId
          ? insertAfter(b.rowIds, afterRowId, [rowId])
          : [...b.rowIds, rowId],
      };
    });
  }

  /**
   * Open a round. A prompt over an existing pile refines it — the new round
   * supersedes the last, which collapses rather than being deleted, because
   * what was proposed is still worth being able to look at.
   */
  beginRound(prompt: string, refining: boolean): string {
    // Saved, discarded and captured cards are not refined, so the round to
    // replace is the last with other cards; see docs/AI_WORKBENCH.md.
    const open = new Set(
      this.rows
        .filter((r) => r.keep && !r.saved && !isChatOrigin(r.origin))
        .map((r) => r.id)
    );
    const previous = lastResultBlock(this.blocks, (id) => open.has(id));
    const text = prompt.trim();
    if (text) {
      const promptId = `blk-${this.blockCounter++}`;
      this.saidAt.set(promptId, new Date().toISOString());
      this.blocks = [...this.blocks, { kind: "prompt", id: promptId, text }];
    }
    const id = `blk-${this.blockCounter++}`;
    this.blocks = [
      ...this.blocks,
      {
        kind: "result",
        id,
        rowIds: [],
        replacesId: refining ? previous?.id : undefined,
      },
    ];
    return id;
  }

  /**
   * Start a Studio action: its turn, and the first round it owns. Rounds
   * name their action, so chat that happens meanwhile does not take them.
   */
  beginAction(
    action: AiTurnAction,
    label: string
  ): { actionId: string; turnId: string; resultId: string } {
    const actionId = `blk-${this.blockCounter++}`;
    const turnId = newTurnId();
    this.saidAt.set(actionId, new Date().toISOString());
    const resultId = `blk-${this.blockCounter++}`;
    this.blocks = [
      ...this.blocks,
      { kind: "action", id: actionId, turnId, action, label },
      { kind: "result", id: resultId, rowIds: [], ownerId: actionId },
    ];
    return { actionId, turnId, resultId };
  }

  /** Another round for an action already in the thread, such as the next section of a Questions set. */
  beginOwnedRound(ownerId: string): string {
    const id = `blk-${this.blockCounter++}`;
    this.blocks = [...this.blocks, { kind: "result", id, rowIds: [], ownerId }];
    return id;
  }

  /** Take an action's empty rounds out, and the action too when nothing came of it. */
  dropEmptyAction(actionId: string): void {
    const owned = this.blocks.filter(
      (b) => b.kind === "result" && b.ownerId === actionId
    );
    if (owned.some((b) => b.kind === "result" && b.rowIds.length > 0)) {
      this.blocks = this.blocks.filter(
        (b) =>
          !(
            b.kind === "result" &&
            b.ownerId === actionId &&
            b.rowIds.length === 0
          )
      );
      return;
    }
    this.blocks = this.blocks.filter(
      (b) =>
        b.id !== actionId && !(b.kind === "result" && b.ownerId === actionId)
    );
  }

  /** Record what chat answered, so the thread keeps the question and the reply
   *  together rather than only the question. */
  addAnswer(
    text: string,
    pages: number[],
    gaps: Array<{ term: string; page: number | null }>,
    action?: AiTurnAction,
    read?: ChatRead | null,
    extra?: { beyond?: string; check?: string; cards?: AiCitedCard[] }
  ): string {
    const id = `blk-${this.blockCounter++}`;
    this.saidAt.set(id, new Date().toISOString());
    this.blocks = [
      ...this.blocks,
      {
        kind: "answer",
        id,
        text,
        pages,
        gaps,
        ...(action ? { action } : {}),
        ...(read ? { read } : {}),
        ...(extra?.beyond ? { beyond: extra.beyond } : {}),
        ...(extra?.check ? { check: extra.check } : {}),
        ...(extra?.cards?.length ? { cards: extra.cards } : {}),
      },
    ];
    return id;
  }

  /** Open a question: its prompt goes in the thread, with no empty round under it. */
  /** The last thing in the chat is this question, still without an answer. */
  isAsking(question: string): boolean {
    const last = this.blocks[this.blocks.length - 1];
    return last?.kind === "prompt" && last.text === question;
  }

  beginQuestion(question: string): void {
    this.beginRound(question, false);
    this.blocks = this.blocks.filter(
      (b) => b.kind !== "result" || b.rowIds.length > 0
    );
  }

  /** Earlier questions with their answers, for a follow-up to be read against; cited cards carry the numbers `decks` send them under. */
  chatHistory(decks: readonly AskedDeck[] = []): ChatTurn[] {
    const turns: ChatTurn[] = [];
    let question = "";
    for (const block of this.blocks) {
      if (block.kind === "prompt") question = block.text;
      else if (block.kind === "answer" && question) {
        const said = turnAnswerText(block);
        turns.push({ question, answer: block.cards ? renumberCards(said, block.cards, decks) : said });
        question = "";
      }
    }
    return turns;
  }

  /**
   * Keep an answer as a card: the question on the front, the answer on the back,
   * at the first page it cited. Answering twice returns the card already made,
   * since a reopened thread carries no record of what an answer became.
   */
  captureAnswer(blockId: string): StagedRow | null {
    const at = this.blocks.findIndex((b) => b.id === blockId);
    const block = at === -1 ? undefined : this.blocks[at];
    if (!block || block.kind !== "answer") return null;
    const asked = this.blocks
      .slice(0, at)
      .reverse()
      .find((b) => b.kind === "prompt");
    if (!asked || asked.kind !== "prompt") return null;
    const back = withoutCardCitations(block.text);
    const existing = this.rows.find(
      (r) =>
        r.origin === "chat_capture" &&
        r.card.front === asked.text &&
        r.card.back === back
    );
    // Its own round of one: the thread shows cards through the round that made them.
    const row =
      existing ??
      this.add(
        {
          front: asked.text,
          back,
          notes: "",
          page: block.pages[0],
        },
        "chat_capture",
        this.beginRound("", false),
        undefined,
        { cardType: "basic", sourceKey: this.answerSource(block.pages, block.cards) }
      );
    this.blocks = this.blocks.map((b) =>
      b.id === blockId && b.kind === "answer" ? { ...b, cardRowId: row.id } : b
    );
    return row;
  }

  /** Remove the chat's questions and answers; the overview and every card stay. */
  clearChat(): void {
    this.blocks = withoutChat(this.blocks);
  }

  /** Keep an answer's outside help as a card of its own, marked so the set shows where it came from. */
  captureBeyond(blockId: string): StagedRow | null {
    const at = this.blocks.findIndex((b) => b.id === blockId);
    const block = at === -1 ? undefined : this.blocks[at];
    if (!block || block.kind !== "answer" || !block.beyond) return null;
    const outside = withoutCardCitations(block.beyond);
    const asked = this.blocks
      .slice(0, at)
      .reverse()
      .find((b) => b.kind === "prompt");
    if (!asked || asked.kind !== "prompt") return null;
    const existing = this.rows.find(
      (r) =>
        r.origin === "chat_beyond" &&
        r.card.front === asked.text &&
        r.card.back === outside
    );
    const row =
      existing ??
      this.add(
        { front: asked.text, back: outside, notes: "" },
        "chat_beyond",
        this.beginRound("", false),
        undefined,
        { cardType: "basic", sourceKey: this.answerSource([]) }
      );
    this.blocks = this.blocks.map((b) =>
      b.id === blockId && b.kind === "answer" ? { ...b, beyondRowId: row.id } : b
    );
    return row;
  }

  /** A cited page belongs to the first ticked PDF, else to the first ticked source cards are made from; an answer from a deck's cards alone to that deck. */
  answerSource(pages: readonly number[], cards?: readonly AiCitedCard[]): string | null {
    if (pages.length === 0 && cards?.length) return cards[0].key;
    const sources = studioSourcesOf(this.notebook.sources);
    const ticked = sources.filter((s) => s.ticked);
    const pdf =
      pages.length > 0 ? ticked.find((s) => s.kind === "pdf") : undefined;
    return (pdf ?? ticked[0] ?? sources[0])?.key ?? null;
  }

  /**
   * The conversation, flattened for storage. Derived from the thread rather
   * than tracked beside it, so the two cannot drift.
   */
  turns(): AiSessionTurn[] {
    return turnsFromThread(
      this.blocks,
      (id) => this.saidAt.get(id),
      new Date().toISOString()
    );
  }

  /**
   * Read a row as a question, or say why it is not one.
   *
   * Derived rather than held: the check is a pure function of the card, so it
   * cannot go stale against an edit. It is written to the database all the same,
   * because the exam setup reads it there and should not have to re-parse every
   * question to find out which ones it can use.
   */
  checkOf(row: StagedRow): McqCheck | null {
    return row.cardType === "mcq" && isQuestionShaped(row.origin)
      ? checkGeneratedMcq(row.card)
      : null;
  }

  /** What would render wrongly on the card, checked the way the card renderer typesets math. */
  formatOf(row: StagedRow): FormatIssue[] {
    return this.formatOfCard(row.card);
  }

  formatOfCard(card: GeneratedCard): FormatIssue[] {
    let issues = formatCache.get(card);
    if (!issues) {
      issues = checkCardFormat(card);
      formatCache.set(card, issues);
    }
    return issues;
  }

  /** Kept, unsaved cards with formatting faults, outside replaced rounds. */
  get misformatted(): StagedRow[] {
    const gone = this.supersededRowIds;
    return this.rows.filter(
      (r) =>
        r.keep && !r.saved && !gone.has(r.id) && this.formatOf(r).length > 0
    );
  }

  /** Questions that did not come back as questions. Still on the table: a card
   *  the reader chose to keep is theirs to fix, not ours to drop. */
  get unusable(): StagedRow[] {
    const gone = this.supersededRowIds;
    return this.rows.filter(
      (r) =>
        r.keep &&
        !r.saved &&
        !gone.has(r.id) &&
        this.checkOf(r)?.valid === false
    );
  }

  /** What Save writes: the pending rows less the unusable questions, which stay on the table. */
  get saveable(): StagedRow[] {
    return this.pending.filter(
      (r) => this.checkOf(r)?.valid !== false && !mayBeWrong(r.verdict)
    );
  }

  /** Attach a round's verdicts. Cards the pass did not judge stay unjudged. */
  applyVerdicts(verdicts: readonly CardVerdict[], sent?: ReadonlyMap<string, GeneratedCard>): void {
    const byId = new Map(verdicts.map((v) => [v.id, v]));
    this.rows = this.rows.map((r) => {
      const next = byId.get(r.id);
      // Changed since it was sent: the verdict is about its old text.
      const was = sent?.get(r.id);
      if (!next || (was && (was.front !== r.card.front || was.back !== r.card.back))) return r;
      return { ...r, verdict: next };
    });
  }

  /** Take over what the check made of cards as they were `sent`: corrected text, and marks on what is still in doubt.
   *  A card saved or changed since then stays as it is. */
  applyOutcomes(outcomes: readonly CardOutcome[], sent: ReadonlyMap<string, GeneratedCard>): void {
    const byId = new Map(outcomes.map((o) => [o.id, o]));
    const same = (row: StagedRow, was: GeneratedCard | undefined): boolean =>
      was?.front === row.card.front && was.back === row.card.back && was.notes === row.card.notes;
    this.rows = this.rows.map((r) => {
      const card = byId.get(r.id)?.card;
      return card && !r.saved && same(r, sent.get(r.id)) ? { ...r, card, verdict: undefined } : r;
    });
    const now = new Map(outcomes.map((o) => [o.id, o.card ?? sent.get(o.id)]));
    this.applyVerdicts(
      outcomes.flatMap((o) => (o.verdict ? [o.verdict] : [])),
      new Map([...now].flatMap(([id, card]) => (card ? [[id, card] as const] : [])))
    );
  }

  /** The person looked at a flagged card and keeps it as it is. */
  keepAsIs(id: string): void {
    this.rows = this.rows.map((r) =>
      r.id === id ? { ...r, verdict: undefined, keep: true } : r
    );
  }

  /** Flagged cards still on the table. A card already discarded needs no
   *  attention, whatever the rubric thought of it. */
  get flagged(): StagedRow[] {
    return this.rows.filter(
      (r) => r.keep && !r.saved && r.verdict?.verdict === "flagged"
    );
  }

  /** Record what a card replaced. Lineage is set after the child exists, so the
   *  child's id is the one the thread and the database will both use. */
  setParent(id: string, parentId: string): void {
    this.rows = this.rows.map((r) => (r.id === id ? { ...r, parentId } : r));
  }

  /**
   * Take a fix back: the original returns to the pile and its replacements
   * leave it.
   *
   * A child already saved is dropped rather than removed. The card is in the
   * vault by then, and a pile that quietly forgot it would misrepresent what
   * this session produced.
   */
  undoFix(parentId: string): void {
    for (const r of this.rows)
      if (r.parentId === parentId && !r.saved) this.dropped.add(r.id);
    this.rows = this.rows
      .map((r) => (r.id === parentId ? { ...r, keep: true } : r))
      .filter((r) => r.parentId !== parentId || r.saved)
      .map((r) =>
        r.parentId === parentId && r.saved ? { ...r, keep: false } : r
      );
    this.blocks = pruneBlocks(this.blocks, new Set(this.rows.map((r) => r.id)));
    this.blocks = this.blocks.map((b) =>
      b.kind === "result"
        ? {
            ...b,
            rowIds: b.rowIds.filter((id) => this.rows.some((r) => r.id === id)),
          }
        : b
    );
  }

  setKeep(id: string, keep: boolean): void {
    this.rows = this.rows.map((r) => (r.id === id ? { ...r, keep } : r));
  }

  /** Keep or discard many unsaved rows at once; returns what changed, for an undo. */
  setKeepMany(ids: ReadonlySet<string>, keep: boolean): Map<string, boolean> {
    const before = new Map<string, boolean>();
    this.rows = this.rows.map((r) => {
      if (!ids.has(r.id) || r.saved || r.keep === keep) return r;
      before.set(r.id, r.keep);
      return { ...r, keep };
    });
    return before;
  }

  /** Put back what `setKeepMany` changed; a card saved since stays as it is. */
  restoreKeep(before: ReadonlyMap<string, boolean>): void {
    this.rows = this.rows.map((r) => {
      const keep = before.get(r.id);
      return keep === undefined || r.saved ? r : { ...r, keep };
    });
  }

  /** Saved is terminal: the card is in the vault now, and nothing walks it back. */
  markSaved(ids: ReadonlySet<string>): void {
    this.rows = this.rows.map((r) =>
      ids.has(r.id) ? { ...r, saved: true } : r
    );
  }

  /** Empty the pile, keeping the session so its saved tally survives. Prompts
   *  and answers stay: they are the conversation, not a view of the pile. */
  clear(): void {
    for (const r of this.rows) if (!r.saved) this.dropped.add(r.id);
    this.rows = this.rows.filter((r) => r.saved);
    this.blocks = pruneBlocks(this.blocks, new Set(this.rows.map((r) => r.id)));
  }

  /** Leave this session for another: nothing of it stays in memory. */
  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.id = null;
    this.rows = [];
    this.blocks = [];
    this.counter = 0;
    this.blockCounter = 0;
    this.saidAt.clear();
    this.dropped.clear();
    this.cardType = "basic";
    this.deckId = null;
    this.notebook = { sources: [] };
  }

  /** Remember the note a save went to. */
  savedTo(path: string): void {
    this.deckId = generateDeckId(path);
  }

  /** The cards of the round the given one replaces, for the model to rewrite. */
  replacedCards(blockId: string): GeneratedCard[] | undefined {
    const block = this.blocks.find((b) => b.id === blockId);
    if (block?.kind !== "result" || !block.replacesId) return undefined;
    const replaced = this.blocks.find((b) => b.id === block.replacesId);
    if (replaced?.kind !== "result") return undefined;
    const cards = this.rows
      .filter((r) => replaced.rowIds.includes(r.id))
      .map((r) => r.card);
    return cards.length > 0 ? cards : undefined;
  }

  /** Write the whole pile. One snapshot rather than a stream of mutations, so
   *  a row's latest state always wins over what was stored a moment ago. */
  async persist(db: IDatabaseService): Promise<void> {
    if (this.rows.length === 0 && !this.id) return;
    const existing = this.id;
    const sessionId = existing ?? (await this.create(db));
    if (existing) {
      await db.updateAiSession(existing, {
        ...this.sourceColumns(),
        turns: this.turns(),
        ...(this.hasNotebook()
          ? { notebook: $state.snapshot(this.notebook) }
          : {}),
        // Only once the session has saved somewhere; an unsaved one keeps what it had.
        deckId: this.deckId ?? undefined,
      });
    }
    const superseded = this.supersededRowIds;
    await db.createAiStagedCards(
      this.rows.map((row) => {
        const mcq = this.checkOf(row);
        return {
          id: `${sessionId}:${row.id}`,
          sessionId,
          front: row.card.front,
          back: row.card.back,
          notes: row.card.notes,
          cardType: row.cardType,
          sourceKey: row.sourceKey,
          options: mcq?.valid && mcq.mcq ? mcq.mcq.options.map((o) => o.text) : null,
          correct: mcq?.valid && mcq.mcq ? mcq.mcq.correct : null,
          explanation: mcq?.valid && mcq.mcq ? mcq.mcq.explanation : null,
          valid: mcq === null ? null : mcq.valid,
          sourcePage: row.card.page ?? null,
          sectionIdx: row.card.section ?? null,
          conceptId: row.conceptId ?? null,
          status: row.saved
            ? "saved"
            : superseded.has(row.id)
              ? "superseded"
              : row.keep
                ? "kept"
                : "discarded",
          rubricVerdict: row.verdict?.verdict ?? null,
          rubricCodes: row.verdict?.codes ?? [],
          fixProposal: row.verdict?.fix || null,
          parentId: row.parentId ? `${sessionId}:${row.parentId}` : null,
          origin: row.origin,
          dedupHash: generatedCardId(row.card),
        };
      })
    );
    // Left as kept, a cleared or undone card would still count in the hub and come back on reopen.
    const dropped = [...this.dropped];
    for (const rowId of dropped) {
      await db.updateAiStagedCard(`${sessionId}:${rowId}`, {
        status: "discarded",
      });
      this.dropped.delete(rowId);
    }
  }

  /** Store the session even with an empty pile, so another screen can capture into it. */
  async ensureStored(db: IDatabaseService): Promise<string> {
    const id = this.id ?? (await this.create(db));
    await this.persist(db);
    return id;
  }

  private hasNotebook(): boolean {
    return this.notebook.sources.length > 0 || Boolean(this.notebook.name);
  }

  /** The columns older builds read: a notebook's first source, else the session's own. */
  private sourceColumns(): {
    sourceKind: AiSourceKind;
    sourceRef: string;
    sourceHash: string | null;
    selectedIds: string[];
  } {
    if (this.notebook.sources.length > 0)
      return primarySourceColumns($state.snapshot(this.notebook.sources));
    return {
      sourceKind: this.source.kind,
      sourceRef: this.source.ref,
      sourceHash: this.source.hash,
      selectedIds: this.source.selectedIds,
    };
  }

  private async create(db: IDatabaseService): Promise<string> {
    const id = await db.createAiSession({
      ...this.sourceColumns(),
      notebook: this.hasNotebook() ? $state.snapshot(this.notebook) : null,
      deckId: this.deckId,
      profileId: null,
      model: null,
      spendCents: 0,
      turns: this.turns(),
      archived: false,
    });
    this.id = id;
    return id;
  }

  /** Coalesced, because a streaming round would otherwise write once per card. */
  schedulePersist(db: IDatabaseService, delayMs = 400): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.persist(db).catch((error) => {
        console.warn("Could not store the generation session:", error);
      });
    }, delayMs);
  }

  /** Reopen a stored session. Discarded cards come back too: a dropped card is
   *  still evidence of what was proposed. */
  async restore(db: IDatabaseService, id: string): Promise<boolean> {
    const session = await db.getAiSession(id);
    if (!session) return false;
    const cards = await db.getAiStagedCards(id);
    this.id = session.id;
    this.deckId = session.deckId;
    this.source = {
      kind: session.sourceKind,
      ref: session.sourceRef,
      hash: session.sourceHash,
      selectedIds: session.selectedIds,
    };
    this.notebook = {
      ...(session.notebook?.name ? { name: session.notebook.name } : {}),
      sources: notebookSources(session),
      ...(session.notebook?.answers ? { answers: session.notebook.answers } : {}),
    };
    if (cards.some((c) => c.cardType === "mcq")) this.cardType = "mcq";
    // A row keeps the id it was stored under, so the next write replaces it
    // rather than copying it; new rows are numbered past every restored one.
    const ids = cards.map((card) => localRowId(session.id, card.id));
    this.counter = nextRowCounter(ids);
    const rows: StagedRow[] = cards.map((card, i) => ({
      id: ids[i],
      card: {
        front: card.front,
        back: card.back,
        notes: card.notes,
        page: card.sourcePage ?? undefined,
        section: card.sectionIdx ?? undefined,
      },
      // A saved card was kept; restoring it as not kept would draw it as discarded.
      keep: card.status !== "discarded",
      saved: card.status === "saved",
      verdict:
        card.rubricVerdict === null
          ? undefined
          : {
              id: ids[i],
              verdict: card.rubricVerdict,
              codes: card.rubricCodes,
              fix: card.fixProposal ?? "",
            },
      parentId: card.parentId
        ? localRowId(session.id, card.parentId)
        : undefined,
      origin: card.origin,
      cardType: card.cardType === "mcq" ? "mcq" : "basic",
      sourceKey: card.sourceKey ?? null,
      ...(card.conceptId ? { conceptId: card.conceptId } : {}),
    }));
    // The thread comes back from the turn log with its rounds, so a replaced
    // round stays replaced and a cleared card stays out of the pile.
    this.blockCounter = 0;
    this.saidAt.clear();
    const loose = new Set(
      ids.filter((_, i) => cards[i].status !== "discarded")
    );
    this.blocks = threadFromTurns(
      session.turns,
      ids,
      () => `blk-${this.blockCounter++}`,
      loose
    );
    const said = this.blocks.filter((b) => b.kind !== "result");
    said.forEach((b, i) => {
      const at = session.turns[i]?.at;
      if (at) this.saidAt.set(b.id, at);
    });
    const placed = new Set(
      this.blocks.flatMap((b) => (b.kind === "result" ? b.rowIds : []))
    );
    this.rows = rows.filter((row) => placed.has(row.id));
    this.relinkCaptures();
    return true;
  }

  /** The turn log keeps no record of what an answer became; the captured card does. */
  private relinkCaptures(): void {
    let asked = "";
    this.blocks = this.blocks.map((b) => {
      if (b.kind === "prompt") asked = b.text;
      if (b.kind !== "answer") return b;
      const row = b.cardRowId
        ? undefined
        : this.rows.find(
            (r) =>
              r.origin === "chat_capture" &&
              r.card.front === asked &&
              r.card.back === withoutCardCitations(b.text)
          );
      const outside =
        b.beyondRowId || !b.beyond
          ? undefined
          : this.rows.find(
              (r) =>
                r.origin === "chat_beyond" &&
                r.card.front === asked &&
                r.card.back === withoutCardCitations(b.beyond ?? "")
            );
      return row || outside
        ? {
            ...b,
            ...(row ? { cardRowId: row.id } : {}),
            ...(outside ? { beyondRowId: outside.id } : {}),
          }
        : b;
    });
  }

  /** The newest session over this source, so returning to a PDF resumes it. */
  static async newestFor(
    db: IDatabaseService,
    ref: string
  ): Promise<string | null> {
    const sessions = await db.getAiSessions(false);
    return sessions.find((s) => s.sourceRef === ref)?.id ?? null;
  }

  /** The newest notebook made over this note alone, so the note's AI actions return to it. */
  static async newestForNote(
    db: IDatabaseService,
    path: string
  ): Promise<string | null> {
    const key = sourceKeyFor("note", path, null);
    const sessions = await db.getAiSessions(false);
    return (
      sessions.find((s) => {
        const sources = s.notebook?.sources;
        if (sources) return sources.length === 1 && sources[0].key === key;
        return s.sourceKind === "note" && s.sourceRef === path;
      })?.id ?? null
    );
  }

  /** The newest notebook made over this deck alone, so "Ask about these cards" returns to it. */
  static async newestForDeck(db: IDatabaseService, scope: string): Promise<string | null> {
    const sessions = await db.getAiSessions(false);
    return sessions.find((s) => s.notebook?.sources.length === 1 && s.notebook.sources[0].key === scope)?.id ?? null;
  }

  /** The newest session over this document, however it was named when attached. */
  static async newestForHash(
    db: IDatabaseService,
    hash: string
  ): Promise<string | null> {
    const sessions = await db.getAiSessions(false);
    return sessions.find((s) => s.sourceHash === hash)?.id ?? null;
  }

  /**
   * The session last worked on, whatever its source. Live sessions come back
   * most-recently-touched first, so this is the one you were in.
   *
   * Without it a pile with no source attached — a plain prompt — was written to
   * the database and then never read back, which is the same as losing it.
   */
  static async newest(db: IDatabaseService): Promise<string | null> {
    return (await db.getAiSessions(false))[0]?.id ?? null;
  }
}
