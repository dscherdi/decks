import type { App } from "obsidian";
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
  I18n,
  OVERVIEW_QUESTION,
  OVERVIEW_QUESTION_NO_CARDS,
  ThinkingBuffer,
  actionCardType,
  actionForm,
  actionInstruction,
  actionLabel,
  aiConceptId,
  buildConceptRows,
  cardTypeOfForm,
  chapterIdsForPages,
  chatItems,
  chunkLabel,
  continuationCards,
  fixActionFor,
  fixInstructionFor,
  formatIssueSummary,
  generatedCardId,
  getExamDeckTag,
  isCrammed,
  isScenarioCard,
  latestOverview,
  ocrSentinelForTier,
  offersContinue,
  originForFix,
  passageSource,
  planChunks,
  repairCardFormat,
  SCENARIO_KEEP_FORM,
  sessionName,
  shouldChunk,
  sourceTitle,
  studioSets,
  tickedSources,
  chatAnswerOptions,
  type AiNotebookAnswers,
  type AiSession as StoredAiSession,
  type AiNotebookSource,
  type AiQuestionSection,
  type ChatAnswerOptions,
  type TurnRanker,
  type AiTurnAction,
  type ConceptCard,
  type ConceptRow,
  type FixAction,
  type GenerateHandlers,
  type GenerateResult,
  type GeneratedCard,
  type GeneratedCardType,
  type GenerationForm,
  type GenerationStage,
  type OcrRunner,
  type PassageText,
  type PdfParseMode,
  type SourceConcept,
  type StudioSet,
  type ThreadBlock,
} from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { AiGeneratorOptions } from "../components/ai-generator-types";
import type { GeneratorSaveRequest } from "../components/generator-save";
import type { SaveFormat } from "../services/FlashcardComposer";
import { buildSectionContent, buildSectionPages, pdfDrawingOps, renderPageImage } from "../utils/pdf";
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
  ready: StagedRow[];
  skipped: StagedRow[];
  saved: StagedRow[];
}

export interface SetOutcome {
  error?: string;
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

const EMPTY_COVERAGE: CoverageState = {
  concepts: [],
  extracted: new Set(),
  busy: false,
  progress: null,
  error: null,
};
const OVERVIEW_CHARS = 24_000;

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
  /** The options of the notebook that last set some, for one that has none yet. */
  private lastAnswers = $state<AiNotebookAnswers | null>(null);
  private lastAnswersRead = false;
  critiquing = $state(false);
  fixing = $state<Set<string>>(new Set());
  coverage = $state<Record<string, CoverageState>>({});
  sourceCards = $state<Record<string, ConceptCard[]>>({});
  error = $state<string | null>(null);
  saving = $state(false);
  model = $state("");
  changing = $state<CardRef | null>(null);
  cardTalk = $state<CardTalk[]>([]);
  private talkSeq = 0;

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

  /** A set's cards as the list shows them: to check, ready, skipped, saved. Replaced originals are left out. */
  listRows(set: StudioSet): ListRows {
    const out: ListRows = { check: [], ready: [], skipped: [], saved: [] };
    for (const row of this.liveRows(set)) {
      if (row.saved) out.saved.push(row);
      else if (!row.keep) out.skipped.push(row);
      else if (this.needsLook(row)) out.check.push(row);
      else out.ready.push(row);
    }
    return out;
  }

  orderedRows(set: StudioSet): StagedRow[] {
    const { check, ready, skipped, saved } = this.listRows(set);
    return [...check, ...ready, ...skipped, ...saved];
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

  needsLook(row: StagedRow): boolean {
    if (!row.keep || row.saved) return false;
    const check = this.session.checkOf(row);
    return (
      row.origin === "chat_beyond" ||
      row.verdict?.verdict === "flagged" ||
      (check !== null && !check.valid) ||
      this.session.formatOf(row).length > 0
    );
  }

  isRunning(setId: string): boolean {
    return this.run?.actionId === setId;
  }

  get canPickTier(): boolean {
    return this.svc.aiProvider === "decks-pro";
  }

  setModel(id: string): void {
    this.model = id;
    this.svc.onModelChange?.(id);
  }

  /** How PDF pages become text: transcribed on the hosted provider, extracted elsewhere. */
  private readFor(
    source: AiNotebookSource,
    signal?: AbortSignal,
    cachedOnly = false
  ): { mode: PdfParseMode; ocr: OcrRunner } {
    const mode: PdfParseMode =
      this.svc.aiProvider !== "decks-pro"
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
      if (cachedOnly) return cachedPages(cache, hash, ocrSentinelForTier(this.model), pages);
      return cache.runOcr(
        doc,
        hash,
        ocrSentinelForTier(this.model),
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

  async open(id: string): Promise<boolean> {
    const ok = await this.session.restore(this.db, id);
    if (!ok) return false;
    await this.loadSources();
    return true;
  }

  async loadSources(): Promise<void> {
    void this.readLastAnswers();
    await Promise.all(this.sources.map((s) => this.store.ensure(s)));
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

  release(): void {
    this.controller?.abort();
    this.indexController?.abort();
    for (const c of this.conceptControllers.values()) c.abort();
    this.store.release();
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

  private async persistNow(): Promise<void> {
    await this.session
      .ensureStored(this.db)
      .catch((e) => console.warn("Decks: could not store the notebook", e));
  }

  // --- Studio -------------------------------------------------------------

  start(action: AiTurnAction): void {
    this.queue = [...this.queue, action];
    if (!this.run) void this.drain();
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
    try {
      for (const step of this.plan(action, owner)) {
        if (signal.aborted) break;
        if (step.section && this.run)
          this.run = { ...this.run, section: step.section };
        const form = step.form ?? cardType;
        const result = await this.generate(step.source, nextRound(), {
          ask: step.ask,
          form,
          only: step.only,
          conceptId: step.conceptId,
          existing: owner ? this.rowsOf(owner) : undefined,
          context: step.context,
          onRow: (id) => made.push({ id, form }),
        });
        if (result.error) {
          outcome.error = result.error;
          break;
        }
        outcome.offer = offersContinue(result.result ?? {});
      }
    } catch (e) {
      if (!signal.aborted) outcome.error = this.describe(e);
    } finally {
      if (signal.aborted) outcome.stopped = true;
      if (made.length === 0) {
        this.session.dropEmptyAction(actionId);
        if (!outcome.error && !outcome.stopped) outcome.nothingNew = true;
      }
      this.outcomes = { ...this.outcomes, [owner?.id ?? actionId]: outcome };
      this.run = null;
      this.controller = null;
      await this.session.persist(this.db).catch(() => {});
      for (const form of new Set(made.map((m) => m.form))) {
        this.critique(
          made.filter((m) => m.form === form).map((m) => m.id),
          form
        );
      }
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
      (key ? this.sources.find((s) => s.key === key) : undefined) ??
      this.ticked[0] ??
      this.sources[0];
    switch (action.id) {
      case "flashcards": {
        const keys = new Set(action.sources);
        const chosen = this.sources.filter((s) => keys.has(s.key));
        const ask = actionInstruction(action);
        if (action.sources.length === 0) return [{ source: null, ask }];
        return (chosen.length > 0 ? chosen : this.ticked).map((source) => ({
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
          return this.ticked.map((source) => ({ source, ask: "" }));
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
  ): Promise<{ result?: GenerateResult; error?: string }> {
    const signal = this.controller?.signal ?? new AbortController().signal;
    const doc = source ? this.store.doc(source.key) : null;
    const units = source && doc ? this.store.units(source, opts.only) : [];
    const sourced = new Set(units.map((u) => u.page));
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
        this.session.schedulePersist(this.db);
      },
      onPartial: (card) => {
        if (this.run) this.run = { ...this.run, partial: card };
      },
      onStage: (stage) => {
        if (this.run) this.run = { ...this.run, stage };
      },
      onReasoning: (text) => this.thinking.push(text),
    };
    const existingCards = continuationCards(opts.existing ?? [], false);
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
        load: () => buildSectionContent(doc, chunk.pages, read.mode, read.ocr),
      }));
      const run = await this.svc.generateChunked(
        {
          prompt: opts.ask,
          chunks,
          existingCards,
          cardType: opts.form,
          model,
        },
        handlers,
        signal
      );
      if (run.emptyChunks === chunks.length)
        return { error: I18n.t.modals.aiGenerator.notebook.scannedPdf };
      if (run.error !== undefined && !signal.aborted)
        return { result: run, error: this.describe(run.error) };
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
    this.session.schedulePersist(this.db);
  }

  keepAll(set: StudioSet): void {
    const replaced = this.replacedIds();
    this.session.setKeepMany(
      new Set(set.rowIds.filter((id) => !replaced.has(id))),
      true
    );
    this.session.schedulePersist(this.db);
  }

  edit(row: StagedRow, front: string, back: string): void {
    if (row.card.front === front && row.card.back === back) return;
    this.session.rows = this.session.rows.map((r) =>
      r.id === row.id
        ? { ...r, card: { ...r.card, front, back }, verdict: undefined }
        : r
    );
    this.session.schedulePersist(this.db);
  }

  private critique(ids: string[], cardType: GenerationForm): void {
    const cards = this.session.rows
      .filter((r) => ids.includes(r.id))
      .map((r) => ({ id: r.id, card: r.card }));
    if (cards.length === 0) return;
    this.critiquing = true;
    void this.svc
      .critique(cards, this.model || undefined, undefined, cardType)
      .then((verdicts) => {
        if (verdicts) {
          this.session.applyVerdicts(verdicts);
          this.session.schedulePersist(this.db);
        }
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
      const children = await this.adopt(
        row,
        action,
        produced.map(repairCardFormat)
      );
      this.critique(
        children.map((c) => c.id),
        this.formOf(row)
      );
    } catch (e) {
      this.error = this.describe(e);
    } finally {
      this.setFixing(row.id, false);
    }
  }

  private async contextFor(row: StagedRow): Promise<string | undefined> {
    const source =
      this.sources.find((s) => s.key === row.sourceKey) ?? this.sources[0];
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
    await this.session.persist(this.db).catch(() => {});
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
      this.session.schedulePersist(this.db);
      return;
    }
    await this.applyFix(row, "fix_format");
  }

  undoFix(row: StagedRow): void {
    if (!row.parentId) return;
    this.session.undoFix(row.parentId);
    this.session.schedulePersist(this.db);
  }

  clearUnsaved(): void {
    this.session.clear();
    this.session.schedulePersist(this.db);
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

  /** `cachedOnly` reads no page that still needs transcribing. */
  private async chatSource(cap?: number, cachedOnly = false): Promise<string> {
    const parts: string[] = [];
    for (const source of this.ticked) {
      if (source.kind === "photos") continue;
      const text = await this.store.text(source, this.readFor(source, undefined, cachedOnly));
      if (!text.trim()) continue;
      parts.push(
        `## ${sourceTitle(source)}\n\n${cap ? text.slice(0, Math.floor(cap / this.ticked.length)) : text}`
      );
    }
    return parts.join("\n\n");
  }

  /** The ticked sources' parts for chat, per source. */
  private async readingParts(): Promise<Array<{ source: AiNotebookSource; units: ReadingUnit[] }>> {
    const parts: Array<{ source: AiNotebookSource; units: ReadingUnit[] }> = [];
    for (const source of this.ticked) {
      parts.push({ source, units: await this.store.readingUnits(source, this.readFor(source)) });
    }
    return parts.filter((p) => p.units.length > 0);
  }

  /** What chat sends: the ticked sources whole, or a map and the parts the question needs when they are long. */
  private async chatReading(
    question: string,
    whole: boolean
  ): Promise<{ source: string; read: ChatRead | null }> {
    const parts = await this.readingParts();
    const units = parts.flatMap((p) => p.units);
    const total = units.reduce((n, u) => n + u.text.length, 0);
    if (total <= CHAT_SOURCE_CHARS) return { source: await this.chatSource(), read: null };
    const vectors =
      whole || !this.svc.readingVectors
        ? undefined
        : await this.svc.readingVectors(question, parts.map((p) => vectorFileId(p.source))).catch(() => undefined);
    const reading = mapReading(question, units, { cited: this.lastCited(), whole, vectors });
    if (!whole && !reading.byVectors) void this.indexForChat();
    return reading;
  }

  private indexing: Promise<void> | null = null;
  private indexController: AbortController | null = null;

  /** Pro: embed long ticked sources in the background, once, so questions about them are read by meaning. */
  indexForChat(): Promise<void> {
    if (!this.canPickTier || !this.svc.indexForChat) return Promise.resolve();
    this.indexing ??= this.runIndex().finally(() => {
      this.indexing = null;
    });
    return this.indexing;
  }

  private async runIndex(): Promise<void> {
    const parts = await this.readingParts();
    const total = parts.reduce((n, p) => n + p.units.reduce((m, u) => m + u.text.length, 0), 0);
    if (total <= CHAT_SOURCE_CHARS || !this.svc.indexForChat) return;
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

  /** The pages the last answer cited, so a follow-up reads them again. */
  private lastCited(): Array<{ sourceKey: string; n: number }> {
    const last = [...this.session.blocks].reverse().find((b) => b.kind === "answer");
    if (!last || last.kind !== "answer") return [];
    return this.ticked
      .filter((s) => s.kind === "pdf")
      .flatMap((s) => last.pages.map((n) => ({ sourceKey: s.key, n })));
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

  /** `whole` questions (what did I miss) read a long source's map rather than a few of its parts. */
  async ask(
    question: string,
    strings: { noTicked: string; failed: string },
    whole = false
  ): Promise<void> {
    const asked = question.trim();
    const ask = this.svc.ask;
    if (!asked || this.asking || !ask) return;
    this.chatError = null;
    this.asking = true;
    this.session.beginQuestion(asked);
    try {
      const { source, read } = await this.chatReading(asked, whole);
      const images = this.ticked.flatMap((s) =>
        s.kind === "photos" ? this.store.imagesOf(s) : []
      );
      if (!source.trim() && images.length === 0) {
        this.chatError = strings.noTicked;
        return;
      }
      const { answer } = await ask({
        question: asked,
        source,
        staged: this.knownFronts(),
        uncovered: this.ticked.flatMap((s) =>
          this.conceptRows(s)
            .filter((r) => r.state === "no_card")
            .map((r) => r.term)
        ),
        history: this.session.chatHistory(),
        images,
        ...(whole ? {} : { answers: this.answers }),
        ...(await this.turnRanker()),
      });
      this.session.addAnswer(answer.text, answer.pages, answer.gaps, undefined, read, {
        beyond: answer.beyond,
        check: answer.check,
      });
      await this.persistNow();
      void this.indexChat();
    } catch (e) {
      this.chatError =
        e instanceof Error && e.message.trim() ? e.message : strings.failed;
    } finally {
      this.asking = false;
    }
  }

  /** A question about a passage picked in the reader; the answer lands in the chat. */
  async askAbout(passage: PassageText, question: string): Promise<void> {
    const ask = this.svc.ask;
    const asked = question.trim();
    if (!ask || !asked || this.asking) return;
    this.asking = true;
    this.chatError = null;
    this.session.beginQuestion(asked);
    try {
      const { answer } = await ask({
        question: asked,
        source: passageSource(passage),
        staged: this.knownFronts(),
        uncovered: [],
        history: [],
      });
      this.session.addAnswer(answer.text, answer.pages, answer.gaps);
      await this.persistNow();
    } catch (e) {
      this.chatError = e instanceof Error ? e.message : String(e);
    } finally {
      this.asking = false;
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
    try {
      // Written unasked, so it never starts a transcription.
      const source = await this.chatSource(OVERVIEW_CHARS, true);
      if (!source.trim()) return;
      const staged = this.knownFronts();
      const { answer } = await ask({
        question: staged.length > 0 ? OVERVIEW_QUESTION : OVERVIEW_QUESTION_NO_CARDS,
        source,
        staged,
        uncovered: [],
        history: [],
      });
      if (answer.text.trim()) {
        this.session.addAnswer(answer.text, answer.pages, [], {
          id: "overview",
        });
        await this.persistNow();
      }
    } catch (e) {
      console.debug("Decks: no overview", e);
    } finally {
      this.overviewBusy = false;
    }
  }

  async makeCard(answerId: string): Promise<void> {
    if (!this.session.captureAnswer(answerId)) return;
    await this.session.persist(this.db).catch(() => {});
  }

  clearChat(): void {
    this.chatError = null;
    this.cardTalk = [];
    this.session.clearChat();
    void this.session
      .persist(this.db)
      .catch(() => {})
      .then(() => this.indexChat());
  }

  /** Pro: older exchanges ranked by meaning; keywords otherwise. */
  private async turnRanker(): Promise<{ rankTurns?: TurnRanker }> {
    const id = this.session.id;
    if (!this.canPickTier || !id || !this.svc.turnRanker) return {};
    const rankTurns = await this.svc.turnRanker(id).catch(() => undefined);
    return rankTurns ? { rankTurns } : {};
  }

  /** Pro: embed the exchanges that have no vector yet, in the background. */
  private async indexChat(): Promise<void> {
    const id = this.session.id;
    if (!this.canPickTier || !id || !this.svc.indexChat) return;
    await this.svc.indexChat(id, this.session.chatHistory()).catch(() => {});
  }

  /** Keep an answer's outside help as a card, marked in the set as not from the sources. */
  async makeBeyondCard(answerId: string): Promise<void> {
    if (!this.session.captureBeyond(answerId)) return;
    await this.session.persist(this.db).catch(() => {});
  }

  // --- Coverage -----------------------------------------------------------

  coverageOf(source: AiNotebookSource): CoverageState {
    return this.coverage[source.key] ?? EMPTY_COVERAGE;
  }

  cardsFor(source: AiNotebookSource): ConceptCard[] {
    const own = this.session.rows
      .filter(
        (r) => r.keep && (r.sourceKey ?? this.sources[0]?.key) === source.key
      )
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
      if (path) this.session.savedTo(path);
      this.session.markSaved(new Set(rows.map((r) => r.id)));
      await this.session.persist(this.db).catch(() => {});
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
