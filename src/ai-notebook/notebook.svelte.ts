import type { App } from "obsidian";
import { SvelteMap } from "svelte/reactivity";
import {
  CHAT_SOURCE_CHARS,
  mapReading,
  type ChatRead,
  type PdfOcrCache,
  type ReadingUnit,
  vectorFileId,
  pdfPageImager,
  AiError,
  EXAMS_PROFILE_ID,
  DECKS_OCR,
  I18n,
  NOTHING_TO_READ,
  NotebookHolds,
  OVERVIEW_QUESTION,
  OVERVIEW_QUESTION_DECK,
  OVERVIEW_QUESTION_NO_CARDS,
  ThinkingBuffer,
  actionCardType,
  actionForm,
  actionInstruction,
  actionLabel,
  addReading,
  aiConceptId,
  askedDecks,
  buildConceptRows,
  cardTypeOfForm,
  cardsCredits,
  chapterIdsForPages,
  chatItems,
  checkedQuestionCount,
  chunkLabel,
  citedCards,
  continuationCards,
  deckChatSource,
  deckKnownCards,
  deckNotebookSource,
  deckOverviewSource,
  deckReadingUnits,
  deckSourceCards,
  findingOf,
  fixActionFor,
  fixInstructionFor,
  formatIssueSummary,
  generatedCardId,
  getExamDeckTag,
  isCrammed,
  isDeckSource,
  isScenarioCard,
  latestOverview,
  mayBeWrong,
  missedMost,
  offersContinue,
  originForFix,
  passageSource,
  pdfReading,
  photoReading,
  planChunks,
  questionAboutCards,
  questionCredits,
  readDeckSource,
  readingLength,
  repairCardFormat,
  SCENARIO_KEEP_FORM,
  sessionName,
  shouldChunk,
  sourceTitle,
  studioSets,
  studioSourcesOf,
  suggestedCard,
  textReading,
  tickedSources,
  topicCredits,
  unitsOfCards,
  wordingOf,
  worthOf,
  chatAnswerOptions,
  type AiCitedCard,
  type AiNotebookAmount,
  type AiNotebookAnswers,
  type AiSession as StoredAiSession,
  type AiNotebookSource,
  type AiQuestionSection,
  type ChatAnswerOptions,
  type TurnRanker,
  type AiTurnAction,
  type AskedDeck,
  type CardFinding,
  type CardVerdict,
  type CardOutcome,
  type CheckSource,
  type CheckedCard,
  type ConceptCard,
  type ConceptRow,
  type DeckSourceCard,
  type FixAction,
  type GenerateHandlers,
  type GenerateResult,
  type GeneratedCard,
  type GeneratedCardType,
  type GenerationForm,
  type GenerationStage,
  type OcrRunner,
  type QualityFinding,
  type PassageText,
  type PdfParseMode,
  type ReadingSize,
  type SourceConcept,
  type StudioSet,
  type ThreadBlock,
} from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { AiGeneratorOptions } from "../components/ai-generator-types";
import type { GeneratorSaveRequest } from "../components/generator-save";
import type { SaveFormat } from "../services/FlashcardComposer";
import { buildSectionPages, pdfDrawingOps, renderPageImage } from "../utils/pdf";
import type { ProCredits } from "./credits.svelte";
import { AiSession, claimedPage, type StagedRow } from "./session.svelte";
import { SourceStore } from "./sources.svelte";

export interface RunState {
  actionId: string;
  label: string;
  cardType: GeneratedCardType;
  stage: GenerationStage | null;
  partial: GeneratedCard | null;
  thinking: string;
  progressAt: number;
  made: number;
  section: { index: number; total: number; title: string } | null;
}

/** A card sent to the chat to be changed, and what came back. Kept for this visit only. */
export interface CardTalk {
  id: string;
  setId: string;
  rowId: string;
  n: number;
  front: string;
  said: string;
  /** The chat entry it follows; null before the first. */
  afterId: string | null;
  status: "busy" | "ready" | "failed" | "replaced" | "kept";
  cards: GeneratedCard[];
  split: boolean;
  error?: string;
  childIds?: string[];
}

/** The card attached to the chat's message box. */
export interface CardRef {
  setId: string;
  rowId: string;
  n: number;
  total: number;
}

export interface ListRows {
  check: StagedRow[];
  worth: StagedRow[];
  ready: StagedRow[];
  skipped: StagedRow[];
  saved: StagedRow[];
}

export interface SetOutcome {
  error?: string;
  /** The run ended because the credits ran out. */
  noCredits?: boolean;
  stopped?: boolean;
  nothingNew?: boolean;
  offer?: boolean;
}

export interface CoverageState {
  concepts: Array<SourceConcept & { id?: string }>;
  extracted: Set<number>;
  busy: boolean;
  progress: { done: number; total: number; found: number } | null;
  error: string | null;
}

export type SaveDestination =
  | {
      kind: "new";
      folder: string;
      name: string;
      format: SaveFormat;
      profileId: string;
    }
  | { kind: "append"; filePath: string; format: SaveFormat };

export interface SaveResult {
  ok: boolean;
  error?: string;
  count: number;
  skipped: number;
  elsewhere: number;
  filePath?: string;
}

/** How a question is asked, beyond its words. */
export interface AskOptions {
  /** Reads a long source's map rather than a few of its parts. */
  whole?: boolean;
  /** Answered as the sources stand, without the notebook's answer options. */
  plain?: boolean;
  /** The cards it is about, by flashcard id. */
  cards?: readonly string[];
  /** The question as sent, when it reads differently in the thread. */
  sent?: string;
}

/** A card the next question is about, put in the message box as "Card 34: ". */
export interface AboutCard {
  id: string;
  /** The deck source it belongs to. */
  key: string;
  n: number;
}

const EMPTY_COVERAGE: CoverageState = {
  concepts: [],
  extracted: new Set(),
  busy: false,
  progress: null,
  error: null,
};
const OVERVIEW_CHARS = 24_000;

/** Whether the backend refused a request because no credits are left. */
function ranOut(e: unknown): boolean {
  return e instanceof AiError && e.code === "no_credits";
}

/** Pages already transcribed, read from the cache; the rest are left untranscribed. */
async function cachedPages(
  cache: PdfOcrCache,
  hash: string,
  model: string,
  pages: number[]
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (const p of pages) {
    const text = await cache.get(hash, model, p);
    if (text !== null) out.set(p, text);
  }
  return out;
}

/** Shared by every notebook screen: work can end after the screen that started it was left. */
const holds = new NotebookHolds<NotebookController>();
/** Where a new card is: waiting for the check, in it, or through, its correction included. */
type CheckStep = "written" | "checking" | "through";
/** New cards on their way through the check, by notebook. */
const checks = new SvelteMap<string, ReadonlyMap<string, CheckStep>>();
const NO_CHECKS: ReadonlyMap<string, CheckStep> = new Map();

/** Verdicts on cards as they were sent, for whichever copy of the notebook takes them. */
function judged(verdicts: readonly CardVerdict[], cards: ReadonlyArray<Pick<CheckedCard, "id" | "card">>): (session: AiSession) => void {
  const sent = new Map(cards.map(({ id, card }) => [id, card]));
  return (session) => session.applyVerdicts(verdicts, sent);
}

/** What the check made of cards as they were sent, likewise. */
function outcomesFor(outcomes: readonly CardOutcome[], cards: readonly CheckedCard[]): (session: AiSession) => void {
  const sent = new Map(cards.map(({ id, card }) => [id, card]));
  return (session) => session.applyOutcomes(outcomes, sent);
}

function setChecks(notebook: string, ids: readonly string[], step: CheckStep): void {
  const next = new Map(checks.get(notebook));
  for (const id of ids) next.set(id, step);
  checks.set(notebook, next);
}

/** Forgets a notebook's cards once every one of them is through. */
function closeChecks(notebook: string): void {
  if ([...(checks.get(notebook) ?? NO_CHECKS).values()].every((step) => step === "through")) checks.delete(notebook);
}

/** An open notebook and everything that runs against it; the panels read and call this. */
export class NotebookController {
  readonly session = new AiSession();
  readonly store: SourceStore;

  run = $state<RunState | null>(null);
  queue = $state<AiTurnAction[]>([]);
  outcomes = $state<Record<string, SetOutcome>>({});
  asking = $state(false);
  overviewBusy = $state(false);
  chatError = $state<string | null>(null);
  /** The last question was refused for want of credits. */
  chatNoCredits = $state(false);
  /** The options of the notebook that last set some, for one that has none yet. */
  private lastAnswers = $state<AiNotebookAnswers | null>(null);
  private lastAnswersRead = false;
  critiquing = $state(false);
  fixing = $state<Set<string>>(new Set());
  /** What reading each source comes to, for the estimate before a run. */
  sizes = $state<Record<string, ReadingSize>>({});
  private measuring = new Set<string>();
  coverage = $state<Record<string, CoverageState>>({});
  sourceCards = $state<Record<string, ConceptCard[]>>({});
  error = $state<string | null>(null);
  saving = $state(false);
  model = $state("");
  changing = $state<CardRef | null>(null);
  /** Set by "Ask about this card"; the message box takes it from here. */
  aboutCard = $state<AboutCard | null>(null);
  cardTalk = $state<CardTalk[]>([]);
  private talkSeq = 0;

  /** The screen was left; what still runs is finished without it. */
  private left = false;
  private opened: Promise<boolean> = Promise.resolve(true);
  private readonly working = new Set<Promise<void>>();
  private controller: AbortController | null = null;
  private conceptControllers = new Map<string, AbortController>();
  private thinking = new ThinkingBuffer((text) => {
    if (this.run) this.run = { ...this.run, thinking: text };
  });

  constructor(
    readonly app: App,
    private readonly db: IDatabaseService,
    readonly svc: AiGeneratorOptions,
    private readonly ownerDocument: () => Document | undefined
  ) {
    this.model = svc.defaultModel;
    this.store = new SourceStore({
      app,
      readDeck: async (scope) => readDeckSource(db, await svc.scopeTree({ counts: false }), scope),
      keepSourcePdf: svc.keepSourcePdf,
      readSourcePdf: svc.readSourcePdf,
      keepSourceImage: svc.keepSourceImage,
      readSourceImage: svc.readSourceImage,
      ownerDocument,
    });
  }

  // --- Reading ------------------------------------------------------------

  get sources(): AiNotebookSource[] {
    return this.session.notebook.sources;
  }

  get ticked(): AiNotebookSource[] {
    return tickedSources(this.sources);
  }

  /** The sources Studio makes cards from: all but decks. */
  get studioSources(): AiNotebookSource[] {
    return studioSourcesOf(this.sources);
  }

  get studioTicked(): AiNotebookSource[] {
    return studioSourcesOf(this.ticked);
  }

  /** The ticked decks as a question sends them, their numbers running on from deck to deck. */
  private get askedDecks(): AskedDeck[] {
    return askedDecks(
      this.ticked.flatMap((source) => {
        const deck = isDeckSource(source) ? this.store.deck(source.key) : null;
        return deck && deck.cards.length > 0 ? [{ source, name: deck.name, cards: deck.cards }] : [];
      })
    );
  }

  /** The cards missed most in the ticked decks. */
  get missed(): DeckSourceCard[] {
    return missedMost(this.askedDecks.flatMap((d) => d.cards));
  }

  /** The source a card was made from; one that names none belongs to the first source cards are made from. */
  sourceOf(row: StagedRow): AiNotebookSource | undefined {
    return this.sources.find((s) => s.key === row.sourceKey) ?? this.studioSources[0];
  }

  get sets(): StudioSet[] {
    const origins = new Map(this.session.rows.map((r) => [r.id, r.origin]));
    return studioSets(this.session.blocks, (id) => origins.get(id));
  }

  get chat() {
    return chatItems(this.session.blocks);
  }

  get overview(): Extract<ThreadBlock, { kind: "answer" }> | undefined {
    return latestOverview(this.session.blocks);
  }

  titleOr(untitled: string): string {
    const name = this.session.notebook.name;
    if (name) return name;
    const first = this.sources[0];
    return (
      sessionName({
        sourceRef: first ? sourceTitle(first) : "",
        sourceKind: first?.kind,
        turns: this.chat.flatMap((c) =>
          c.kind === "question"
            ? [{ role: "user" as const, text: c.text, at: "" }]
            : []
        ),
      }) ?? untitled
    );
  }

  get savedCount(): number {
    return this.session.savedCount;
  }

  rowsOf(set: StudioSet): StagedRow[] {
    const byId = new Map(this.session.rows.map((r) => [r.id, r]));
    return set.rowIds
      .map((id) => byId.get(id))
      .filter((r): r is StagedRow => r !== undefined);
  }

  /** A set's cards without the originals a fix replaced, which are kept only for undo. */
  liveRows(set: StudioSet): StagedRow[] {
    const replaced = this.replacedIds();
    return this.rowsOf(set).filter((r) => !replaced.has(r.id) || r.saved);
  }

  /** A set's cards as the list shows them, group by group. Replaced originals are left out. */
  listRows(set: StudioSet): ListRows {
    const out: ListRows = { check: [], worth: [], ready: [], skipped: [], saved: [] };
    for (const row of this.liveRows(set)) {
      if (row.saved) out.saved.push(row);
      else if (!row.keep) out.skipped.push(row);
      else if (this.checks.get(row.id) === "checking") out.ready.push(row);
      else if (this.needsLook(row)) out.check.push(row);
      else if (this.worthFor(row)) out.worth.push(row);
      else out.ready.push(row);
    }
    const rank = (row: StagedRow): number =>
      this.findingFor(row) ? 2 : this.wordingFor(row) ? 1 : 0;
    out.check.sort((a, b) => rank(b) - rank(a));
    return out;
  }

  orderedRows(set: StudioSet): StagedRow[] {
    const { check, worth, ready, skipped, saved } = this.listRows(set);
    return [...check, ...worth, ...ready, ...skipped, ...saved];
  }

  replacedIds(): Set<string> {
    return new Set(
      this.session.rows.flatMap((r) => (r.parentId ? [r.parentId] : []))
    );
  }

  setById(id: string): StudioSet | undefined {
    return this.sets.find((s) => s.id === id);
  }

  saveable(set: StudioSet): StagedRow[] {
    const pending = new Set(this.session.saveable.map((r) => r.id));
    return this.rowsOf(set).filter((r) => pending.has(r.id));
  }

  /** Whether someone should look at a card before it is saved. One that is only hardly worth it does not ask for that. */
  needsLook(row: StagedRow): boolean {
    if (!row.keep || row.saved) return false;
    const check = this.session.checkOf(row);
    return (
      row.origin === "chat_beyond" ||
      (row.verdict?.verdict === "flagged" && !worthOf(row.verdict)) ||
      (check !== null && !check.valid) ||
      this.session.formatOf(row).length > 0
    );
  }

  isRunning(setId: string): boolean {
    return this.run?.actionId === setId;
  }

  private get checks(): ReadonlyMap<string, CheckStep> {
    return checks.get(this.session.id ?? "") ?? NO_CHECKS;
  }

  /** Cards of this set are in the check; they are not saved until that is done. */
  isChecking(set: StudioSet): boolean {
    return this.checks.size > 0 && set.rowIds.some((id) => this.checks.get(id) === "checking");
  }

  /** How many of a set's new cards, or exam questions, are through the check; null while none is in it. */
  checkProgress(set: StudioSet): { done: number; total: number } | null {
    if (this.checks.size === 0) return null;
    let done = 0;
    let total = 0;
    for (const row of this.rowsOf(set)) {
      const step = this.checks.get(row.id);
      if (!step) continue;
      const count = Math.max(1, checkedQuestionCount(this.session.checkOf(row)));
      total += count;
      if (step === "through") done += count;
    }
    return this.isChecking(set) || (done > 0 && this.isRunning(set.id)) ? { done, total } : null;
  }

  /** Cards of this set may still turn out wrong, so saving waits. */
  settling(set: StudioSet): boolean {
    return this.isChecking(set) || (this.hosted && this.isRunning(set.id));
  }

  /** On the hosted provider; the others use the model chosen in settings. */
  get hosted(): boolean {
    return this.svc.aiProvider === "decks-pro";
  }

  /** The account's credits; absent with an own key. */
  get credits(): ProCredits | undefined {
    return this.hosted ? this.svc.credits : undefined;
  }

  /** How PDF pages become text: transcribed on the hosted provider, extracted elsewhere. */
  private readFor(
    source: AiNotebookSource,
    signal?: AbortSignal,
    cachedOnly = false
  ): { mode: PdfParseMode; ocr: OcrRunner } {
    const mode: PdfParseMode =
      !this.hosted
        ? "text"
        : this.svc.pdfReading === "transcribe"
          ? "ocr"
          : "auto";
    const doc = this.store.doc(source.key);
    const ocr: OcrRunner = (pages, onEach) => {
      const cache = this.svc.pdfOcr;
      const hash = source.hash;
      if (!cache || !doc || !hash)
        return Promise.resolve(new Map<number, string>());
      const reader = DECKS_OCR;
      if (cachedOnly) return cachedPages(cache, hash, reader, pages);
      return cache.runOcr(
        doc,
        hash,
        reader,
        pages,
        () => onEach?.(),
        signal
      );
    };
    return { mode, ocr };
  }

  // --- Opening ------------------------------------------------------------

  /** Opens the newest notebook made over this note alone, if there is one. */
  async openNoteNotebook(path: string): Promise<boolean> {
    const id = await AiSession.newestForNote(this.db, path);
    return id ? this.open(id) : false;
  }

  /** Opens the newest notebook made over this deck alone, if there is one. */
  async openDeckNotebook(scope: string): Promise<boolean> {
    const id = await AiSession.newestForDeck(this.db, scope);
    return id ? this.open(id) : false;
  }

  async open(id: string): Promise<boolean> {
    if (this.left) return false;
    holds.take(id, this);
    this.opened = this.session.restore(this.db, id);
    if (!(await this.opened)) return false;
    await this.loadSources();
    return true;
  }

  async loadSources(): Promise<void> {
    void this.readLastAnswers();
    await Promise.all(this.sources.map((s) => this.store.ensure(s)));
    this.nameDecks();
    this.syncPrimary();
    await Promise.all(this.sources.map((s) => this.loadKnowledge(s)));
  }

  private async loadKnowledge(source: AiNotebookSource): Promise<void> {
    const key = this.store.conceptKey(source);
    const ledger = this.svc.conceptLedger;
    if (key && ledger) {
      try {
        const { concepts, extracted } = await ledger.load(key);
        this.coverage = {
          ...this.coverage,
          [source.key]: {
            ...EMPTY_COVERAGE,
            concepts,
            extracted: new Set(extracted),
          },
        };
      } catch (e) {
        console.debug("Decks: could not read the concept ledger", e);
      }
    }
    if (source.kind === "pdf" && source.hash) {
      const hash = source.hash;
      const cards = await this.db.getAiCardsForSource(hash).catch(() => []);
      this.sourceCards = { ...this.sourceCards, [hash]: cards };
    }
  }

  /** Makes the next question one about this card, with its deck ticked. */
  askAboutCard(card: AboutCard): void {
    this.changing = null;
    this.tick(card.key);
    this.aboutCard = card;
  }

  /** Ticks a source that is not in use. */
  tick(key: string): void {
    if (this.sources.some((s) => s.key === key && !s.ticked)) this.toggle(key);
  }

  /** Read the ticked decks' cards again, so an answer is about them as they are now. */
  private async refreshDecks(): Promise<void> {
    await Promise.all(this.ticked.filter(isDeckSource).map((s) => this.store.loadDeck(s.key)));
    this.nameDecks();
  }

  /** A renamed deck shows its new name. */
  private nameDecks(): void {
    const renamed = (s: AiNotebookSource): string | null => {
      const name = isDeckSource(s) ? this.store.deck(s.key)?.name : undefined;
      return name && name !== s.ref ? name : null;
    };
    if (!this.sources.some((s) => renamed(s) !== null)) return;
    this.setSources(this.sources.map((s) => ({ ...s, ref: renamed(s) ?? s.ref })));
  }

  release(): void {
    this.left = true;
    this.queue = [];
    this.controller?.abort();
    this.indexController?.abort();
    for (const c of this.conceptControllers.values()) c.abort();
    holds.leave(this);
    // The cards made so far are still compared with their pages, which needs the sources.
    void this.finished().then(() => this.store.release());
  }

  private async finished(): Promise<void> {
    while (this.working.size > 0) await Promise.allSettled([...this.working]);
  }

  /** Work the sources are kept for after the screen was left. */
  private track(work: Promise<void>): Promise<void> {
    const tracked = work.finally(() => this.working.delete(tracked));
    this.working.add(tracked);
    return tracked;
  }

  // --- Storing ------------------------------------------------------------

  /** False once the notebook was opened again after this screen: its copy is older then, and not written. */
  private get latest(): boolean {
    return !this.session.id || holds.isLatest(this.session.id, this);
  }

  private async persistNow(): Promise<void> {
    if (!this.latest) return;
    await this.session
      .ensureStored(this.db)
      .catch((e) => console.warn("Decks: could not store the notebook", e));
  }

  private async persist(): Promise<void> {
    if (this.latest) await this.session.persist(this.db).catch(() => {});
  }

  private persistSoon(): void {
    if (this.latest) this.session.schedulePersist(this.db);
  }

  /** Puts a result into the notebook it is for: here, where it is open now, or in its stored copy. */
  private async deliver(notebook: string | null, change: (session: AiSession) => void): Promise<void> {
    if (!notebook || (this.session.id === notebook && this.latest)) {
      change(this.session);
      return this.persistNow();
    }
    if (await this.deliverToHolder(notebook, change)) return;
    const stored = new AiSession();
    if (!(await stored.restore(this.db, notebook)) || (await this.deliverToHolder(notebook, change))) return;
    change(stored);
    await stored.persist(this.db);
  }

  private async deliverToHolder(notebook: string, change: (session: AiSession) => void): Promise<boolean> {
    const holder = holds.holder(notebook);
    if (!holder || !(await holder.opened) || holder.session.id !== notebook) return false;
    change(holder.session);
    await holder.persistNow();
    return true;
  }

  // --- Sources ------------------------------------------------------------

  private setSources(next: AiNotebookSource[]): void {
    this.session.notebook = { ...this.session.notebook, sources: next };
    this.syncPrimary();
    void this.persistNow();
  }

  private syncPrimary(): void {
    const first = this.sources[0];
    if (!first) return;
    this.session.source = {
      kind: first.kind,
      ref: first.ref,
      hash: first.hash,
      selectedIds: first.selectedIds,
    };
  }

  private async add(source: AiNotebookSource): Promise<void> {
    if (this.sources.some((s) => s.key === source.key)) {
      this.setSources(
        this.sources.map((s) =>
          s.key === source.key ? { ...s, ticked: true } : s
        )
      );
      return;
    }
    this.setSources([...this.sources, source]);
    await this.loadKnowledge(source);
  }

  async addPdf(
    bytes: ArrayBuffer,
    label: string,
    vaultPath: string | null
  ): Promise<void> {
    this.error = null;
    try {
      await this.add(
        await this.store.addPdf(
          bytes,
          label,
          vaultPath,
          new Date().toISOString()
        )
      );
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  async addImages(paths: string[], label: string, files: File[] = []): Promise<void> {
    if (paths.length + files.length === 0) return;
    await this.add(
      await this.store.addImages(paths, label, new Date().toISOString(), files)
    );
  }

  async addNote(path: string): Promise<void> {
    const source = this.store.note(path, new Date().toISOString());
    await this.store.ensure(source);
    await this.add(source);
  }

  /** A deck, folder, tag or custom deck from the picker, by its scope. */
  async addDeck(scope: string): Promise<void> {
    const deck = await this.store.loadDeck(scope);
    if (deck) await this.add(deckNotebookSource(scope, deck.name, new Date().toISOString()));
  }

  toggle(key: string): void {
    this.setSources(
      this.sources.map((s) => (s.key === key ? { ...s, ticked: !s.ticked } : s))
    );
  }

  setPages(key: string, selectedIds: Set<string>): void {
    this.setSources(
      this.sources.map((s) =>
        s.key === key ? { ...s, selectedIds: [...selectedIds] } : s
      )
    );
  }

  remove(key: string): void {
    this.setSources(this.sources.filter((s) => s.key !== key));
    this.store.forget(key);
  }

  /** How chat answers this notebook's free questions. */
  get answers(): ChatAnswerOptions {
    return chatAnswerOptions(this.session.notebook.answers ?? this.lastAnswers);
  }

  setAnswers(options: ChatAnswerOptions): void {
    const answers = chatAnswerOptions(options);
    this.session.notebook = { ...this.session.notebook, answers };
    this.lastAnswers = answers;
    void this.persistNow();
  }

  private async readLastAnswers(): Promise<void> {
    if (this.lastAnswersRead) return;
    this.lastAnswersRead = true;
    const sessions = await this.db.getAiSessions(false).catch((): StoredAiSession[] => []);
    const latest = sessions
      .filter((s) => s.id !== this.session.id && s.notebook?.answers)
      .sort((a, b) => b.touchedAt.localeCompare(a.touchedAt))[0];
    this.lastAnswers = latest?.notebook?.answers ?? null;
  }

  rename(name: string): void {
    const trimmed = name.trim();
    this.session.notebook = {
      ...this.session.notebook,
      name: trimmed || undefined,
    };
    void this.persistNow();
  }

  // --- Credits ------------------------------------------------------------

  private sizeKey(source: AiNotebookSource, pages: readonly number[]): string {
    return `${source.key}|${pages.join(",")}`;
  }

  /** Work out what a source comes to; the pages already transcribed here are not read again. */
  async measure(source: AiNotebookSource): Promise<void> {
    if (!this.credits?.metered) return;
    const pages = this.store.pagesInUse(source);
    const key = this.sizeKey(source, pages);
    if (this.measuring.has(key)) return;
    this.measuring.add(key);
    const size = await this.readingOf(source, pages).catch(() => null);
    this.measuring.delete(key);
    if (size) this.sizes = { ...this.sizes, [key]: size };
  }

  private async readingOf(
    source: AiNotebookSource,
    pages: readonly number[]
  ): Promise<ReadingSize> {
    if (source.kind === "note") return textReading(this.store.get(source.key).text);
    if (source.kind === "photos") return photoReading(this.store.imagesOf(source).length);
    if (isDeckSource(source)) return NOTHING_TO_READ;
    const doc = this.store.doc(source.key);
    if (!doc) return NOTHING_TO_READ;
    const read = this.readFor(source, undefined, true);
    return pdfReading(doc, pages, read.mode, await read.ocr([...pages]));
  }

  /** What a run over these sources reads, or null while one is still being measured. */
  readingFor(sources: readonly AiNotebookSource[]): ReadingSize | null {
    let total = NOTHING_TO_READ;
    for (const source of sources) {
      const size = this.sizes[this.sizeKey(source, this.store.pagesInUse(source))];
      if (!size) return null;
      total = addReading(total, size);
    }
    return total;
  }

  /** Credits a run of flashcards usually takes; null off credits or while measuring. */
  flashcardCredits(
    sources: readonly AiNotebookSource[],
    amount: AiNotebookAmount = "standard"
  ): number | null {
    const estimates = this.credits?.estimates;
    const reading = estimates ? this.readingFor(sources) : null;
    return reading && estimates ? cardsCredits(estimates, reading, amount) : null;
  }

  /** Credits for cards on some of a source's pages; null while it is being measured. */
  pagesCredits(source: AiNotebookSource, pages: number): number | null {
    const size = this.readingFor([source]);
    const estimates = this.credits?.estimates;
    if (!size || size.pages === 0 || !estimates) return null;
    const share = pages / size.pages;
    return cardsCredits(estimates, {
      chars: size.chars * share,
      pages,
      toRead: Math.round(size.toRead * share),
    });
  }

  /** Credits for repeating what made this set; null when there is no estimate for it. */
  moreCredits(set: StudioSet): number | null {
    const estimates = this.credits?.estimates;
    const action = set.action;
    if (!estimates || !action) return null;
    if (action.id === "flashcards") {
      if (action.sources.length === 0) return topicCredits(estimates, action.amount);
      const chosen = this.sources.filter((s) => action.sources.includes(s.key));
      return chosen.length > 0 ? this.flashcardCredits(chosen, action.amount) : null;
    }
    if (action.id === "questions")
      return questionCredits(
        estimates,
        action.sections.reduce((n, s) => n + s.count, 0)
      );
    return null;
  }

  // --- Studio -------------------------------------------------------------

  start(action: AiTurnAction): void {
    this.queue = [...this.queue, action];
    if (!this.run) void this.track(this.drain());
  }

  stop(): void {
    this.queue = [];
    this.controller?.abort();
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0 && !this.run) {
      const [next, ...rest] = this.queue;
      this.queue = rest;
      await this.execute(next);
    }
  }

  private async execute(action: AiTurnAction): Promise<void> {
    const label = actionLabel(action);
    const { actionId, resultId } = this.session.beginAction(action, label);
    const owner =
      action.id === "more"
        ? this.sets.find((s) => s.turnId === action.of)
        : undefined;
    const ownerAction = owner?.action ?? action;
    const cardType = actionCardType(ownerAction);
    this.run = {
      actionId: owner?.id ?? actionId,
      label: owner ? actionLabel(ownerAction) : label,
      cardType,
      stage: null,
      partial: null,
      thinking: "",
      progressAt: Date.now(),
      made: 0,
      section: null,
    };
    this.thinking.reset();
    this.controller = new AbortController();
    const signal = this.controller.signal;
    const outcome: SetOutcome = {};
    let firstRound: string | null = resultId;
    const nextRound = (): string => {
      const id = firstRound ?? this.session.beginOwnedRound(actionId);
      firstRound = null;
      return id;
    };
    const made: Array<{ id: string; form: GenerationForm }> = [];
    const compared: Array<Promise<void>> = [];
    let from = 0;
    let reading: { source: AiNotebookSource | null; context?: string } | null = null;
    const compareNew = (): void => {
      const ids = made.slice(from).map((m) => m.id);
      from = made.length;
      if (reading && ids.length > 0)
        compared.push(this.track(this.compare(ids, reading.source, reading.context)));
    };
    try {
      for (const step of this.plan(action, owner)) {
        if (signal.aborted) break;
        if (step.section && this.run)
          this.run = { ...this.run, section: step.section };
        const form = step.form ?? cardType;
        reading = step;
        const result = await this.generate(step.source, nextRound(), {
          ask: step.ask,
          form,
          only: step.only,
          conceptId: step.conceptId,
          existing: owner ? this.rowsOf(owner) : undefined,
          context: step.context,
          onRow: (id) => {
            made.push({ id, form });
            if (this.hosted && this.session.id) setChecks(this.session.id, [id], "written");
          },
        });
        compareNew();
        if (result.error) {
          outcome.error = result.error;
          outcome.noCredits = result.noCredits;
          break;
        }
        outcome.offer = offersContinue(result.result ?? {});
      }
    } catch (e) {
      if (!signal.aborted) {
        outcome.error = this.describe(e);
        outcome.noCredits = ranOut(e);
      }
    } finally {
      compareNew();
      if (signal.aborted) outcome.stopped = true;
      if (made.length === 0) {
        this.session.dropEmptyAction(actionId);
        if (!outcome.error && !outcome.stopped) outcome.nothingNew = true;
      }
      this.outcomes = { ...this.outcomes, [owner?.id ?? actionId]: outcome };
      this.run = null;
      this.controller = null;
      closeChecks(this.session.id ?? "");
      await this.persist();
      for (const form of this.hosted ? [] : new Set(made.map((m) => m.form))) {
        this.critique(
          made.filter((m) => m.form === form).map((m) => m.id),
          form
        );
      }
      void Promise.all(compared).then(() => this.credits?.reload());
      if (!this.left) for (const source of this.ticked) void this.measure(source);
    }
  }

  private plan(
    action: AiTurnAction,
    owner: StudioSet | undefined
  ): Array<{
    source: AiNotebookSource | null;
    ask: string;
    only?: Set<string>;
    conceptId?: string;
    context?: string;
    section?: { index: number; total: number; title: string };
    form?: GenerationForm;
  }> {
    const find = (key: string | null) =>
      (key ? this.studioSources.find((s) => s.key === key) : undefined) ??
      this.studioTicked[0] ??
      this.studioSources[0];
    switch (action.id) {
      case "flashcards": {
        const keys = new Set(action.sources);
        const chosen = this.studioSources.filter((s) => keys.has(s.key));
        const ask = actionInstruction(action);
        if (action.sources.length === 0) return [{ source: null, ask }];
        return (chosen.length > 0 ? chosen : this.studioTicked).map((source) => ({
          source,
          ask,
        }));
      }
      case "questions": {
        const source = find(action.sourceKey);
        if (!source) return [];
        return action.sections.map((section: AiQuestionSection, i) => ({
          source,
          ask: actionInstruction(action, section),
          only: new Set([section.id]),
          section: {
            index: i + 1,
            total: action.sections.length,
            title: section.title,
          },
          form: actionForm(action, section),
        }));
      }
      case "fill_gaps": {
        const source = find(action.sourceKey);
        if (!source) return [];
        const pages = [
          ...new Set([
            ...action.pages,
            ...action.ideas.flatMap((i) => (i.page ? [i.page] : [])),
          ]),
        ];
        const known = action.ideas.every((i) => i.page !== null);
        return [
          {
            source,
            ask: actionInstruction(action),
            only:
              source.kind === "pdf" && known && pages.length > 0
                ? this.chaptersFor(source, pages)
                : undefined,
            conceptId:
              action.ideas.length === 1 ? action.ideas[0].conceptId : undefined,
          },
        ];
      }
      case "misses": {
        const source = find(action.sourceKey);
        if (!source) return [];
        return [
          {
            source,
            ask: actionInstruction(action),
            only:
              source.kind === "pdf" && action.pages.length > 0
                ? this.chaptersFor(source, action.pages)
                : undefined,
          },
        ];
      }
      case "passage": {
        const source = find(action.sourceKey);
        if (!source) return [];
        return [
          { source, ask: actionInstruction(action), context: action.text },
        ];
      }
      case "more":
        if (!owner?.action)
          return this.studioTicked.map((source) => ({ source, ask: "" }));
        return this.plan(owner.action, undefined);
      case "overview":
        return [];
    }
  }

  private chaptersFor(
    source: AiNotebookSource,
    pages: number[]
  ): Set<string> | undefined {
    const ids = chapterIdsForPages(this.store.get(source.key).chapters, pages);
    return ids.size > 0 ? ids : undefined;
  }

  private async generate(
    source: AiNotebookSource | null,
    roundId: string,
    opts: {
      ask: string;
      form: GenerationForm;
      only?: Set<string>;
      conceptId?: string;
      existing?: StagedRow[];
      context?: string;
      onRow: (id: string) => void;
    }
  ): Promise<{ result?: GenerateResult; error?: string; noCredits?: boolean }> {
    const signal = this.controller?.signal ?? new AbortController().signal;
    const doc = source ? this.store.doc(source.key) : null;
    const units = source && doc ? this.store.units(source, opts.only) : [];
    const sourced = new Set(units.map((u) => u.page));
    const before = this.run?.made ?? 0;
    const handlers: GenerateHandlers = {
      onCard: (card) => {
        const row = this.session.add(
          {
            ...card,
            page:
              source?.kind === "pdf" ? claimedPage(card, sourced) : undefined,
          },
          "generate",
          roundId,
          opts.conceptId,
          { cardType: cardTypeOfForm(opts.form), sourceKey: source?.key ?? null }
        );
        opts.onRow(row.id);
        if (this.run)
          this.run = {
            ...this.run,
            partial: null,
            made: this.run.made + 1,
            progressAt: Date.now(),
          };
        this.persistSoon();
      },
      onPartial: (card) => {
        if (this.run) this.run = { ...this.run, partial: card };
      },
      onStage: (stage) => {
        if (!this.run) return;
        // Counted over the whole run, not over this source alone.
        this.run = { ...this.run, stage: stage.kind === "writing" ? { ...stage, card: before + stage.card } : stage };
      },
      onReasoning: (text) => this.thinking.push(text),
    };
    const existingCards = continuationCards(opts.existing ?? [], false);
    // An exam question may ask what a card of the deck already asks; a flashcard may not.
    const knownCards = cardTypeOfForm(opts.form) === "mcq" ? undefined : deckKnownCards(this.askedDecks);
    const images =
      source?.kind === "photos" ? this.store.imagesOf(source) : undefined;
    const model = this.model || undefined;
    if (
      source &&
      doc &&
      !opts.context &&
      shouldChunk(units) &&
      this.svc.generateChunked
    ) {
      const read = this.readFor(source, signal);
      const chunks = planChunks(units).map((chunk) => ({
        pages: chunk.pages,
        label: chunkLabel(chunk),
        load: () => buildSectionPages(doc, chunk.pages, read.mode, read.ocr),
      }));
      const run = await this.svc.generateChunked(
        {
          prompt: opts.ask,
          chunks,
          existingCards,
          knownCards,
          cardType: opts.form,
          model,
          sourceId: vectorFileId(source),
        },
        handlers,
        signal
      );
      if (run.emptyChunks === chunks.length)
        return { error: I18n.t.modals.aiGenerator.notebook.scannedPdf };
      if (run.error !== undefined && !signal.aborted)
        return {
          result: run,
          error: this.describe(run.error),
          noCredits: ranOut(run.error),
        };
      return { result: run };
    }
    const text = opts.context
      ? opts.context
      : source
        ? await this.store.text(
            source,
            this.readFor(source, signal),
            units.map((u) => u.page),
            (done, total) => {
              if (this.run)
                this.run = {
                  ...this.run,
                  stage: { kind: "reading", done, total },
                };
            }
          )
        : "";
    if (source?.kind === "pdf" && !opts.context && text.trim().length === 0)
      return { error: I18n.t.modals.aiGenerator.notebook.scannedPdf };
    const result = await this.svc.generate(
      {
        prompt: opts.ask,
        sourceContext: text || undefined,
        existingCards,
        knownCards,
        maxBatches: 1,
        cardType: opts.form,
        images: images && images.length > 0 ? images : undefined,
        model,
      },
      handlers,
      signal
    );
    return { result };
  }

  private describe(e: unknown): string {
    if (e instanceof AiError) return e.message;
    return e instanceof Error ? e.message : String(e);
  }

  // --- Reviewing ----------------------------------------------------------

  setKeep(id: string, keep: boolean): void {
    this.session.setKeep(id, keep);
    this.persistSoon();
  }

  keepAll(set: StudioSet): void {
    const replaced = this.replacedIds();
    this.session.setKeepMany(
      new Set(set.rowIds.filter((id) => !replaced.has(id))),
      true
    );
    this.persistSoon();
  }

  edit(row: StagedRow, front: string, back: string): void {
    if (row.card.front === front && row.card.back === back) return;
    this.session.rows = this.session.rows.map((r) =>
      r.id === row.id
        ? { ...r, card: { ...r.card, front, back }, verdict: undefined }
        : r
    );
    this.persistSoon();
  }

  /** Have new cards looked over, and take over what was corrected.
   *  A card the check could not reach stays as it is. */
  private async compare(
    ids: string[],
    source: AiNotebookSource | null,
    context?: string
  ): Promise<void> {
    const { checkCards } = this.svc;
    if (!this.hosted || !checkCards || ids.length === 0) return;
    const notebook = this.session.id;
    const key = notebook ?? "";
    setChecks(key, ids, "checking");
    try {
      const rows = this.session.rows.filter((r) => ids.includes(r.id));
      const cards = rows.map((r) => ({ id: r.id, card: r.card, form: this.formOf(r) }));
      const text = await this.checkSource(cards, source, context).catch((e: unknown) => {
        console.debug("Decks: the source of the new cards could not be read", e);
        return null;
      });
      const outcomes = await checkCards({ cards, source: text }, (through) => setChecks(key, through, "through"));
      if (outcomes.length > 0) await this.deliver(notebook, outcomesFor(outcomes, cards));
    } catch (e) {
      console.debug("Decks: the new cards were not checked", e);
    } finally {
      setChecks(key, ids, "through");
      if (!this.run) closeChecks(key);
    }
  }

  /** The text cards are compared with: the pages near them, or all of a source without pages. */
  private async checkSource(
    cards: CheckedCard[],
    source: AiNotebookSource | null,
    context?: string
  ): Promise<CheckSource | null> {
    if (context) return { text: context };
    if (source?.kind === "note") return { text: this.store.get(source.key).text };
    const doc = source ? this.store.doc(source.key) : null;
    if (!source || !doc) return null;
    const near = new Set(
      cards.flatMap(({ card }) =>
        card.page ? [card.page - 1, card.page, card.page + 1] : []
      )
    );
    const wanted = [...near]
      .filter((p) => p >= 1 && p <= doc.numPages)
      .sort((a, b) => a - b);
    if (wanted.length === 0) return null;
    const read = this.readFor(source, undefined, true);
    return { pages: await buildSectionPages(doc, wanted, read.mode, read.ocr) };
  }

  /** What the check says against a card, while the person has not decided. */
  findingFor(row: StagedRow): Omit<CardFinding, "id"> | null {
    return !row.saved && row.keep && row.verdict && mayBeWrong(row.verdict)
      ? findingOf(row.verdict)
      : null;
  }

  /** What may trip someone up in a card's question, while the person has not decided. */
  wordingFor(row: StagedRow): Omit<QualityFinding, "id"> | null {
    return !row.saved && row.keep ? wordingOf(row.verdict) : null;
  }

  /** Why a card with nothing else to look at may not be worth learning. */
  worthFor(row: StagedRow): Omit<QualityFinding, "id"> | null {
    return !row.saved && row.keep && !this.needsLook(row) ? worthOf(row.verdict) : null;
  }

  /** Whether a card waits for a decision: a possible mistake or a risky wording. */
  undecided(row: StagedRow): boolean {
    return this.findingFor(row) !== null || this.wordingFor(row) !== null;
  }

  /** The card with the suggested text; null when there is none to offer. */
  suggestionFor(row: StagedRow): GeneratedCard | null {
    const finding = this.findingFor(row) ?? this.wordingFor(row);
    return finding ? suggestedCard(row.card, finding, this.formOf(row)) : null;
  }

  async useSuggestion(row: StagedRow): Promise<void> {
    const card = this.suggestionFor(row);
    if (card) await this.adopt(row, "rewrite", [card]);
  }

  keepAsIs(id: string): void {
    this.session.keepAsIs(id);
    this.persistSoon();
  }

  /** Judge a round against the rubric, on the person's own key. */
  private critique(ids: string[], cardType: GenerationForm): void {
    const cards = this.session.rows
      .filter((r) => ids.includes(r.id))
      .map((r) => ({ id: r.id, card: r.card }));
    if (cards.length === 0) return;
    const notebook = this.session.id;
    this.critiquing = true;
    void this.svc
      .critique(cards, cardType)
      .then(async (verdicts) => {
        if (verdicts) await this.deliver(notebook, judged(verdicts, cards));
      })
      .catch((e) => console.debug("Decks: the card check did not run", e))
      .finally(() => (this.critiquing = false));
  }

  private setFixing(id: string, on: boolean): void {
    const next = new Set(this.fixing);
    if (on) next.add(id);
    else next.delete(id);
    this.fixing = next;
  }

  /** What a row was made as: a scenario is a question card holding several questions. */
  private formOf(row: StagedRow): GenerationForm {
    return row.cardType === "mcq" && isScenarioCard(row.card)
      ? "scenario"
      : row.cardType;
  }

  /** A change asked of a scenario keeps its form. */
  private keepingForm(row: StagedRow, instructions: string): string {
    return this.formOf(row) === "scenario"
      ? `${instructions}\n\n${SCENARIO_KEEP_FORM}`
      : instructions;
  }

  fixFor(row: StagedRow): FixAction | null {
    return row.verdict ? fixActionFor(row.verdict.codes, row.cardType) : null;
  }

  async applyFix(
    row: StagedRow,
    action: FixAction | null = this.fixFor(row)
  ): Promise<void> {
    if (!action || this.fixing.has(row.id)) return;
    this.setFixing(row.id, true);
    this.error = null;
    try {
      const detail =
        action === "fix_format"
          ? formatIssueSummary(this.session.formatOf(row))
          : (row.verdict?.fix ?? "");
      const produced = await this.svc.refine(row.card, {
        instructions: this.keepingForm(row, fixInstructionFor(action, detail)),
        split: action === "split",
        cloze: action === "cloze",
        sourceContext:
          action === "add_context" ? await this.contextFor(row) : undefined,
        model: this.model || undefined,
      });
      if (produced.length === 0) return;
      const page = row.card.page;
      const children = await this.adopt(
        row,
        action,
        produced.map((c) => repairCardFormat({ ...c, page: c.page ?? page }))
      );
      const ids = children.map((c) => c.id);
      const source = this.sources.find((s) => s.key === row.sourceKey) ?? null;
      if (this.hosted) void this.compare(ids, source);
      else this.critique(ids, this.formOf(row));
    } catch (e) {
      this.error = this.describe(e);
    } finally {
      this.setFixing(row.id, false);
    }
  }

  private async contextFor(row: StagedRow): Promise<string | undefined> {
    const source = this.sourceOf(row);
    if (!source) return undefined;
    const page = row.card.page;
    return (
      (await this.store.text(
        source,
        this.readFor(source),
        page ? [page] : undefined
      )) || undefined
    );
  }

  private async adopt(
    row: StagedRow,
    action: FixAction,
    produced: GeneratedCard[]
  ): Promise<StagedRow[]> {
    const block = this.session.blocks.find(
      (b): b is Extract<ThreadBlock, { kind: "result" }> =>
        b.kind === "result" && b.rowIds.includes(row.id)
    );
    let after = row.id;
    const children = produced.map((card) => {
      const child = this.session.add(
        card,
        originForFix(action),
        undefined,
        row.conceptId,
        {
          cardType: row.cardType,
          sourceKey: row.sourceKey,
        }
      );
      this.session.setParent(child.id, row.id);
      if (block) this.session.attach(block.id, child.id, after);
      after = child.id;
      return child;
    });
    this.session.setKeep(row.id, false);
    await this.persist();
    return children;
  }

  async fixFormat(row: StagedRow): Promise<void> {
    const mended = repairCardFormat(row.card);
    if (
      mended !== row.card &&
      this.session.formatOf({ ...row, card: mended }).length === 0
    ) {
      const [child] = await this.adopt(row, "fix_format", [mended]);
      if (row.verdict)
        this.session.applyVerdicts([{ ...row.verdict, id: child.id }]);
      this.persistSoon();
      return;
    }
    await this.applyFix(row, "fix_format");
  }

  undoFix(row: StagedRow): void {
    if (!row.parentId) return;
    this.session.undoFix(row.parentId);
    this.persistSoon();
  }

  clearUnsaved(): void {
    this.session.clear();
    this.persistSoon();
  }

  // --- Changing a card in the chat ----------------------------------------

  attachCard(ref: CardRef): void {
    this.changing = ref;
  }

  detachCard(): void {
    this.changing = null;
  }

  /** Ask for a change to the attached card; the reply is a proposal until Replace or Keep mine. */
  async changeCard(
    said: string,
    instructions: string,
    split = false,
    cloze = false
  ): Promise<void> {
    const ref = this.changing;
    const row = ref
      ? this.session.rows.find((r) => r.id === ref.rowId)
      : undefined;
    if (!ref || !row || row.saved || !instructions.trim()) return;
    const shown = this.chat.filter(
      (c) => !(c.kind === "answer" && c.action?.id === "overview")
    );
    const last = shown[shown.length - 1];
    const talk: CardTalk = {
      id: `talk-${++this.talkSeq}`,
      setId: ref.setId,
      rowId: row.id,
      n: ref.n,
      front: row.card.front,
      said,
      afterId: last?.id ?? null,
      status: "busy",
      cards: [],
      split,
    };
    this.cardTalk = [...this.cardTalk, talk];
    this.changing = null;
    this.setFixing(row.id, true);
    try {
      const produced = await this.svc.refine(row.card, {
        instructions: this.keepingForm(row, instructions),
        split,
        cloze,
        model: this.model || undefined,
      });
      const cards = produced.map(repairCardFormat);
      this.updateTalk(
        talk.id,
        cards.length > 0 ? { status: "ready", cards } : { status: "failed" }
      );
    } catch (e) {
      this.updateTalk(talk.id, { status: "failed", error: this.describe(e) });
    } finally {
      this.setFixing(row.id, false);
    }
  }

  async acceptTalk(id: string): Promise<void> {
    const talk = this.cardTalk.find((t) => t.id === id);
    const row = talk
      ? this.session.rows.find((r) => r.id === talk.rowId)
      : undefined;
    if (!talk || talk.status !== "ready" || !row || row.saved) return;
    const children = await this.adopt(
      row,
      talk.split ? "split" : "rewrite",
      talk.cards
    );
    this.updateTalk(id, {
      status: "replaced",
      childIds: children.map((c) => c.id),
    });
  }

  keepTalk(id: string): void {
    this.updateTalk(id, { status: "kept" });
  }

  private updateTalk(id: string, patch: Partial<CardTalk>): void {
    this.cardTalk = this.cardTalk.map((t) =>
      t.id === id ? { ...t, ...patch } : t
    );
  }

  // --- Chat ---------------------------------------------------------------

  /** The ticked sources as one text, each under its name; `cachedOnly` reads no page that still needs transcribing. */
  private async chatSource(decks: readonly AskedDeck[], cap?: number, cachedOnly = false): Promise<string> {
    const parts: string[] = [];
    const share = cap ? Math.floor(cap / this.ticked.length) : undefined;
    for (const source of this.ticked) {
      if (source.kind === "photos") continue;
      const deck = decks.find((d) => d.source.key === source.key);
      if (deck) {
        parts.push(`## ${deck.name}\n\n${share ? deckOverviewSource(deck, share) : deckChatSource(deck)}`);
        continue;
      }
      const text = await this.store.text(source, this.readFor(source, undefined, cachedOnly));
      if (!text.trim()) continue;
      parts.push(`## ${sourceTitle(source)}\n\n${share ? text.slice(0, share) : text}`);
    }
    return parts.join("\n\n");
  }

  /** The ticked sources' parts for chat, per source. */
  private async readingParts(
    decks: readonly AskedDeck[]
  ): Promise<Array<{ source: AiNotebookSource; units: ReadingUnit[] }>> {
    const parts: Array<{ source: AiNotebookSource; units: ReadingUnit[] }> = [];
    for (const source of this.ticked) {
      const deck = decks.find((d) => d.source.key === source.key);
      parts.push({
        source,
        units: deck ? deckReadingUnits(deck) : await this.store.readingUnits(source, this.readFor(source)),
      });
    }
    return parts.filter((p) => p.units.length > 0);
  }

  /** What chat sends: the ticked sources whole, or a map and the parts the question needs when they are long. */
  private async chatReading(
    question: string,
    decks: readonly AskedDeck[],
    { whole = false, cards = [] }: AskOptions
  ): Promise<{ source: string; read: ChatRead | null }> {
    const parts = await this.readingParts(decks);
    const units = parts.flatMap((p) => p.units);
    if (readingLength(units) <= CHAT_SOURCE_CHARS) return { source: await this.chatSource(decks), read: null };
    const vectors =
      whole || !this.svc.readingVectors
        ? undefined
        : await this.svc.readingVectors(question, parts.map((p) => vectorFileId(p.source))).catch(() => undefined);
    const asked = unitsOfCards(units, decks, cards);
    const reading = mapReading(question, units, { cited: this.lastCited(units, decks), asked, whole, vectors });
    if (!whole && !reading.byVectors) void this.indexForChat();
    return reading;
  }

  private indexing: Promise<void> | null = null;
  private indexController: AbortController | null = null;

  /** Pro: embed long ticked sources in the background, once, so questions about them are read by meaning. */
  indexForChat(): Promise<void> {
    if (!this.hosted || !this.svc.indexForChat) return Promise.resolve();
    this.indexing ??= this.runIndex().finally(() => {
      this.indexing = null;
    });
    return this.indexing;
  }

  private async runIndex(): Promise<void> {
    const parts = await this.readingParts(this.askedDecks);
    if (readingLength(parts.flatMap((p) => p.units)) <= CHAT_SOURCE_CHARS || !this.svc.indexForChat) return;
    this.indexController = new AbortController();
    const ops = await pdfDrawingOps().catch(() => null);
    await this.svc.indexForChat(
      parts.map(({ source, units }) => {
        const doc = source.kind === "pdf" ? this.store.doc(source.key) : null;
        return {
          id: vectorFileId(source),
          units,
          keepOthers: source.kind === "pdf",
          ...(doc && ops ? { pageImages: pdfPageImager(doc, ops, renderPageImage) } : {}),
        };
      }),
      this.indexController.signal
    );
  }

  /** The pages and cards the last answer cited, so a follow-up reads them again. */
  private lastCited(
    units: readonly ReadingUnit[],
    decks: readonly AskedDeck[]
  ): Array<{ sourceKey: string; n: number }> {
    const last = [...this.session.blocks].reverse().find((b) => b.kind === "answer");
    if (!last || last.kind !== "answer") return [];
    const pages = this.ticked
      .filter((s) => s.kind === "pdf")
      .flatMap((s) => last.pages.map((n) => ({ sourceKey: s.key, n })));
    return [...pages, ...unitsOfCards(units, decks, (last.cards ?? []).map((c) => c.id))];
  }

  private knownFronts(): string[] {
    const keys = new Set(this.ticked.map((s) => s.key));
    const fromHere = this.session.rows
      .filter(
        (r) =>
          (r.keep || r.saved) && (r.sourceKey === null || keys.has(r.sourceKey))
      )
      .map((r) => r.card.front);
    const earlier = this.ticked
      .flatMap((s) => (s.hash ? this.earlierCards(s.hash) : []))
      .map((c) => c.front ?? "");
    return [...fromHere, ...earlier.filter(Boolean)];
  }

  private earlierCards(hash: string): ConceptCard[] {
    const own = this.session.id ? `${this.session.id}:` : null;
    return (this.sourceCards[hash] ?? []).filter(
      (c) => !own || !c.id?.startsWith(own)
    );
  }

  /** Why a question has nothing to read: a deck that is gone or empty, or nothing ticked. */
  private nothingToRead(): string {
    const t = I18n.t.modals.aiGenerator.notebook;
    const decks = this.ticked.filter(isDeckSource);
    if (decks.length === 0) return t.noTicked;
    return decks.some((s) => this.store.get(s.key).status === "missing") ? t.missingDeck : t.emptyDeck;
  }

  ask(question: string, options: AskOptions = {}): Promise<void> {
    const asked = question.trim();
    return asked && !this.asking ? this.track(this.askNow(asked, options)) : Promise.resolve();
  }

  private async askNow(asked: string, options: AskOptions): Promise<void> {
    const ask = this.svc.ask;
    if (!ask) return;
    const notebook = this.session.id;
    this.chatError = null;
    this.chatNoCredits = false;
    this.asking = true;
    this.session.beginQuestion(asked);
    try {
      await this.refreshDecks();
      const decks = this.askedDecks;
      const sent = options.sent?.trim() || asked;
      const { source, read } = await this.chatReading(sent, decks, options);
      const images = this.ticked.flatMap((s) =>
        s.kind === "photos" ? this.store.imagesOf(s) : []
      );
      if (!source.trim() && images.length === 0) {
        this.chatError = this.nothingToRead();
        return;
      }
      const { answer } = await ask({
        question: questionAboutCards(sent, options.cards ?? [], decks),
        source,
        staged: this.knownFronts(),
        uncovered: this.ticked.flatMap((s) =>
          this.conceptRows(s)
            .filter((r) => r.state === "no_card")
            .map((r) => r.term)
        ),
        history: this.session.chatHistory(decks),
        images,
        ...(options.plain ? {} : { answers: this.answers }),
        ...(await this.turnRanker()),
      });
      // A gap is an idea to make a card for, which takes a source Studio reads.
      const gaps = this.studioTicked.length > 0 ? answer.gaps : [];
      await this.deliver(notebook, (session) => {
        if (session !== this.session && !session.isAsking(asked)) session.beginQuestion(asked);
        session.addAnswer(answer.text, answer.pages, gaps, undefined, read, {
          beyond: answer.beyond,
          check: answer.check,
          cards: citedCards(answer.cards ?? [], decks),
        });
      });
      if (!this.left) void this.indexChat();
    } catch (e) {
      this.chatError =
        e instanceof Error && e.message.trim() ? e.message : I18n.t.modals.aiGenerator.chat.failed;
      this.chatNoCredits = ranOut(e);
    } finally {
      this.asking = false;
      void this.credits?.reload();
    }
  }

  /** A question about a passage picked in the reader; the answer lands in the chat. */
  askAbout(passage: PassageText, question: string): Promise<void> {
    const asked = question.trim();
    return asked && !this.asking ? this.track(this.askAboutNow(passage, asked)) : Promise.resolve();
  }

  private async askAboutNow(passage: PassageText, asked: string): Promise<void> {
    const ask = this.svc.ask;
    if (!ask) return;
    const notebook = this.session.id;
    this.asking = true;
    this.chatError = null;
    this.chatNoCredits = false;
    this.session.beginQuestion(asked);
    try {
      const { answer } = await ask({
        question: asked,
        source: passageSource(passage),
        staged: this.knownFronts(),
        uncovered: [],
        history: [],
      });
      await this.deliver(notebook, (session) => {
        if (session !== this.session && !session.isAsking(asked)) session.beginQuestion(asked);
        session.addAnswer(answer.text, answer.pages, answer.gaps);
      });
    } catch (e) {
      this.chatError = e instanceof Error ? e.message : String(e);
      this.chatNoCredits = ranOut(e);
    } finally {
      this.asking = false;
      void this.credits?.reload();
    }
  }

  answerPagesWithoutCards(
    question: string,
    describe: (pages: number[]) => string
  ): void {
    this.session.beginQuestion(question);
    const source = this.ticked.find((s) => s.kind === "pdf");
    const pages = source ? this.pagesWithoutCards(source) : [];
    const action: AiTurnAction | undefined =
      source && pages.length > 0
        ? { id: "fill_gaps", sourceKey: source.key, ideas: [], pages }
        : undefined;
    this.session.addAnswer(describe(pages), [], [], action);
    void this.persistNow();
  }

  async writeOverview(): Promise<void> {
    const ask = this.svc.ask;
    if (this.overviewBusy || this.ticked.length === 0 || !ask) return;
    this.overviewBusy = true;
    const notebook = this.session.id;
    try {
      // Written unasked, so it never starts a transcription.
      const decks = this.askedDecks;
      const source = await this.chatSource(decks, OVERVIEW_CHARS, true);
      if (!source.trim()) return;
      const staged = this.knownFronts();
      const withCards = staged.length > 0 ? OVERVIEW_QUESTION : OVERVIEW_QUESTION_NO_CARDS;
      const { answer } = await ask({
        question: this.studioTicked.length === 0 ? OVERVIEW_QUESTION_DECK : withCards,
        source,
        staged,
        uncovered: [],
        history: [],
      });
      if (answer.text.trim()) {
        await this.deliver(notebook, (session) => {
          if (session !== this.session && session.blocks.length > 0) return;
          session.addAnswer(answer.text, answer.pages, [], { id: "overview" }, null, {
            cards: citedCards(answer.cards ?? [], decks),
          });
        });
      }
    } catch (e) {
      console.debug("Decks: no overview", e);
    } finally {
      this.overviewBusy = false;
    }
  }

  /** A cited card as it is now, from the open decks or the database; null once it is gone. */
  async cardOf(cited: Pick<AiCitedCard, "id" | "key">): Promise<DeckSourceCard | null> {
    const open = this.store.deck(cited.key)?.cards.find((c) => c.ids.includes(cited.id));
    if (open) return open;
    const card = await this.db.getFlashcardById(cited.id);
    if (!card) return null;
    const deck = await this.db.getDeckById(card.deckId);
    return deckSourceCards([card], new Map([[card.deckId, deck?.name ?? ""]])).cards[0] ?? null;
  }

  async makeCard(answerId: string): Promise<void> {
    if (!this.session.captureAnswer(answerId)) return;
    await this.persist();
  }

  clearChat(): void {
    this.chatError = null;
    this.chatNoCredits = false;
    this.cardTalk = [];
    this.session.clearChat();
    void this.persist().then(() => this.indexChat());
  }

  /** Pro: older exchanges ranked by meaning; keywords otherwise. */
  private async turnRanker(): Promise<{ rankTurns?: TurnRanker }> {
    const id = this.session.id;
    if (!this.hosted || !id || !this.svc.turnRanker) return {};
    const rankTurns = await this.svc.turnRanker(id).catch(() => undefined);
    return rankTurns ? { rankTurns } : {};
  }

  /** Pro: embed the exchanges that have no vector yet, in the background. */
  private async indexChat(): Promise<void> {
    const id = this.session.id;
    if (!this.hosted || !id || !this.svc.indexChat) return;
    await this.svc.indexChat(id, this.session.chatHistory(this.askedDecks)).catch(() => {});
  }

  /** Keep an answer's outside help as a card, marked in the set as not from the sources. */
  async makeBeyondCard(answerId: string): Promise<void> {
    if (!this.session.captureBeyond(answerId)) return;
    await this.persist();
  }

  // --- Coverage -----------------------------------------------------------

  coverageOf(source: AiNotebookSource): CoverageState {
    return this.coverage[source.key] ?? EMPTY_COVERAGE;
  }

  cardsFor(source: AiNotebookSource): ConceptCard[] {
    const own = this.session.rows
      .filter((r) => r.keep && this.sourceOf(r)?.key === source.key)
      .map((r) => ({
        id: `row:${r.id}`,
        text: `${r.card.front} ${r.card.back} ${r.card.notes}`,
        page: r.card.page ?? null,
        lapses: 0,
        examMisses: 0,
        crammed: isCrammed(r.verdict?.codes),
        flashcardId: r.saved ? generatedCardId(r.card) : null,
      }));
    return [...(source.hash ? this.earlierCards(source.hash) : []), ...own];
  }

  conceptRows(source: AiNotebookSource): ConceptRow[] {
    const state = this.coverageOf(source);
    if (state.concepts.length === 0) return [];
    return buildConceptRows(
      state.concepts.map((c, i) => ({ ...c, id: c.id ?? `${c.page}:${i}` })),
      this.cardsFor(source)
    );
  }

  cardsByPage(source: AiNotebookSource): Record<number, number> {
    const out: Record<number, number> = {};
    for (const card of this.cardsFor(source)) {
      if (typeof card.page === "number")
        out[card.page] = (out[card.page] ?? 0) + 1;
    }
    return out;
  }

  pagesWithoutCards(source: AiNotebookSource): number[] {
    const counts = this.cardsByPage(source);
    const extracted = this.coverageOf(source).extracted;
    const perPage = new Map<number, number>();
    for (const c of this.coverageOf(source).concepts)
      perPage.set(c.page, (perPage.get(c.page) ?? 0) + 1);
    return this.store
      .pagesInUse(source)
      .filter((p) => !counts[p] && !(extracted.has(p) && !perPage.get(p)));
  }

  async extract(source: AiNotebookSource, failed: string): Promise<void> {
    const key = this.store.conceptKey(source);
    const ledger = this.svc.conceptLedger;
    const current = this.coverageOf(source);
    if (!key || !ledger || current.busy) return;
    const patch = (next: Partial<CoverageState>) => {
      this.coverage = {
        ...this.coverage,
        [source.key]: { ...this.coverageOf(source), ...next },
      };
    };
    patch({ busy: true, error: null });
    const controller = new AbortController();
    this.conceptControllers.set(source.key, controller);
    try {
      const doc = this.store.doc(source.key);
      const scopeAll = doc
        ? this.store.pagesInUse(source)
        : this.store.noteUnits(source).map((u) => u.n);
      const unread = scopeAll.filter((p) => !current.extracted.has(p));
      const scope = unread.length > 0 ? unread : scopeAll;
      const read = this.readFor(source, controller.signal);
      const units = doc
        ? (await buildSectionPages(doc, scope, read.mode, read.ocr)).map(
            (p) => ({ n: p.page, text: p.text })
          )
        : this.store.noteUnits(source).filter((u) => scope.includes(u.n));
      if (units.length === 0) {
        patch({ error: I18n.t.modals.aiGenerator.notebook.scannedPdf });
        return;
      }
      let found = 0;
      patch({ progress: { done: 0, total: units.length, found: 0 } });
      await ledger.extract(
        units,
        {
          onChunk: async (concepts, readUnits) => {
            await ledger.save(key, readUnits, concepts);
            found += concepts.length;
            const done = new Set(readUnits);
            const now = this.coverageOf(source);
            patch({
              concepts: [
                ...now.concepts.filter((c) => !done.has(c.page)),
                ...concepts.map((c) => ({
                  ...c,
                  id: aiConceptId(key, c.page, c.term),
                })),
              ],
              extracted: new Set([...now.extracted, ...readUnits]),
            });
          },
          onProgress: (done, total) =>
            patch({ progress: { done, total, found } }),
        },
        controller.signal
      );
    } catch (e) {
      if (!controller.signal.aborted)
        patch({ error: e instanceof Error && e.message ? e.message : failed });
    } finally {
      patch({ busy: false, progress: null });
      this.conceptControllers.delete(source.key);
    }
  }

  stopExtraction(source: AiNotebookSource): void {
    this.conceptControllers.get(source.key)?.abort();
  }

  // --- Saving -------------------------------------------------------------

  isQuestionSet(set: StudioSet): boolean {
    return (
      actionCardType(set.action) === "mcq" ||
      this.rowsOf(set).some((r) => r.cardType === "mcq")
    );
  }

  async save(
    set: StudioSet,
    destination: SaveDestination
  ): Promise<SaveResult | null> {
    const rows = this.saveable(set);
    if (rows.length === 0) return null;
    const notebook = this.session.id;
    this.saving = true;
    this.error = null;
    try {
      const questions = this.isQuestionSet(set);
      const request: GeneratorSaveRequest =
        destination.kind === "new"
          ? {
              kind: "new-file",
              format: questions ? "mcq" : destination.format,
              folder: destination.folder,
              name: destination.name,
              tag: questions
                ? getExamDeckTag(this.svc.deckTag)
                : this.svc.deckTag,
              profileId: questions ? EXAMS_PROFILE_ID : destination.profileId,
            }
          : {
              kind: "append",
              format: questions ? "mcq" : destination.format,
              filePath: destination.filePath,
            };
      const result = await this.svc.save(
        rows.map((r) => r.card),
        request
      );
      if (!result.ok) {
        this.error = result.error ?? null;
        return {
          ok: false,
          error: result.error,
          count: 0,
          skipped: 0,
          elsewhere: 0,
        };
      }
      const path =
        result.filePath ??
        (request.kind === "append" ? request.filePath : undefined);
      await this.deliver(notebook, (session) => {
        if (path) session.savedTo(path);
        session.markSaved(new Set(rows.map((r) => r.id)));
      }).catch((e) => console.warn("Decks: could not store what was saved", e));
      return {
        ok: true,
        count: result.count ?? rows.length,
        skipped: result.skipped ?? 0,
        elsewhere: result.elsewhere ?? 0,
        filePath: path,
      };
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      return null;
    } finally {
      this.saving = false;
    }
  }
}
