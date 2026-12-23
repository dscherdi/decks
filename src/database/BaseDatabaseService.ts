import type { DataAdapter } from "obsidian";
import { writeBinaryAtomic } from "./atomic-write";
import type {
  Deck,
  DeckProfile,
  DeckWithProfile,
  ProfileTagMapping,
  Flashcard,
  FlashcardType,
  ReviewLog,
  ReviewSession,
  CramSession,
  CramCard,
  CramDeckKind,
  ExamSession,
  ExamAnswer,
  TypedGradingMode,
  CustomDeck,
  CustomDeckType,
  FsrsWeightSet,
  TemplateRow,
  DeckTemplate,
  TemplateFaceType,
  AiSession,
  AiSessionTurn,
  AiSourceConcept,
  AiStagedCard,
} from "./types";
import type { ConceptCard, RubricCode, SessionCounts } from "@decks/core";
import { DEFAULT_PROFILE_ID, deckWithProfile } from "./types";
import type { FilterDefinition } from "./types";
import { isUntagged, UNTAGGED_DECK_IDS, assertDeckIdFree, generateCustomDeckCardId, generateCustomDeckId, generateFlashcardId, isDirectoryDeckPath, MATURE_STABILITY_DAYS, moveDeckArchive, moveStudyGoal, CUSTOM_DECK_SERVES, NOT_ARCHIVED, SQL_QUERIES, STUDY_GOAL_COLUMNS, STUDY_GOAL_OLD_COLUMNS, UPSERT_CARD_TAG_SQL, UPSERT_DECK_ARCHIVE_SQL, UPSERT_STUDY_GOAL_SQL, writeCardTags, writeDeckArchive, writeStudyGoal, type CardTagChange, type GoalTerms, type SyncOpV1 } from "@decks/core";
import { aiConceptId, aiSessionValues, aiStagedCardValues, applyRowPatch, isCrammed, NEEDS_LOOK_SQL, parseNotebook } from "@decks/core";
import { FSRS6_WEIGHTS_VERSION, liveSetDeletedAt, normalizeProfile, profileParsingChanged } from "@decks/core";
import { directoryDeckProfiles, isDirectoryDeck, isDirectoryProfileId, livePackageProfile, pickProfileMapping, studyTagsFor } from "@decks/core";
import {
  directoryPackageProfileOf,
  learnerColumnsFromUpdates,
  nextLearnerSettings,
  packageOwnedChanges,
  packageProfileColumns,
  parseLearnerSettings,
  SELECT_DIRECTORY_PROFILE_SETTINGS_SQL,
  UPSERT_DIRECTORY_PROFILE_SETTINGS_SQL,
} from "@decks/core";
import type { TagScopeOptions } from "@decks/core";

/** Fallback when a caller has no settings to hand; matches DEFAULT_SETTINGS. */
const DEFAULT_BASE_TAG = "#decks";
import { DEFAULT_EXAM_SETTINGS, classifyExamBody, parseExamSettings, parseNewCardOrder } from "@decks/core";
import { compileFilter, type FilterCompileOptions } from "@decks/core";
import type { SyncData, SyncResult } from "@decks/core";
import {
  REMOVE_DIRECTORY_CONTENT_SQL,
  SELECT_ALL_DIRECTORY_DECKS_SQL,
  SELECT_DIRECTORY_DECKS_SQL,
  SELECT_DIRECTORY_TEMPLATES_SQL,
  TOMBSTONE_DIRECTORY_DECK_SQL,
  directoryDeckFromRow,
  directoryTemplateFromRow,
  type DirectoryDeckRecord,
  type DpkgImportResult,
  type HistoryLink,
  type MaterialiseAllResult,
  type OwnPackageInput,
} from "@decks/core";
import type {
  SqlJsValue,
  ReviewLogRow,
  CountResult,
  SqlRecord,
  SqlRow,
} from "@decks/core";
import type { IDatabaseService, JournalStateRow } from "./DatabaseFactory";
import type { SyncLog } from "../services/SyncLog";
import {
  forgetStrandedHistory,
  historyRelinkOps,
  recoverReviewHistory,
  type HistoryRecoveryResult,
} from "@decks/core";

export interface QueryConfig {
  asObject?: boolean;
}

// Schema version at which card IDs became deck-independent. Restoring a backup
// older than this re-links its review history to the new ID scheme.
const DECK_INDEPENDENT_ID_VERSION = 36;

// Rows per staged-card sync op, so one big pile does not become one huge log line.
const AI_STAGED_OP_ROWS = 50;

function serializeTags(tags: string[] | undefined): string {
  if (!tags || tags.length === 0) return "";
  return tags.filter((t) => t.length > 0).join(",");
}

export abstract class BaseDatabaseService implements IDatabaseService {
  protected dbPath: string;
  protected adapter: DataAdapter;
  protected debugLog: (
    message: string,
    ...args: (string | number | object)[]
  ) => void;
  public migrationNotice: string | null = null;
  protected filterCompileOptions: FilterCompileOptions = {};
  // Sync log is injected post-construction by main.ts. When unset, CRUD
  // methods just write to the DB (tests + the early plugin-init window).
  protected syncLog: SyncLog | null = null;
  // Dirty since last save(). Set by any executeSql() (which is the only
  // mutation path on the public surface; querySql() doesn't touch this).
  // Read by main.ts's periodic snapshot timer to decide whether to call
  // save() — when nothing's dirty, a save would just rewrite the same bytes
  // to disk and trigger an unnecessary iCloud upload.
  protected dirty = false;

  constructor(
    dbPath: string,
    adapter: DataAdapter,
    debugLog: (message: string, ...args: (string | number | object)[]) => void
  ) {
    this.dbPath = dbPath;
    this.adapter = adapter;
    this.debugLog = debugLog;
  }

  setFilterCompileOptions(options: FilterCompileOptions): void {
    this.filterCompileOptions = options;
  }

  setSyncLog(syncLog: SyncLog): void {
    this.syncLog = syncLog;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  /**
   * Mark the in-memory DB as having unsaved mutations. Called from
   * concrete subclasses' executeSql() (the worker forwards via message,
   * MainDatabaseService runs inline) and from save() with `false` after
   * a successful persist.
   */
  protected markDirty(value: boolean): void {
    this.dirty = value;
  }

  /**
   * Emit an op to the sync log if one is attached. Helper for CRUD methods
   * so each call site stays one line. Never throws — sync log failures
   * shouldn't break local DB writes.
   */
  protected emitSyncOp(op: SyncOpV1): void {
    if (!this.syncLog) return;
    try {
      this.syncLog.append(op);
    } catch (error) {
      this.debugLog("syncLog.append threw (continuing):", error as object);
    }
  }

  // Abstract methods to be implemented by concrete classes
  // Core abstract methods that must be implemented by subclasses
  abstract initialize(): Promise<void>;
  abstract whenReady(): Promise<void>;
  abstract close(): Promise<void>;
  abstract save(): Promise<void>;
  abstract executeSql(sql: string, params?: SqlJsValue[]): Promise<void>;
  abstract syncFlashcardsForDeck(
    data: SyncData,
    progressCallback?: (progress: number, message?: string) => void
  ): Promise<SyncResult>;

  // Shared business logic methods
  /**
   * NULL means the deck predates tag recording and is not the same as a note
   * with no tags — callers use the difference to decide whether to backfill.
   */
  private parseDeckFileTags(value: string | number | null): string[] | undefined {
    if (value === null || value === undefined) return undefined;
    return this.parseJsonTags(value);
  }

  protected parseDeckRow(row: (string | number | null)[]): Deck {
    return {
      id: row[0] as string,
      name: row[1] as string,
      filepath: row[2] as string,
      tag: row[3] as string,
      lastReviewed: row[4] as string | null,
      profileId: row[5] as string,
      created: row[6] as string,
      modified: row[7] as string,
      fileTags: this.parseDeckFileTags(row[9]),
      archivedAt: (row[10] as string | null | undefined) ?? null,
    };
  }

  /** Parse a JSON-array tag column, tolerating null/blank/malformed values. */
  private parseJsonTags(value: string | number | null): string[] {
    if (typeof value !== "string" || value.trim() === "") return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  }

  /** Parse the extra_header_levels JSON column into deduped valid levels (1-6). */
  private parseJsonHeaderLevels(value: string | number | null): number[] {
    if (typeof value !== "string" || value.trim() === "") return [];
    try {
      const parsed = JSON.parse(value);
      if (!Array.isArray(parsed)) return [];
      return Array.from(
        new Set(
          parsed.filter(
            (l): l is number => typeof l === "number" && l >= 1 && l <= 6
          )
        )
      );
    } catch {
      return [];
    }
  }

  protected parseProfileRow(row: (string | number | null)[]): DeckProfile {
    return {
      id: row[0] as string,
      name: row[1] as string,
      hasNewCardsLimitEnabled: Boolean(row[2]),
      newCardsPerDay: row[3] as number,
      hasReviewCardsLimitEnabled: Boolean(row[4]),
      reviewCardsPerDay: row[5] as number,
      headerLevel: row[6] as number,
      extraHeaderLevels: this.parseJsonHeaderLevels(row[17]),
      reviewOrder: row[7] as "due-date" | "random",
      newCardOrder: parseNewCardOrder(row[23] as string | null),
      clozeGroupByLine: Boolean(row[24]),
      inlineCardsEnabled: Boolean(row[25]),
      groupDailyLimits: Boolean(row[26]),
      buryRelatedCards: Boolean(row[27]),
      learningSteps: (row[8] as string) ?? "1m",
      relearningSteps: (row[9] as string) ?? "10m",
      fsrs: {
        requestRetention: row[10] as number,
        profile: normalizeProfile(row[11] as string),
      },
      clozeEnabled: Boolean(row[12]),
      clozeShowContext: (row[13] as "open" | "hidden") ?? "open",
      examEnabled: Boolean(row[18]),
      examSettings: parseExamSettings(row[19] as string | null),
      ttsVoice: (row[20] as string | null) ?? undefined,
      ttsRate: (row[21] as number | null) ?? undefined,
      ttsLang: (row[22] as string | null) ?? undefined,
      isDefault: Boolean(row[14]),
      created: row[15] as string,
      modified: row[16] as string,
    };
  }

  protected parseTagMappingRow(row: (string | number | null)[]): ProfileTagMapping {
    return {
      id: row[0] as string,
      profileId: row[1] as string,
      tag: row[2] as string,
      created: row[3] as string,
    };
  }

  protected parseCustomDeckRow(row: (string | number | null)[]): CustomDeck {
    return {
      id: row[0] as string,
      name: row[1] as string,
      deckType: (row[2] as string as CustomDeckType) ?? 'manual',
      filterDefinition: row[3] as string | null,
      lastReviewed: row[4] as string | null,
      created: row[5] as string,
      modified: row[6] as string,
    };
  }

  protected rowToFlashcard(row: (string | number | null)[]): Flashcard {
    const tagsRaw = (row[24] as string) || "";
    const tags = tagsRaw === "" ? [] : tagsRaw.split(",").filter((t) => t.length > 0);
    return {
      id: row[0] as string,
      deckId: row[1] as string,
      front: row[2] as string,
      back: row[3] as string,
      type: row[4] as FlashcardType,
      sourceFile: row[5] as string,
      contentHash: row[6] as string,
      breadcrumb: row[7] as string,
      notes: (row[8] as string) || "",
      clozeText: (row[9] as string) ?? null,
      clozeOrder: (row[10] as number) ?? null,
      sourceNodeId: (row[11] as string) ?? null,
      edgeId: (row[12] as string) ?? null,
      hint: (row[13] as string) || "",
      state: row[14] as "new" | "review",
      dueDate: row[15] as string,
      interval: row[16] as number,
      repetitions: row[17] as number,
      difficulty: row[18] as number,
      stability: row[19] as number,
      lapses: row[20] as number,
      lastReviewed: row[21] as string | null,
      created: row[22] as string,
      modified: row[23] as string,
      tags,
      suspendedAt: (row[25] as string) ?? null,
      buriedUntil: (row[26] as string) ?? null,
      templateRow: row[27]
        ? (JSON.parse(row[27] as string) as TemplateRow)
        : null,
      anchor: (row[28] as string) ?? null,
    };
  }

  protected rowToReviewSession(row: (string | number | null)[]): ReviewSession {
    return {
      id: row[0] as string,
      deckId: row[1] as string,
      startedAt: row[2] as string,
      endedAt: row[3] as string | null,
      goalTotal: row[4] as number,
      doneUnique: row[5] as number,
    };
  }

  protected rowToCramSession(row: (string | number | null)[]): CramSession {
    return {
      id: row[0] as string,
      deckKey: row[1] as string,
      deckKind: row[2] as CramDeckKind,
      startedAt: row[3] as string,
      endedAt: row[4] as string | null,
      goalTotal: row[5] as number,
      graduatedCount: row[6] as number,
      created: row[7] as string,
      modified: row[8] as string,
    };
  }

  protected rowToCramCard(row: (string | number | null)[]): CramCard {
    return {
      id: row[0] as string,
      sessionId: row[1] as string,
      flashcardId: row[2] as string,
      tempState: row[3] as CramCard["tempState"],
      tempStability: row[4] as number,
      tempDifficulty: row[5] as number,
      tempInterval: row[6] as number,
      tempDueAt: row[7] as string,
      reps: row[8] as number,
      graduatedAt: row[9] as string | null,
      created: row[10] as string,
      modified: row[11] as string,
    };
  }

  protected rowToExamSession(row: (string | number | null)[]): ExamSession {
    return {
      id: row[0] as string,
      deckKey: row[1] as string,
      deckKind: row[2] as ExamSession["deckKind"],
      startedAt: row[3] as string,
      endedAt: row[4] as string,
      configJson: row[5] as string,
      questionCount: row[6] as number,
      correctCount: row[7] as number,
      scorePct: row[8] as number,
      passed: Boolean(row[9]),
      durationMs: row[10] as number,
      created: row[11] as string,
    };
  }

  protected rowToExamAnswer(row: (string | number | null)[]): ExamAnswer {
    return {
      id: row[0] as string,
      sessionId: row[1] as string,
      flashcardId: row[2] as string,
      ordinal: row[3] as number,
      questionType: row[4] as ExamAnswer["questionType"],
      gradingMethod: row[5] as ExamAnswer["gradingMethod"],
      prompt: row[6] as string,
      correctAnswer: row[7] as string,
      givenAnswer: row[8] as string,
      isCorrect: Boolean(row[9]),
      timeMs: row[10] as number | null,
      created: row[11] as string,
    };
  }

  // DECK TEMPLATE CACHE OPERATIONS
  // Templates are authored as files in the template folder and synced here.
  // All paths go through executeSql/querySql, so both Worker and Main inherit.

  protected parseDeckTemplateRow(
    row: (string | number | null)[]
  ): DeckTemplate {
    const tagsRaw = (row[2] as string) || "[]";
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(tagsRaw);
      if (Array.isArray(parsed)) tags = parsed as string[];
    } catch {
      tags = [];
    }
    return {
      id: row[0] as string,
      sourceFile: row[1] as string,
      tags,
      frontTemplate: (row[3] as string) || "",
      frontType: (row[4] as TemplateFaceType) || "md",
      backTemplate: (row[5] as string) || "",
      backType: (row[6] as TemplateFaceType) || "md",
      notesTemplate: (row[7] as string) ?? null,
      notesType: (row[8] as TemplateFaceType) ?? null,
      created: row[9] as string,
      modified: row[10] as string,
    };
  }

  async getAllDeckTemplates(): Promise<DeckTemplate[]> {
    const rows = (await this.querySql(
      SQL_QUERIES.GET_ALL_DECK_TEMPLATES,
      []
    )) as (string | number | null)[][];
    return rows.map((row) => this.parseDeckTemplateRow(row));
  }

  async upsertDeckTemplate(
    template: Omit<DeckTemplate, "created" | "modified">
  ): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.UPSERT_DECK_TEMPLATE, [
      template.id,
      template.sourceFile,
      JSON.stringify(template.tags ?? []),
      template.frontTemplate,
      template.frontType,
      template.backTemplate,
      template.backType,
      template.notesTemplate,
      template.notesType,
      now,
      now,
    ]);
  }

  async deleteDeckTemplateByFile(sourceFile: string): Promise<void> {
    await this.executeSql(SQL_QUERIES.DELETE_DECK_TEMPLATE_BY_FILE, [sourceFile]);
  }

  // DECK DIRECTORY - decks installed from .dpkg packages
  abstract importDirectoryPackage(bytes: Uint8Array): Promise<DpkgImportResult>;
  abstract materialiseDirectoryDecks(): Promise<MaterialiseAllResult>;

  async listDirectoryDecks(includeRemoved = false): Promise<DirectoryDeckRecord[]> {
    try {
      const sql = includeRemoved ? SELECT_ALL_DIRECTORY_DECKS_SQL : SELECT_DIRECTORY_DECKS_SQL;
      const rows = await this.querySql<SqlRecord>(sql, [], { asObject: true });
      return rows.map(directoryDeckFromRow);
    } catch {
      return [];
    }
  }

  async getDirectoryTemplates(deckId: string): Promise<DeckTemplate[]> {
    const rows = await this.querySql<SqlRecord>(SELECT_DIRECTORY_TEMPLATES_SQL, [deckId], { asObject: true });
    return rows.map(directoryTemplateFromRow);
  }

  async removeDirectoryDeck(deckId: string): Promise<void> {
    const at = new Date().toISOString();
    await this.executeSql(TOMBSTONE_DIRECTORY_DECK_SQL, [at, at, deckId, at]);
    for (const sql of REMOVE_DIRECTORY_CONTENT_SQL) await this.executeSql(sql, [deckId]);
    this.emitSyncOp({ o: "directory_deck_remove", p: { deckId, at } });
    // Retires the package's own profiles.
    await this.materialiseDirectoryDecks();
    await this.save();
  }

  abstract storeOwnPackage(input: OwnPackageInput): Promise<DpkgImportResult>;
  protected abstract finishLibraryCopyRows(
    packageId: string,
    links: HistoryLink[],
    now: string
  ): Promise<{ moved: number; removed: boolean }>;

  async finishLibraryCopy(packageId: string, links: HistoryLink[]): Promise<number> {
    const now = new Date().toISOString();
    const result = await this.finishLibraryCopyRows(packageId, links, now);
    // The removal goes first, so another device has dropped the library cards before their history moves.
    if (result.removed) this.emitSyncOp({ o: "directory_deck_remove", p: { deckId: packageId, at: now } });
    for (const op of historyRelinkOps(links, now)) this.emitSyncOp(op);
    await this.materialiseDirectoryDecks();
    await this.save();
    return result.moved;
  }

  async setDirectoryProfileSettings(
    profileId: string,
    updates: Partial<Omit<DeckProfile, "id" | "created" | "modified" | "isDefault">> | null
  ): Promise<void> {
    const owner = directoryPackageProfileOf(await this.listDirectoryDecks(), profileId);
    if (!owner) throw new Error(`Not a deck directory profile: ${profileId}`);
    let settings = {};
    if (updates) {
      const current = await this.getProfileById(profileId);
      if (current && packageOwnedChanges(current, updates).length > 0) {
        throw new Error("Only study settings of a deck directory profile can change");
      }
      const rows = await this.querySql<{ settings: string }>(SELECT_DIRECTORY_PROFILE_SETTINGS_SQL, [profileId], { asObject: true });
      settings = nextLearnerSettings(
        packageProfileColumns(owner.profile),
        parseLearnerSettings(rows[0]?.settings),
        learnerColumnsFromUpdates(updates)
      );
    }
    const modified = new Date().toISOString();
    const json = JSON.stringify(settings);
    await this.executeSql(UPSERT_DIRECTORY_PROFILE_SETTINGS_SQL, [profileId, json, modified]);
    this.emitSyncOp({ o: "directory_profile_settings", p: { profileId, settings: json, modified } });
    await this.materialiseDirectoryDecks();
    await this.save();
  }

  async renameDeckTemplate(
    oldSourceFile: string,
    newSourceFile: string,
    newId: string
  ): Promise<void> {
    await this.executeSql(SQL_QUERIES.UPDATE_DECK_TEMPLATE_SOURCE_FILE, [
      newId,
      newSourceFile,
      this.getCurrentTimestamp(),
      oldSourceFile,
    ]);
  }

  async setDeckFileTags(deckId: string, fileTags: string[]): Promise<void> {
    await this.executeSql(SQL_QUERIES.UPDATE_DECK_FILE_TAGS, [
      JSON.stringify(fileTags ?? []),
      deckId,
    ]);
  }

  // Utility methods
  protected getCurrentTimestamp(): string {
    return new Date().toISOString();
  }

  protected getRatingLabel(rating: number): "again" | "hard" | "good" | "easy" {
    switch (rating) {
      case 1:
        return "again";
      case 2:
        return "hard";
      case 3:
        return "good";
      case 4:
        return "easy";
      default:
        return "good";
    }
  }

  // DECK OPERATIONS - Implemented using abstract SQL methods
  async createDeck(deck: Omit<Deck, "created" | "modified" | "profileId"> & { id?: string; profileId?: string }): Promise<string> {
    // The insert replaces on conflict, which would hand another note's deck to this one.
    assertDeckIdFree(await this.getDeckById(deck.id), deck.filepath);
    const now = this.getCurrentTimestamp();

    // If no profileId provided, check for tag mapping, else use DEFAULT
    let profileId = deck.profileId;
    if (!profileId) {
      const tagProfileId = await this.getProfileIdForTag(deck.tag);
      profileId = tagProfileId || DEFAULT_PROFILE_ID;
    }

    const fullDeck: Deck = {
      ...deck,
      profileId,
      created: now,
      modified: now,
    };

    await this.executeSql(SQL_QUERIES.INSERT_DECK, [
      fullDeck.id,
      fullDeck.name,
      fullDeck.filepath,
      fullDeck.tag,
      fullDeck.lastReviewed,
      fullDeck.profileId,
      fullDeck.created,
      fullDeck.modified,
    ]);

    return fullDeck.id;
  }

  async getDeckById(id: string): Promise<Deck | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_DECK_BY_ID, [id])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.parseDeckRow(results[0]) : null;
  }

  async getDeckByFilepath(filepath: string): Promise<Deck | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_DECK_BY_FILEPATH, [filepath])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.parseDeckRow(results[0]) : null;
  }

  async getDeckByTag(tag: string): Promise<Deck | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_DECK_BY_TAG, [tag])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.parseDeckRow(results[0]) : null;
  }

  async getAllDecks(): Promise<Deck[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_ALL_DECKS, [])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseDeckRow(row)).filter((deck) => !isUntagged(deck));
  }

  async updateDeck(id: string, updates: Partial<Deck>): Promise<void> {
    const updateFields: string[] = [];
    const params: (string | number | null)[] = [];

    if (updates.name !== undefined) {
      updateFields.push("name = ?");
      params.push(updates.name);
    }
    if (updates.filepath !== undefined) {
      updateFields.push("filepath = ?");
      params.push(updates.filepath);
    }
    if (updates.tag !== undefined) {
      updateFields.push("tag = ?");
      params.push(updates.tag);
    }
    if (updates.lastReviewed !== undefined) {
      updateFields.push("last_reviewed = ?");
      params.push(updates.lastReviewed || null);
    }
    if (updates.profileId !== undefined) {
      updateFields.push("profile_id = ?");
      params.push(updates.profileId);
    }

    updateFields.push("modified = ?");
    params.push(this.getCurrentTimestamp());
    params.push(id);

    const sql = `UPDATE decks SET ${updateFields.join(", ")} WHERE id = ?`;
    await this.executeSql(sql, params);
  }

  async updateDeckTimestamp(deckId: string): Promise<void> {
    const sql = `UPDATE decks SET modified = ? WHERE id = ?`;
    await this.executeSql(sql, [this.getCurrentTimestamp(), deckId]);
  }

  async updateDeckLastReviewed(
    deckId: string,
    timestamp: string
  ): Promise<void> {
    const sql = `UPDATE decks SET last_reviewed = ?, modified = ? WHERE id = ?`;
    await this.executeSql(sql, [timestamp, this.getCurrentTimestamp(), deckId]);
  }

  // Header level is now in the profile, not the deck
  // This method is deprecated - modify the profile instead

  async renameDeck(
    oldDeckId: string,
    newDeckId: string,
    newName: string,
    newFilepath: string
  ): Promise<void> {
    const now = this.getCurrentTimestamp();
    if (oldDeckId === newDeckId) {
      const sql = `UPDATE decks SET name = ?, filepath = ?, modified = ? WHERE id = ?`;
      await this.executeSql(sql, [newName, newFilepath, now, oldDeckId]);
    } else {
      // A copy under the new id first and the old row last, so no card points at a missing deck.
      const rest = (
        await this.querySql<{ name: string }>(`PRAGMA table_info(decks)`, [], { asObject: true })
      )
        .map((column) => column.name)
        .filter((name) => !["id", "name", "filepath", "modified"].includes(name))
        .join(", ");
      await this.executeSql(
        `INSERT INTO decks (id, name, filepath, modified, ${rest}) SELECT ?, ?, ?, ?, ${rest} FROM decks WHERE id = ?`,
        [newDeckId, newName, newFilepath, now, oldDeckId]
      );
    }

    // Update flashcard deck_id references. Card IDs are deck-independent, so
    // they (and their review_logs links) stay valid across the rename.
    const sql2 = `UPDATE flashcards SET deck_id = ? WHERE deck_id = ?`;
    await this.executeSql(sql2, [newDeckId, oldDeckId]);
    if (!isDirectoryDeckPath(newFilepath)) {
      await this.executeSql(SQL_QUERIES.SET_DECK_CARD_SOURCE_PATH, [newFilepath, newDeckId, newFilepath]);
    }

    // Update review sessions
    const sql4 = `UPDATE review_sessions SET deck_id = ? WHERE deck_id = ?`;
    await this.executeSql(sql4, [newDeckId, oldDeckId]);

    if (oldDeckId !== newDeckId) {
      await this.executeSql(`DELETE FROM decks WHERE id = ?`, [oldDeckId]);
    }
    for (const op of await moveDeckArchive(this, oldDeckId, newDeckId, now)) this.emitSyncOp(op);
    await this.moveStudyGoal(`deck:${oldDeckId}`, `deck:${newDeckId}`);
  }

  // Deck deletion removes the deck's cards + their custom-deck memberships
  // explicitly, rather than trusting `ON DELETE CASCADE`: sql.js runs with
  // `PRAGMA foreign_keys` OFF in a normal session, so the cascade never fires and
  // deleted decks would otherwise leave orphaned cards behind (still shown in
  // filter decks, still reviewable, colliding on re-import). review_logs are kept
  // (no FK; they carry FSRS history used to restore a re-created card).
  async deleteDeck(id: string): Promise<void> {
    await this.executeSql(
      `DELETE FROM custom_deck_cards WHERE flashcard_id IN (SELECT id FROM flashcards WHERE deck_id = ?)`,
      [id]
    );
    await this.executeSql(`DELETE FROM flashcards WHERE deck_id = ?`, [id]);
    await this.executeSql(`DELETE FROM decks WHERE id = ?`, [id]);
  }

  async deleteDeckByFilepath(filepath: string): Promise<void> {
    await this.executeSql(
      `DELETE FROM custom_deck_cards WHERE flashcard_id IN (
         SELECT id FROM flashcards WHERE deck_id IN (SELECT id FROM decks WHERE filepath = ?)
       )`,
      [filepath]
    );
    await this.executeSql(
      `DELETE FROM flashcards WHERE deck_id IN (SELECT id FROM decks WHERE filepath = ?)`,
      [filepath]
    );
    await this.executeSql(`DELETE FROM decks WHERE filepath = ?`, [filepath]);
  }

  async getDecksByTag(tag: string): Promise<Deck[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_DECKS_BY_TAG, [tag])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseDeckRow(row));
  }

  // PROFILE OPERATIONS
  async createProfile(profile: Omit<DeckProfile, 'created' | 'modified'>): Promise<string> {
    const now = this.getCurrentTimestamp();

    // Prevent creating additional DEFAULT profiles
    if (profile.isDefault) {
      const existing = await this.getDefaultProfile();
      if (existing) {
        throw new Error('A DEFAULT profile already exists');
      }
    }

    // Check for duplicate names
    const existing = await this.getProfileByName(profile.name);
    if (existing) {
      throw new Error(`Profile with name "${profile.name}" already exists`);
    }

    await this.executeSql(SQL_QUERIES.INSERT_PROFILE, [
      profile.id,
      profile.name,
      profile.hasNewCardsLimitEnabled ? 1 : 0,
      profile.newCardsPerDay,
      profile.hasReviewCardsLimitEnabled ? 1 : 0,
      profile.reviewCardsPerDay,
      profile.headerLevel,
      profile.reviewOrder,
      profile.learningSteps ?? "1m",
      profile.relearningSteps ?? "10m",
      profile.fsrs.requestRetention,
      profile.fsrs.profile,
      profile.clozeEnabled ? 1 : 0,
      profile.clozeShowContext ?? "open",
      profile.isDefault ? 1 : 0,
      now,
      now,
      JSON.stringify(profile.extraHeaderLevels ?? []),
      profile.examEnabled ? 1 : 0,
      JSON.stringify(profile.examSettings ?? DEFAULT_EXAM_SETTINGS),
      profile.ttsVoice ?? null,
      profile.ttsRate ?? null,
      profile.ttsLang ?? null,
      parseNewCardOrder(profile.newCardOrder),
      profile.clozeGroupByLine ? 1 : 0,
      profile.inlineCardsEnabled ? 1 : 0,
      profile.groupDailyLimits ? 1 : 0,
      profile.buryRelatedCards ? 1 : 0,
    ]);

    this.emitSyncOp({
      o: "profile_upsert",
      p: {
        id: profile.id,
        name: profile.name,
        hasNewCardsLimitEnabled: profile.hasNewCardsLimitEnabled,
        newCardsPerDay: profile.newCardsPerDay,
        hasReviewCardsLimitEnabled: profile.hasReviewCardsLimitEnabled,
        reviewCardsPerDay: profile.reviewCardsPerDay,
        headerLevel: profile.headerLevel,
        extraHeaderLevels: profile.extraHeaderLevels ?? [],
        reviewOrder: profile.reviewOrder,
        newCardOrder: parseNewCardOrder(profile.newCardOrder),
        learningSteps: profile.learningSteps ?? "1m",
        relearningSteps: profile.relearningSteps ?? "10m",
        fsrsRequestRetention: profile.fsrs.requestRetention,
        fsrsProfile: profile.fsrs.profile,
        clozeEnabled: profile.clozeEnabled,
        clozeShowContext: profile.clozeShowContext ?? "open",
        clozeGroupByLine: profile.clozeGroupByLine ?? false,
        inlineCardsEnabled: profile.inlineCardsEnabled ?? false,
        groupDailyLimits: profile.groupDailyLimits ?? false,
        buryRelatedCards: profile.buryRelatedCards ?? false,
        examEnabled: profile.examEnabled ?? false,
        examSettings: profile.examSettings ?? DEFAULT_EXAM_SETTINGS,
        ttsVoice: profile.ttsVoice,
        ttsRate: profile.ttsRate,
        ttsLang: profile.ttsLang,
        isDefault: profile.isDefault,
        created: now,
        modified: now,
      },
    });

    return profile.id;
  }

  async getProfileById(id: string): Promise<DeckProfile | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_PROFILE_BY_ID, [id])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.parseProfileRow(results[0]) : null;
  }

  async getProfileByName(name: string): Promise<DeckProfile | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_PROFILE_BY_NAME, [name])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.parseProfileRow(results[0]) : null;
  }

  async getAllProfiles(): Promise<DeckProfile[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_ALL_PROFILES, [])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseProfileRow(row));
  }

  async getDefaultProfile(): Promise<DeckProfile> {
    const results = (await this.querySql(SQL_QUERIES.GET_DEFAULT_PROFILE, [])) as (
      | string
      | number
      | null
    )[][];
    if (results.length === 0) {
      throw new Error('DEFAULT profile not found in database');
    }
    return this.parseProfileRow(results[0]);
  }

  async updateProfile(id: string, updates: Partial<Omit<DeckProfile, 'id' | 'created' | 'modified' | 'isDefault'>>): Promise<void> {
    if (isDirectoryProfileId(id)) return this.setDirectoryProfileSettings(id, updates);
    const current = await this.getProfileById(id);
    if (!current) {
      throw new Error(`Profile not found: ${id}`);
    }

    // Cannot modify DEFAULT profile name
    if (current.isDefault && updates.name && updates.name !== 'DEFAULT') {
      throw new Error('Cannot rename DEFAULT profile');
    }

    // Check for duplicate names
    if (updates.name && updates.name !== current.name) {
      const existing = await this.getProfileByName(updates.name);
      if (existing) {
        throw new Error(`Profile with name "${updates.name}" already exists`);
      }
    }

    const updated: DeckProfile = {
      ...current,
      ...updates,
      fsrs: updates.fsrs ? { ...current.fsrs, ...updates.fsrs } : current.fsrs,
    };

    // A parsing field changed: every deck on this profile re-parses at its next sync.
    const parsingAffected = profileParsingChanged(current, updated);

    const modifiedAt = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.UPDATE_PROFILE, [
      updated.name,
      updated.hasNewCardsLimitEnabled ? 1 : 0,
      updated.newCardsPerDay,
      updated.hasReviewCardsLimitEnabled ? 1 : 0,
      updated.reviewCardsPerDay,
      updated.headerLevel,
      updated.reviewOrder,
      updated.learningSteps,
      updated.relearningSteps,
      updated.fsrs.requestRetention,
      updated.fsrs.profile,
      updated.clozeEnabled ? 1 : 0,
      updated.clozeShowContext ?? "open",
      JSON.stringify(updated.extraHeaderLevels ?? []),
      updated.examEnabled ? 1 : 0,
      JSON.stringify(updated.examSettings ?? DEFAULT_EXAM_SETTINGS),
      updated.ttsVoice ?? null,
      updated.ttsRate ?? null,
      updated.ttsLang ?? null,
      parseNewCardOrder(updated.newCardOrder),
      updated.clozeGroupByLine ? 1 : 0,
      updated.inlineCardsEnabled ? 1 : 0,
      updated.groupDailyLimits ? 1 : 0,
      updated.buryRelatedCards ? 1 : 0,
      modifiedAt,
      id,
    ]);

    if (parsingAffected) {
      // Force every deck on this profile to re-parse on next sync.
      await this.clearLastSyncedMtimeForProfile(id);
    }

    this.emitSyncOp({
      o: "profile_upsert",
      p: {
        id,
        name: updated.name,
        hasNewCardsLimitEnabled: updated.hasNewCardsLimitEnabled,
        newCardsPerDay: updated.newCardsPerDay,
        hasReviewCardsLimitEnabled: updated.hasReviewCardsLimitEnabled,
        reviewCardsPerDay: updated.reviewCardsPerDay,
        headerLevel: updated.headerLevel,
        extraHeaderLevels: updated.extraHeaderLevels ?? [],
        reviewOrder: updated.reviewOrder,
        newCardOrder: parseNewCardOrder(updated.newCardOrder),
        learningSteps: updated.learningSteps,
        relearningSteps: updated.relearningSteps,
        fsrsRequestRetention: updated.fsrs.requestRetention,
        fsrsProfile: updated.fsrs.profile,
        clozeEnabled: updated.clozeEnabled,
        clozeShowContext: updated.clozeShowContext ?? "open",
        clozeGroupByLine: updated.clozeGroupByLine ?? false,
        inlineCardsEnabled: updated.inlineCardsEnabled ?? false,
        groupDailyLimits: updated.groupDailyLimits ?? false,
        buryRelatedCards: updated.buryRelatedCards ?? false,
        examEnabled: updated.examEnabled ?? false,
        examSettings: updated.examSettings ?? DEFAULT_EXAM_SETTINGS,
        ttsVoice: updated.ttsVoice,
        ttsRate: updated.ttsRate,
        ttsLang: updated.ttsLang,
        isDefault: updated.isDefault,
        created: updated.created,
        modified: modifiedAt,
      },
    });
  }

  async deleteProfile(id: string): Promise<void> {
    if (isDirectoryProfileId(id)) throw new Error("A deck directory profile changes only with its package");
    const profile = await this.getProfileById(id);
    if (!profile) {
      throw new Error(`Profile not found: ${id}`);
    }

    if (profile.isDefault) {
      return;
    }

    // Get DEFAULT profile ID
    const defaultProfile = await this.getDefaultProfile();

    // Reset all decks using this profile to DEFAULT
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.RESET_DECKS_TO_DEFAULT_PROFILE, [
      defaultProfile.id,
      now,
      id,
    ]);

    // Soft delete tag mappings owned by this profile. Note: we emit
    // tag_mapping_delete ops below for each affected mapping so other
    // devices see the cascade rather than guessing it from the profile
    // tombstone alone.
    const ownedMappings = await this.getTagMappingsForProfile(id);
    await this.executeSql(SQL_QUERIES.DELETE_TAG_MAPPINGS_FOR_PROFILE, [now, id]);
    for (const m of ownedMappings) {
      this.emitSyncOp({ o: "tag_mapping_delete", p: { id: m.id, deletedAt: now } });
    }

    // Soft delete profile
    await this.executeSql(SQL_QUERIES.DELETE_PROFILE, [now, now, id]);
    this.emitSyncOp({ o: "profile_delete", p: { id, deletedAt: now } });
  }

  async getDeckCountForProfile(profileId: string): Promise<number> {
    const results = (await this.querySql(SQL_QUERIES.COUNT_DECKS_USING_PROFILE, [profileId])) as (
      | string
      | number
      | null
    )[][];
    if (results.length === 0) return 0;
    return (results[0][0] as number) || 0;
  }

  async getDecksByProfile(profileId: string): Promise<Deck[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_DECKS_BY_PROFILE, [profileId])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseDeckRow(row));
  }

  // PROFILE TAG MAPPING OPERATIONS
  async createTagMapping(profileId: string, tag: string): Promise<string> {
    const id = `mapping_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const now = this.getCurrentTimestamp();

    await this.executeSql(SQL_QUERIES.INSERT_PROFILE_TAG_MAPPING, [
      id,
      profileId,
      tag,
      now,
    ]);

    this.emitSyncOp({
      o: "tag_mapping_upsert",
      p: { id, profileId, tag, created: now },
    });

    return id;
  }

  async getTagMappingsForProfile(profileId: string): Promise<ProfileTagMapping[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_TAG_MAPPINGS_FOR_PROFILE, [profileId])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseTagMappingRow(row));
  }

  async getAllTagMappings(): Promise<ProfileTagMapping[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_ALL_TAG_MAPPINGS)) as (
      | string
      | number
      | null
    )[][];
    return results.map((row) => this.parseTagMappingRow(row));
  }

  async getProfileIdForTag(tag: string): Promise<string | null> {
    return this.getProfileIdForTags([tag]);
  }

  async getProfileIdForTags(tags: readonly string[]): Promise<string | null> {
    const mappings = await this.getAllTagMappings();
    return pickProfileMapping(mappings, tags);
  }

  async deleteTagMapping(id: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.DELETE_TAG_MAPPING, [now, id]);
    this.emitSyncOp({ o: "tag_mapping_delete", p: { id, deletedAt: now } });
  }

  async applyProfileToTag(
    profileId: string,
    tag: string,
    scope?: TagScopeOptions
  ): Promise<number> {
    if (isDirectoryProfileId(profileId)) throw new Error("A deck directory profile changes only with its package");
    if (profileId === DEFAULT_PROFILE_ID) {
      // Remove explicit mapping so the tag inherits from its parent
      const existingMappings = await this.getAllTagMappings();
      const existing = existingMappings.find(m => m.tag === tag);
      if (existing) {
        await this.deleteTagMapping(existing.id);
      }
    } else {
      // Upsert mapping via UNIQUE(tag)
      await this.createTagMapping(profileId, tag);
    }

    // Re-resolve every deck rather than only the ones sitting under `tag`: a deck
    // can reach this mapping through a flat tag too, and resolution is the single
    // source of truth for which profile wins, so a recompute-and-compare needs no
    // special case for child tags that carry a mapping of their own.
    const allDecks = await this.getAllDecks();
    const allMappings = await this.getAllTagMappings();
    const effectiveScope = scope ?? { baseTag: DEFAULT_BASE_TAG };
    const liveProfiles = new Set((await this.getAllProfiles()).map((profile) => profile.id));
    const packageProfiles = directoryDeckProfiles(await this.listDirectoryDecks());
    let count = 0;

    for (const deck of allDecks) {
      const resolvedProfileId = isDirectoryDeck(deck)
        ? (livePackageProfile(packageProfiles, liveProfiles, deck.id) ?? DEFAULT_PROFILE_ID)
        : pickProfileMapping(allMappings, studyTagsFor(deck, effectiveScope)) || DEFAULT_PROFILE_ID;
      if (deck.profileId === resolvedProfileId) continue;
      await this.updateDeck(deck.id, { profileId: resolvedProfileId });
      // The new profile may have a different headerLevel / clozeEnabled, so the
      // cached parsed flashcards no longer reflect parsing rules. Reset the mtime
      // gate so the next sync reparses this deck.
      await this.setDeckLastSyncedMtime(deck.id, 0);
      count++;
    }

    return count;
  }

  // HELPER METHODS FOR BACKWARD COMPATIBILITY
  async getDeckWithProfile(deckId: string): Promise<DeckWithProfile | null> {
    const deck = await this.getDeckById(deckId);
    if (!deck) return null;

    let profile = await this.getProfileById(deck.profileId);
    if (!profile) {
      // Profile not found - fall back to DEFAULT profile
      console.warn(`Profile ${deck.profileId} not found for deck ${deck.id}. Reverting to DEFAULT profile.`);
      profile = await this.getDefaultProfile();

      // Update deck to use DEFAULT profile
      await this.updateDeck(deck.id, { profileId: profile.id });
      deck.profileId = profile.id;
    }

    return deckWithProfile(deck, profile);
  }

  async getAllDecksWithProfiles(): Promise<DeckWithProfile[]> {
    const decks = await this.getAllDecks();
    const profiles = await this.getAllProfiles();
    const profileMap = new Map(profiles.map(p => [p.id, p]));
    const defaultProfile = await this.getDefaultProfile();

    const result: DeckWithProfile[] = [];
    for (const deck of decks) {
      let profile = profileMap.get(deck.profileId);
      if (!profile) {
        // Profile not found - fall back to DEFAULT profile
        console.warn(`Profile ${deck.profileId} not found for deck ${deck.id}. Reverting to DEFAULT profile.`);
        profile = defaultProfile;

        // Update deck to use DEFAULT profile
        await this.updateDeck(deck.id, { profileId: profile.id });
        deck.profileId = profile.id;
      }
      result.push(deckWithProfile(deck, profile));
    }
    return result;
  }

  // FLASHCARD OPERATIONS
  async createFlashcard(
    flashcard: Omit<Flashcard, "id" | "created" | "modified"> & { id?: string }
  ): Promise<void> {
    const now = this.getCurrentTimestamp();
    // Use provided ID first, then generate from front text
    const flashcardId = flashcard.id || generateFlashcardId(flashcard.front);
    const flashcardWithId = {
      ...flashcard,
      id: flashcardId,
      created: now,
      modified: now,
    };

    const sql = `INSERT OR IGNORE INTO flashcards
                 (id, deck_id, front, back, type, source_file, content_hash, breadcrumb, notes,
                  cloze_text, cloze_order, source_node_id, edge_id, hint, state, due_date,
                  interval, repetitions, difficulty, stability, lapses, last_reviewed, created, modified, tags,
                  suspended_at, buried_until)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    await this.executeSql(sql, [
      flashcardWithId.id,
      flashcardWithId.deckId,
      flashcardWithId.front,
      flashcardWithId.back,
      flashcardWithId.type,
      flashcardWithId.sourceFile,
      flashcardWithId.contentHash,
      flashcardWithId.breadcrumb || "",
      flashcardWithId.notes || "",
      flashcardWithId.clozeText ?? null,
      flashcardWithId.clozeOrder ?? null,
      flashcardWithId.sourceNodeId ?? null,
      flashcardWithId.edgeId ?? null,
      flashcardWithId.hint || "",
      flashcardWithId.state,
      flashcardWithId.dueDate,
      flashcardWithId.interval,
      flashcardWithId.repetitions,
      flashcardWithId.difficulty,
      flashcardWithId.stability,
      flashcardWithId.lapses,
      flashcardWithId.lastReviewed,
      flashcardWithId.created,
      flashcardWithId.modified,
      serializeTags(flashcardWithId.tags),
      flashcardWithId.suspendedAt ?? null,
      flashcardWithId.buriedUntil ?? null,
    ]);
  }

  async getFlashcardById(flashcardId: string): Promise<Flashcard | null> {
    const sql = `SELECT * FROM flashcards WHERE id = ?`;
    const results = (await this.querySql(sql, [flashcardId])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.rowToFlashcard(results[0]) : null;
  }

  async getFlashcardsByDeck(deckId: string): Promise<Flashcard[]> {
    const sql = `SELECT * FROM flashcards WHERE deck_id = ? ORDER BY created, rowid`;
    const results = (await this.querySql(sql, [deckId])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async getAllFlashcards(): Promise<Flashcard[]> {
    const sql = `SELECT * FROM flashcards WHERE deck_id NOT IN (${UNTAGGED_DECK_IDS}) ORDER BY created`;
    const results = (await this.querySql(sql, [])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async getAllFlashcardTags(): Promise<string[]> {
    const sql = `SELECT DISTINCT tags FROM flashcards WHERE tags != '' AND deck_id NOT IN (${UNTAGGED_DECK_IDS})`;
    const results = (await this.querySql(sql, [])) as (string | number | null)[][];
    const tagSet = new Set<string>();
    for (const row of results) {
      const tagStr = (row[0] as string) || "";
      for (const tag of tagStr.split(",")) {
        const trimmed = tag.trim();
        if (trimmed.length > 0) tagSet.add(trimmed);
      }
    }
    return Array.from(tagSet).sort();
  }

  async getDueFlashcards(deckId: string): Promise<Flashcard[]> {
    const now = this.getCurrentTimestamp();
    const sql = `SELECT * FROM flashcards WHERE deck_id = ? AND due_date <= ?
      AND suspended_at IS NULL AND ${NOT_ARCHIVED}
      AND (buried_until IS NULL OR buried_until <= ?)
      ORDER BY due_date`;
    const results = (await this.querySql(sql, [deckId, now, now])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async getReviewableFlashcards(deckId: string): Promise<Flashcard[]> {
    const now = this.getCurrentTimestamp();
    const sql = `SELECT * FROM flashcards WHERE deck_id = ? AND (state = 'new' OR due_date <= ?)
      AND suspended_at IS NULL AND ${NOT_ARCHIVED}
      AND (buried_until IS NULL OR buried_until <= ?)
      ORDER BY due_date`;
    const results = (await this.querySql(sql, [deckId, now, now])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async getNewCardsForReview(deckId: string): Promise<Flashcard[]> {
    const now = this.getCurrentTimestamp();
    const sql = `SELECT * FROM flashcards WHERE deck_id = ? AND state = 'new'
      AND suspended_at IS NULL AND ${NOT_ARCHIVED}
      AND (buried_until IS NULL OR buried_until <= ?)
      ORDER BY created LIMIT 100`;
    const results = (await this.querySql(sql, [deckId, now])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async getReviewCardsForReview(deckId: string): Promise<Flashcard[]> {
    const now = this.getCurrentTimestamp();
    const sql = `SELECT * FROM flashcards WHERE deck_id = ? AND state = 'review' AND due_date <= ?
      AND suspended_at IS NULL AND ${NOT_ARCHIVED}
      AND (buried_until IS NULL OR buried_until <= ?)
      ORDER BY due_date LIMIT 100`;
    const results = (await this.querySql(sql, [deckId, now, now])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToFlashcard(row)
    );
  }

  async updateFlashcard(
    flashcardId: string,
    updates: Partial<Flashcard>
  ): Promise<void> {
    const updateFields: string[] = [];
    const params: (string | number | null)[] = [];

    // `modified` is auto-stamped to "now" UNLESS the caller passed an
    // explicit value (e.g. the sync-log rate handler sets it to the source
    // device's reviewedAt so the modified-match guard in rate_undo works).
    const callerProvidedModified = updates.modified !== undefined;

    Object.keys(updates).forEach((key) => {
      if (updates[key as keyof Flashcard] !== undefined && key !== "id") {
        if (key === "deckId") {
          updateFields.push("deck_id = ?");
        } else if (key === "sourceFile") {
          updateFields.push("source_file = ?");
        } else if (key === "contentHash") {
          updateFields.push("content_hash = ?");
        } else if (key === "dueDate") {
          updateFields.push("due_date = ?");
        } else if (key === "lastReviewed") {
          updateFields.push("last_reviewed = ?");
        } else if (key === "clozeText") {
          updateFields.push("cloze_text = ?");
        } else if (key === "clozeOrder") {
          updateFields.push("cloze_order = ?");
        } else if (key === "sourceNodeId") {
          updateFields.push("source_node_id = ?");
        } else if (key === "edgeId") {
          updateFields.push("edge_id = ?");
        } else if (key === "suspendedAt") {
          updateFields.push("suspended_at = ?");
        } else if (key === "buriedUntil") {
          updateFields.push("buried_until = ?");
        } else {
          updateFields.push(`${key} = ?`);
        }
        if (key === "tags") {
          params.push(serializeTags(updates.tags));
        } else {
          params.push(updates[key as keyof Flashcard] as string | number | null ?? null);
        }
      }
    });

    if (!callerProvidedModified) {
      updateFields.push("modified = ?");
      params.push(this.getCurrentTimestamp());
    }
    params.push(flashcardId);

    const sql = `UPDATE flashcards SET ${updateFields.join(", ")} WHERE id = ?`;
    await this.executeSql(sql, params);

    // Keep the durable overlay in lockstep when suspend/bury is set this way
    // (e.g. legacy-history import).
    const overlayFields: { suspendedAt?: string | null; buriedUntil?: string | null } = {};
    if (updates.suspendedAt !== undefined) overlayFields.suspendedAt = updates.suspendedAt;
    if (updates.buriedUntil !== undefined) overlayFields.buriedUntil = updates.buriedUntil;
    if (Object.keys(overlayFields).length > 0) {
      await this.upsertCardStateOverlays(
        [flashcardId],
        overlayFields,
        updates.modified ?? this.getCurrentTimestamp()
      );
    }
  }

  async updateFlashcardDeckIds(
    oldDeckId: string,
    newDeckId: string
  ): Promise<void> {
    const sql = `UPDATE flashcards SET deck_id = ? WHERE deck_id = ?`;
    await this.executeSql(sql, [newDeckId, oldDeckId]);
  }

  async migrateFlashcardIdentity(
    oldId: string,
    newCard: Omit<Flashcard, "created" | "modified">
  ): Promise<void> {
    const now = this.getCurrentTimestamp();

    // Update flashcard ID and content
    await this.executeSql(
      `UPDATE flashcards
             SET id = ?, front = ?, back = ?, content_hash = ?, notes = ?, tags = ?, modified = ?
             WHERE id = ?`,
      [newCard.id, newCard.front, newCard.back, newCard.contentHash, newCard.notes || "", serializeTags(newCard.tags), now, oldId]
    );

    // Migrate review_logs to new ID (critical since FK removed)
    await this.executeSql(
      `UPDATE review_logs SET flashcard_id = ? WHERE flashcard_id = ?`,
      [newCard.id, oldId]
    );

    await this.executeSql(
      `INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
       SELECT ?, suspended_at, buried_until, modified FROM card_state_overlays WHERE flashcard_id = ?
       ON CONFLICT(flashcard_id) DO UPDATE SET
         suspended_at = excluded.suspended_at,
         buried_until = excluded.buried_until,
         modified = excluded.modified
       WHERE excluded.modified > card_state_overlays.modified`,
      [newCard.id, oldId]
    );
    await this.executeSql(
      `DELETE FROM card_state_overlays WHERE flashcard_id = ?`,
      [oldId]
    );
    await this.executeSql(`UPDATE OR IGNORE card_tags SET flashcard_id = ? WHERE flashcard_id = ?`, [newCard.id, oldId]);
  }

  async deleteFlashcard(id: string): Promise<void> {
    const sql = `DELETE FROM flashcards WHERE id = ?`;
    await this.executeSql(sql, [id]);
  }

  async deleteFlashcardsByFile(sourceFile: string): Promise<void> {
    const sql = `DELETE FROM flashcards WHERE source_file = ?`;
    await this.executeSql(sql, [sourceFile]);
  }

  // BATCH OPERATIONS
  async batchCreateFlashcards(
    flashcards: Array<Omit<Flashcard, "created" | "modified">>
  ): Promise<void> {
    if (flashcards.length === 0) return;

    const now = this.getCurrentTimestamp();
    const sql = `INSERT OR IGNORE INTO flashcards
                 (id, deck_id, front, back, type, source_file, content_hash, breadcrumb, notes,
                  cloze_text, cloze_order, source_node_id, edge_id, hint, state, due_date,
                  interval, repetitions, difficulty, stability, lapses, last_reviewed, created, modified, tags,
                  suspended_at, buried_until)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    for (const flashcard of flashcards) {
      await this.executeSql(sql, [
        flashcard.id,
        flashcard.deckId,
        flashcard.front,
        flashcard.back,
        flashcard.type,
        flashcard.sourceFile,
        flashcard.contentHash,
        flashcard.breadcrumb || "",
        flashcard.notes || "",
        flashcard.clozeText ?? null,
        flashcard.clozeOrder ?? null,
        flashcard.sourceNodeId ?? null,
        flashcard.edgeId ?? null,
        flashcard.hint || "",
        flashcard.state,
        flashcard.dueDate,
        flashcard.interval,
        flashcard.repetitions,
        flashcard.difficulty,
        flashcard.stability,
        flashcard.lapses,
        flashcard.lastReviewed,
        now,
        now,
        serializeTags(flashcard.tags),
        flashcard.suspendedAt ?? null,
        flashcard.buriedUntil ?? null,
      ]);
    }
  }

  async batchUpdateFlashcards(
    updates: Array<{ id: string; updates: Partial<Flashcard> }>
  ): Promise<void> {
    if (updates.length === 0) return;

    for (const update of updates) {
      await this.updateFlashcard(update.id, update.updates);
    }
  }

  async batchDeleteFlashcards(flashcardIds: string[]): Promise<void> {
    if (flashcardIds.length === 0) return;

    const placeholders = flashcardIds.map(() => "?").join(",");
    const sql = `DELETE FROM flashcards WHERE id IN (${placeholders})`;
    await this.executeSql(sql, flashcardIds);
  }

  // Delete flashcards whose deck no longer exists (deck_id points at a deleted
  // deck row). Orphans accumulate from FK-off migrations and older deletes. Run on
  // a full sync AFTER the per-deck sync has adopted any orphan matching a live file,
  // so only truly-dangling cards are removed. review_logs have no FK to flashcards,
  // so review history survives and re-import can still restore FSRS. Returns the
  // number of cards removed.
  async pruneOrphanedFlashcards(): Promise<number> {
    const sql = "SELECT id FROM flashcards WHERE deck_id NOT IN (SELECT id FROM decks)";
    const orphans = await this.querySql<{ id: string }>(sql, [], { asObject: true });
    if (orphans.length === 0) return 0;
    await this.executeSql(
      `DELETE FROM custom_deck_cards WHERE flashcard_id IN (
         SELECT id FROM flashcards WHERE deck_id NOT IN (SELECT id FROM decks)
       )`,
      []
    );
    await this.executeSql(
      "DELETE FROM flashcards WHERE deck_id NOT IN (SELECT id FROM decks)",
      []
    );
    return orphans.length;
  }

  // COUNT OPERATIONS. Queue counts exclude suspended + actively-buried cards;
  // total/maturity counts (countTotalCards, countMatureCards) include them.
  async countNewCards(deckId: string): Promise<number> {
    const now = this.getCurrentTimestamp();
    const sql =
      `SELECT COUNT(*) as count FROM flashcards WHERE deck_id = ? AND state = 'new'
       AND suspended_at IS NULL AND ${NOT_ARCHIVED}
       AND (buried_until IS NULL OR buried_until <= ?)`;
    const results = await this.querySql<CountResult>(sql, [deckId, now], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  async countDueCards(deckId: string): Promise<number> {
    const now = this.getCurrentTimestamp();
    const sql = `SELECT COUNT(*) as count FROM flashcards WHERE deck_id = ? AND state = 'review' AND due_date <= ?
      AND suspended_at IS NULL AND ${NOT_ARCHIVED}
      AND (buried_until IS NULL OR buried_until <= ?)`;
    const results = await this.querySql<CountResult>(sql, [deckId, now, now], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  async countTotalCards(deckId: string): Promise<number> {
    const sql = "SELECT COUNT(*) as count FROM flashcards WHERE deck_id = ?";
    const results = await this.querySql<CountResult>(sql, [deckId], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  // Total cards across all decks in one query.
  async countAllCards(): Promise<number> {
    const results = await this.querySql<CountResult>(
      "SELECT COUNT(*) as count FROM flashcards",
      [],
      { asObject: true }
    );
    return results[0]?.count || 0;
  }

  async countMatureCards(deckId: string): Promise<number> {
    const results = await this.querySql<CountResult>(
      "SELECT COUNT(*) as count FROM flashcards WHERE deck_id = ? AND state = 'review' AND stability >= ?",
      [deckId, MATURE_STABILITY_DAYS],
      { asObject: true }
    );
    return results[0]?.count || 0;
  }

  // Per-deck card counts (total / new / due / mature) for ALL decks in a single
  // grouped query — the batched equivalent of countTotalCards + countNewCards +
  // countDueCards + countMatureCards run per deck. Predicates mirror those
  // methods exactly (queue counts exclude suspended/actively-buried cards).
  async getDeckCardStatsBatch(): Promise<
    { deckId: string; total: number; newCount: number; dueCount: number; matureCount: number }[]
  > {
    const now = this.getCurrentTimestamp();
    const sql = `
      SELECT deck_id,
        COUNT(*) AS total,
        SUM(CASE WHEN state = 'new' AND suspended_at IS NULL AND ${NOT_ARCHIVED}
                 AND (buried_until IS NULL OR buried_until <= ?) THEN 1 ELSE 0 END) AS new_count,
        SUM(CASE WHEN state = 'review' AND due_date <= ? AND suspended_at IS NULL AND ${NOT_ARCHIVED}
                 AND (buried_until IS NULL OR buried_until <= ?) THEN 1 ELSE 0 END) AS due_count,
        SUM(CASE WHEN state = 'review' AND stability >= ${MATURE_STABILITY_DAYS} THEN 1 ELSE 0 END) AS mature_count
      FROM flashcards
      WHERE deck_id NOT IN (${UNTAGGED_DECK_IDS})
      GROUP BY deck_id`;
    const rows = await this.querySql<{
      deck_id: string;
      total: number;
      new_count: number;
      due_count: number;
      mature_count: number;
    }>(sql, [now, now, now], { asObject: true });
    return rows.map((r) => ({
      deckId: r.deck_id,
      total: r.total ?? 0,
      newCount: r.new_count ?? 0,
      dueCount: r.due_count ?? 0,
      matureCount: r.mature_count ?? 0,
    }));
  }

  // Per-deck "studied today" counts (distinct new / review cards) for ALL decks
  // in a single grouped query — the batched equivalent of getDailyReviewCounts.
  async getDailyReviewCountsBatch(
    nextDayStartsAt = 4
  ): Promise<{ deckId: string; newCount: number; reviewCount: number }[]> {
    const now = new Date();
    const studyDayStart = this.getStudyDayStart(now, nextDayStartsAt);
    const studyDayEnd = this.getStudyDayEnd(now, nextDayStartsAt);
    const sql = `
      SELECT f.deck_id,
        COUNT(DISTINCT CASE WHEN r.old_state = 'new' THEN r.flashcard_id END) AS new_count,
        COUNT(DISTINCT CASE WHEN r.old_state = 'review' THEN r.flashcard_id END) AS review_count
      FROM review_logs r
      JOIN flashcards f ON r.flashcard_id = f.id
      WHERE r.reviewed_at >= ? AND r.reviewed_at < ?
      GROUP BY f.deck_id`;
    const rows = await this.querySql<{
      deck_id: string;
      new_count: number;
      review_count: number;
    }>(sql, [studyDayStart, studyDayEnd], { asObject: true });
    return rows.map((r) => ({
      deckId: r.deck_id,
      newCount: r.new_count ?? 0,
      reviewCount: r.review_count ?? 0,
    }));
  }

  // Today's reviews first, then their cards: probing each of a deck's cards reads all over a long history.
  async countNewCardsToday(deckId: string, nextDayStartsAt = 4): Promise<number> {
    const now = new Date();
    const studyDayStart = this.getStudyDayStart(now, nextDayStartsAt);
    const studyDayEnd = this.getStudyDayEnd(now, nextDayStartsAt);

    const sql = `SELECT COUNT(DISTINCT r.flashcard_id) as count
                 FROM review_logs r
                 JOIN flashcards f ON +r.flashcard_id = f.id
                 WHERE f.deck_id = ?
                   AND r.reviewed_at >= ?
                   AND r.reviewed_at < ?
                   AND r.old_state = 'new'`;
    const results = await this.querySql<CountResult>(sql, [deckId, studyDayStart, studyDayEnd], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  async countReviewCardsToday(deckId: string, nextDayStartsAt = 4): Promise<number> {
    const now = new Date();
    const studyDayStart = this.getStudyDayStart(now, nextDayStartsAt);
    const studyDayEnd = this.getStudyDayEnd(now, nextDayStartsAt);

    const sql = `SELECT COUNT(DISTINCT r.flashcard_id) as count
                 FROM review_logs r
                 JOIN flashcards f ON +r.flashcard_id = f.id
                 WHERE f.deck_id = ?
                   AND r.reviewed_at >= ?
                   AND r.reviewed_at < ?
                   AND r.old_state = 'review'`;
    const results = await this.querySql<CountResult>(sql, [deckId, studyDayStart, studyDayEnd], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  async countCardsStudiedTodayAllDecks(nextDayStartsAt = 4): Promise<number> {
    const now = new Date();
    const studyDayStart = this.getStudyDayStart(now, nextDayStartsAt);
    const studyDayEnd = this.getStudyDayEnd(now, nextDayStartsAt);

    // Distinct cards studied today across all decks — both new (first study,
    // old_state 'new') and review cards — for the global daily cap.
    const sql = `SELECT COUNT(DISTINCT flashcard_id) as count
                 FROM review_logs
                 WHERE reviewed_at >= ?
                   AND reviewed_at < ?
                   AND old_state IN ('new', 'review')`;
    const results = await this.querySql<CountResult>(sql, [studyDayStart, studyDayEnd], {
      asObject: true,
    });
    return results[0]?.count || 0;
  }

  /**
   * Calculates the start of the current Study Day in UTC
   */
  private getStudyDayStart(now: Date, nextDayStartsAt: number): string {
    const localMidnight = new Date(now);
    localMidnight.setHours(0, 0, 0, 0);

    const studyDayStart = new Date(localMidnight);
    studyDayStart.setHours(nextDayStartsAt, 0, 0, 0);

    // If current time is before the study day rollover, use previous day
    if (now < studyDayStart) {
      studyDayStart.setDate(studyDayStart.getDate() - 1);
    }

    return studyDayStart.toISOString();
  }

  /**
   * Calculates the end of the current Study Day in UTC
   */
  private getStudyDayEnd(now: Date, nextDayStartsAt: number): string {
    const start = new Date(this.getStudyDayStart(now, nextDayStartsAt));
    start.setHours(start.getHours() + 24);
    return start.toISOString();
  }

  // REVIEW LOG OPERATIONS
  async createReviewLog(log: Omit<ReviewLog, "id">): Promise<void> {
    const logId = `log_${Date.now()}_${Math.random()
      .toString(36)
      .substring(2, 11)}`;
    await this.insertReviewLog({ ...log, id: logId });
  }

  async insertReviewLog(reviewLog: ReviewLog): Promise<void> {
    // Build dynamic SQL to only include defined values
    this.debugLog("Inserting review log: ", reviewLog);
    const columns: string[] = [];
    const placeholders: string[] = [];
    const params: SqlJsValue[] = [];

    // Required fields
    const requiredFields: [string, SqlJsValue][] = [
      ["id", reviewLog.id],
      ["flashcard_id", reviewLog.flashcardId],
      ["reviewed_at", reviewLog.reviewedAt],
      ["rating", reviewLog.rating],
      ["rating_label", reviewLog.ratingLabel],
      ["old_state", reviewLog.oldState],
      ["old_repetitions", reviewLog.oldRepetitions],
      ["old_lapses", reviewLog.oldLapses],
      ["old_stability", reviewLog.oldStability],
      ["old_difficulty", reviewLog.oldDifficulty],
      ["new_state", reviewLog.newState],
      ["new_repetitions", reviewLog.newRepetitions],
      ["new_lapses", reviewLog.newLapses],
      ["new_stability", reviewLog.newStability],
      ["new_difficulty", reviewLog.newDifficulty],
      ["old_interval_minutes", reviewLog.oldIntervalMinutes],
      ["new_interval_minutes", reviewLog.newIntervalMinutes],
      ["old_due_at", reviewLog.oldDueAt],
      ["new_due_at", reviewLog.newDueAt],
      ["elapsed_days", reviewLog.elapsedDays],
      ["retrievability", reviewLog.retrievability],
      ["request_retention", reviewLog.requestRetention],
      ["profile", reviewLog.profile],
      ["maximum_interval_days", reviewLog.maximumIntervalDays],
      ["min_minutes", reviewLog.minMinutes],
      ["fsrs_weights_version", reviewLog.fsrsWeightsVersion],
      ["scheduler_version", reviewLog.schedulerVersion],
    ];

    // Optional fields - only include if defined and not null/undefined
    const optionalFields: [string, SqlJsValue][] = [
      ["last_reviewed_at", reviewLog.lastReviewedAt || null],
      ["session_id", reviewLog.sessionId || null],
      ["shown_at", reviewLog.shownAt || null],
      ["time_elapsed_ms", reviewLog.timeElapsedMs || null],
      ["note_model_id", reviewLog.noteModelId || null],
      ["card_template_id", reviewLog.cardTemplateId || null],
      ["content_hash", reviewLog.contentHash || null],
      ["client", reviewLog.client || null],
      ["fsrs_weight_set_id", reviewLog.fsrsWeightSetId || null],
    ];

    // Add all required fields
    for (const [column, value] of requiredFields) {
      if (value === undefined) {
        this.debugLog(
          `Required field '${column}' is undefined in review log. Full log:`,
          reviewLog
        );
        throw new Error(
          `Required field '${column}' is undefined in review log`
        );
      }
      columns.push(column);
      placeholders.push("?");
      params.push(value);
    }

    // Add optional fields only if they have values
    for (const [column, value] of optionalFields) {
      if (value !== null && value !== undefined) {
        columns.push(column);
        placeholders.push("?");
        params.push(value);
      }
    }

    const sql = `INSERT INTO review_logs (${columns.join(
      ", "
    )}) VALUES (${placeholders.join(", ")})`;
    await this.querySql(sql, params);
  }

  async getLatestReviewLogForFlashcard(
    flashcardId: string
  ): Promise<ReviewLog | null> {
    const sql = `SELECT * FROM review_logs WHERE flashcard_id = ? ORDER BY reviewed_at DESC LIMIT 1`;
    const results = await this.querySql<ReviewLogRow>(sql, [flashcardId], {
      asObject: true,
    });

    if (results.length === 0) return null;

    const row = results[0];
    return {
      id: row.id,
      flashcardId: row.flashcard_id,
      sessionId: row.session_id || undefined,
      lastReviewedAt: row.last_reviewed_at,
      reviewedAt: row.reviewed_at,
      rating: row.rating as 1 | 2 | 3 | 4,
      ratingLabel: this.getRatingLabel(row.rating),
      timeElapsedMs: row.time_elapsed_ms,
      oldState: row.old_state as "new" | "review",
      oldRepetitions: row.old_repetitions,
      oldLapses: row.old_lapses,
      oldStability: row.old_stability,
      oldDifficulty: row.old_difficulty,
      newState: row.new_state as "new" | "review",
      newRepetitions: row.new_repetitions,
      newLapses: row.new_lapses,
      newStability: row.new_stability,
      newDifficulty: row.new_difficulty,
      oldIntervalMinutes: row.old_interval_minutes,
      newIntervalMinutes: row.new_interval_minutes,
      oldDueAt: row.old_due_at,
      newDueAt: row.new_due_at,
      elapsedDays: row.elapsed_days,
      retrievability: row.retrievability,
      requestRetention: row.request_retention,
      profile: row.profile as "INTENSIVE" | "STANDARD" | "TRAINED",
      maximumIntervalDays: row.maximum_interval_days,
      minMinutes: row.min_minutes,
      fsrsWeightsVersion: row.fsrs_weights_version,
      schedulerVersion: row.scheduler_version,
      fsrsWeightSetId: row.fsrs_weight_set_id ?? null,
    };
  }

  async getAllReviewLogs(): Promise<ReviewLog[]> {
    const sql = `SELECT * FROM review_logs ORDER BY reviewed_at DESC`;
    const results = await this.querySql<ReviewLogRow>(sql, [], {
      asObject: true,
    });

    return results.map((row) => ({
      id: row.id,
      flashcardId: row.flashcard_id,
      sessionId: row.session_id || undefined,
      lastReviewedAt: row.last_reviewed_at,
      reviewedAt: row.reviewed_at,
      rating: row.rating as 1 | 2 | 3 | 4,
      ratingLabel: this.getRatingLabel(row.rating),
      timeElapsedMs: row.time_elapsed_ms,
      oldState: row.old_state as "new" | "review",
      oldRepetitions: row.old_repetitions,
      oldLapses: row.old_lapses,
      oldStability: row.old_stability,
      oldDifficulty: row.old_difficulty,
      newState: row.new_state as "new" | "review",
      newRepetitions: row.new_repetitions,
      newLapses: row.new_lapses,
      newStability: row.new_stability,
      newDifficulty: row.new_difficulty,
      oldIntervalMinutes: row.old_interval_minutes,
      newIntervalMinutes: row.new_interval_minutes,
      oldDueAt: row.old_due_at,
      newDueAt: row.new_due_at,
      elapsedDays: row.elapsed_days,
      retrievability: row.retrievability,
      requestRetention: row.request_retention,
      profile: row.profile as "INTENSIVE" | "STANDARD" | "TRAINED",
      maximumIntervalDays: row.maximum_interval_days,
      minMinutes: row.min_minutes,
      fsrsWeightsVersion: row.fsrs_weights_version,
      schedulerVersion: row.scheduler_version,
      fsrsWeightSetId: row.fsrs_weight_set_id ?? null,
    }));
  }

  async reviewLogExists(reviewLogId: string): Promise<boolean> {
    const sql = `SELECT 1 as found FROM review_logs WHERE id = ? LIMIT 1`;
    const results = await this.querySql(sql, [reviewLogId], {
      asObject: true,
    });
    return results.length > 0;
  }

  // OPTIMIZED REVIEW LOG QUERIES FOR STATISTICS
  async getReviewLogsByDeck(deckId: string): Promise<ReviewLog[]> {
    const sql = `
      SELECT rl.*
      FROM review_logs rl
      JOIN flashcards f ON rl.flashcard_id = f.id
      WHERE f.deck_id = ?
      ORDER BY rl.reviewed_at DESC
    `;
    const results = await this.querySql(sql, [deckId], { asObject: true });
    return this.mapRowsToReviewLogs(results as ReviewLogRow[]);
  }

  async getReviewLogsByDecks(deckIds: string[]): Promise<ReviewLog[]> {
    if (deckIds.length === 0) return [];

    const placeholders = deckIds.map(() => "?").join(",");
    const sql = `
      SELECT rl.*
      FROM review_logs rl
      JOIN flashcards f ON rl.flashcard_id = f.id
      WHERE f.deck_id IN (${placeholders})
      ORDER BY rl.reviewed_at DESC
    `;
    const results = await this.querySql(sql, deckIds, { asObject: true });
    return this.mapRowsToReviewLogs(results as ReviewLogRow[]);
  }

  /**
   * Every review log, used by the global FSRS weight optimizer. All profiles feed
   * training — STANDARD, the user's TRAINED reviews (iterative self-improvement), and
   * legacy INTENSIVE-era rows, which are valid observations now that the sub-day weight
   * overrides are gone.
   *
   * Returns oldest-first ordering for chronological replay.
   */
  async getReviewLogsForTraining(): Promise<ReviewLog[]> {
    const sql = `
      SELECT *
      FROM review_logs
      ORDER BY reviewed_at ASC
    `;
    const results = await this.querySql(sql, [], { asObject: true });
    return this.mapRowsToReviewLogs(results as ReviewLogRow[]);
  }

  // ---- Trained FSRS weight sets ------------------------------------------

  private parseWeightSetRow(row: SqlRecord): FsrsWeightSet {
    let weights: number[] = [];
    try {
      const parsed = JSON.parse(String(row.weights));
      if (Array.isArray(parsed)) weights = parsed as number[];
    } catch {
      weights = [];
    }
    return {
      id: row.id as string,
      weights,
      trainedAt: row.trained_at as string,
      reviewsTrained: (row.reviews_trained as number) ?? 0,
      cardsTrained: (row.cards_trained as number) ?? 0,
      beforeLogLoss: (row.before_log_loss as number | null) ?? null,
      afterLogLoss: (row.after_log_loss as number | null) ?? null,
      steps: (row.steps as number) ?? 0,
      durationMs: (row.duration_ms as number) ?? 0,
      weightsVersion: (row.weights_version as string) ?? "fsrs-6",
      created: row.created as string,
      modified: row.modified as string,
      deletedAt: (row.deleted_at as string | null) ?? null,
    };
  }

  /**
   * Persist a trained weight set as a new (immutable) history row and return its id.
   * The active set is always the newest live row, so inserting one makes it active.
   */
  async saveTrainedWeightSet(
    input: Omit<FsrsWeightSet, "id" | "created" | "modified" | "deletedAt">
  ): Promise<string> {
    const id = `ws_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    const now = this.getCurrentTimestamp();
    const weightsJson = JSON.stringify(input.weights);
    const deletedAt = liveSetDeletedAt(input.weightsVersion);
    await this.executeSql(SQL_QUERIES.INSERT_WEIGHT_SET, [
      id,
      weightsJson,
      input.trainedAt,
      input.reviewsTrained,
      input.cardsTrained,
      input.beforeLogLoss,
      input.afterLogLoss,
      input.steps,
      input.durationMs,
      input.weightsVersion,
      now,
      now,
      deletedAt,
    ]);

    this.emitSyncOp({
      o: "weight_set_upsert",
      p: {
        id,
        weights: weightsJson,
        trainedAt: input.trainedAt,
        reviewsTrained: input.reviewsTrained,
        cardsTrained: input.cardsTrained,
        beforeLogLoss: input.beforeLogLoss,
        afterLogLoss: input.afterLogLoss,
        steps: input.steps,
        durationMs: input.durationMs,
        weightsVersion: input.weightsVersion,
        created: now,
        modified: now,
        deletedAt,
      },
    });

    return id;
  }

  async getActiveTrainedWeightSet(weightsVersion: string = FSRS6_WEIGHTS_VERSION): Promise<FsrsWeightSet | null> {
    const hidden = liveSetDeletedAt(weightsVersion) !== null;
    const results = await this.querySql<SqlRecord>(
      hidden ? SQL_QUERIES.GET_LIVE_HIDDEN_WEIGHT_SETS : SQL_QUERIES.GET_ACTIVE_WEIGHT_SET,
      hidden ? [weightsVersion] : [],
      { asObject: true }
    );
    return results.length > 0 ? this.parseWeightSetRow(results[0]) : null;
  }

  async getAllTrainedWeightSets(): Promise<FsrsWeightSet[]> {
    const results = await this.querySql<SqlRecord>(
      SQL_QUERIES.GET_ALL_WEIGHT_SETS,
      [],
      { asObject: true }
    );
    return results.map((row) => this.parseWeightSetRow(row));
  }

  /** Reset to defaults: soft-delete every live weight set (TRAINED decks then use shipped weights). */
  async clearTrainedWeights(weightsVersion: string = FSRS6_WEIGHTS_VERSION): Promise<void> {
    const hidden = liveSetDeletedAt(weightsVersion) !== null;
    const live = hidden
      ? (await this.querySql<SqlRecord>(SQL_QUERIES.GET_LIVE_HIDDEN_WEIGHT_SETS, [weightsVersion], { asObject: true })).map(
          (row) => this.parseWeightSetRow(row)
        )
      : await this.getAllTrainedWeightSets();
    if (live.length === 0) return;
    const now = this.getCurrentTimestamp();
    if (hidden) await this.executeSql(SQL_QUERIES.CLEAR_HIDDEN_WEIGHT_SETS, [now, now, weightsVersion]);
    else await this.executeSql(SQL_QUERIES.CLEAR_WEIGHT_SETS, [now, now]);
    for (const set of live) {
      this.emitSyncOp({
        o: "weight_set_upsert",
        p: {
          id: set.id,
          weights: JSON.stringify(set.weights),
          trainedAt: set.trainedAt,
          reviewsTrained: set.reviewsTrained,
          cardsTrained: set.cardsTrained,
          beforeLogLoss: set.beforeLogLoss,
          afterLogLoss: set.afterLogLoss,
          steps: set.steps,
          durationMs: set.durationMs,
          weightsVersion: set.weightsVersion,
          created: set.created,
          modified: now,
          deletedAt: now,
        },
      });
    }
  }

  async getLatestReviewLogForSession(
    sessionId: string
  ): Promise<ReviewLog | null> {
    const sql = `SELECT * FROM review_logs WHERE session_id = ? ORDER BY reviewed_at DESC LIMIT 1`;
    const results = await this.querySql<ReviewLogRow>(sql, [sessionId], {
      asObject: true,
    });
    if (results.length === 0) return null;
    return this.mapRowsToReviewLogs(results)[0];
  }

  async getReviewLogById(reviewLogId: string): Promise<ReviewLog | null> {
    const sql = `SELECT * FROM review_logs WHERE id = ? LIMIT 1`;
    const results = await this.querySql<ReviewLogRow>(sql, [reviewLogId], {
      asObject: true,
    });
    if (results.length === 0) return null;
    return this.mapRowsToReviewLogs(results)[0];
  }

  async deleteReviewLogById(reviewLogId: string): Promise<void> {
    await this.executeSql("DELETE FROM review_logs WHERE id = ?", [
      reviewLogId,
    ]);
  }

  private mapRowsToReviewLogs(results: ReviewLogRow[]): ReviewLog[] {
    return results.map((row) => ({
      id: row.id,
      flashcardId: row.flashcard_id,
      sessionId: row.session_id || undefined,
      lastReviewedAt: row.last_reviewed_at,
      reviewedAt: row.reviewed_at,
      rating: row.rating as 1 | 2 | 3 | 4,
      ratingLabel: this.getRatingLabel(row.rating),
      timeElapsedMs: row.time_elapsed_ms,
      oldState: row.old_state as "new" | "review",
      oldRepetitions: row.old_repetitions,
      oldLapses: row.old_lapses,
      oldStability: row.old_stability,
      oldDifficulty: row.old_difficulty,
      newState: row.new_state as "new" | "review",
      newRepetitions: row.new_repetitions,
      newLapses: row.new_lapses,
      newStability: row.new_stability,
      newDifficulty: row.new_difficulty,
      oldIntervalMinutes: row.old_interval_minutes,
      newIntervalMinutes: row.new_interval_minutes,
      oldDueAt: row.old_due_at,
      newDueAt: row.new_due_at,
      elapsedDays: row.elapsed_days,
      retrievability: row.retrievability,
      requestRetention: row.request_retention,
      profile: row.profile as "INTENSIVE" | "STANDARD" | "TRAINED",
      maximumIntervalDays: row.maximum_interval_days,
      minMinutes: row.min_minutes,
      fsrsWeightsVersion: row.fsrs_weights_version,
      schedulerVersion: row.scheduler_version,
      fsrsWeightSetId: row.fsrs_weight_set_id ?? null,
    }));
  }

  // REVIEW SESSION OPERATIONS
  async createReviewSession(
    session: Omit<ReviewSession, "id">
  ): Promise<string> {
    const sessionId = `session_${Date.now()}_${Math.random()
      .toString(36)
      .substring(2, 11)}`;
    await this.insertReviewSession({ ...session, id: sessionId });
    this.emitSyncOp({
      o: "session_start",
      p: {
        id: sessionId,
        deckId: session.deckId,
        startedAt: session.startedAt,
        goalTotal: session.goalTotal,
      },
    });
    return sessionId;
  }

  async getReviewSessionById(sessionId: string): Promise<ReviewSession | null> {
    const sql = `SELECT * FROM review_sessions WHERE id = ?`;
    const results = (await this.querySql(sql, [sessionId])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.rowToReviewSession(results[0]) : null;
  }

  async getActiveReviewSession(deckId: string): Promise<ReviewSession | null> {
    const sql = `SELECT * FROM review_sessions WHERE deck_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`;
    const results = (await this.querySql(sql, [deckId])) as (
      | string
      | number
      | null
    )[][];
    return results.length > 0 ? this.rowToReviewSession(results[0]) : null;
  }

  async getAllReviewSessions(): Promise<ReviewSession[]> {
    const sql = `SELECT * FROM review_sessions ORDER BY started_at DESC`;
    const results = (await this.querySql(sql, [])) as (
      | string
      | number
      | null
    )[][];
    return results.map((row: (string | number | null)[]) =>
      this.rowToReviewSession(row)
    );
  }

  async updateReviewSessionDoneUnique(
    sessionId: string,
    doneUnique: number
  ): Promise<void> {
    const sql = `UPDATE review_sessions SET done_unique = ? WHERE id = ?`;
    await this.executeSql(sql, [doneUnique, sessionId]);
    this.emitSyncOp({
      o: "session_progress",
      p: { id: sessionId, doneUnique },
    });
  }

  async endReviewSession(sessionId: string): Promise<void> {
    const endedAt = this.getCurrentTimestamp();
    const sql = `UPDATE review_sessions SET ended_at = ? WHERE id = ?`;
    await this.executeSql(sql, [endedAt, sessionId]);
    this.emitSyncOp({
      o: "session_end",
      p: { id: sessionId, endedAt },
    });
  }

  async insertReviewSession(session: ReviewSession): Promise<void> {
    const sql = `INSERT INTO review_sessions (id, deck_id, started_at, ended_at, goal_total, done_unique)
                 VALUES (?, ?, ?, ?, ?, ?)`;

    await this.executeSql(sql, [
      session.id,
      session.deckId,
      session.startedAt,
      session.endedAt ?? null,
      session.goalTotal,
      session.doneUnique,
    ]);
  }

  async reviewSessionExists(sessionId: string): Promise<boolean> {
    const sql = `SELECT 1 as found FROM review_sessions WHERE id = ? LIMIT 1`;
    const results = await this.querySql(sql, [sessionId], {
      asObject: true,
    });
    return results.length > 0;
  }

  async isCardReviewedInSession(
    sessionId: string,
    flashcardId: string
  ): Promise<boolean> {
    const sql = `SELECT 1 as found FROM review_logs WHERE session_id = ? AND flashcard_id = ? LIMIT 1`;
    const results = await this.querySql(sql, [sessionId, flashcardId], {
      asObject: true,
    });
    return results.length > 0;
  }

  async countCardReviewsInSession(
    sessionId: string,
    flashcardId: string
  ): Promise<number> {
    const sql = `SELECT COUNT(*) as count FROM review_logs WHERE session_id = ? AND flashcard_id = ?`;
    const results = await this.querySql<{ count: number }>(
      sql,
      [sessionId, flashcardId],
      { asObject: true }
    );
    return results.length > 0 ? results[0].count : 0;
  }

  // CRAM (DRILL) OPERATIONS
  // Isolated from real scheduling: these never touch flashcards or review_logs
  // and never emit sync ops. Cross-device convergence is handled by
  // merge-before-save (last-write-wins on `modified`).

  /**
   * How many reviewed plain cards on this profile's decks would become
   * questions if exam parsing were enabled (the type-flip warning count).
   * Classification can't run in SQL, so bodies are classified in TS.
   */
  async countReviewedCardsBecomingQuestions(profileId: string): Promise<number> {
    const rows = (await this.querySql(
      `SELECT f.back FROM flashcards f
       JOIN decks d ON d.id = f.deck_id
       WHERE d.profile_id = ? AND f.type = 'header-paragraph' AND f.state = 'review'`,
      [profileId]
    )) as (string | number | null)[][];
    let count = 0;
    for (const row of rows) {
      const kind = classifyExamBody((row[0] as string) ?? "").kind;
      if (kind === "mcq" || kind === "exercise") count++;
    }
    return count;
  }

  /** Ids of decks whose profile has exam questions enabled. */
  async getExamEnabledDeckIds(): Promise<string[]> {
    const rows = (await this.querySql(
      `SELECT d.id FROM decks d
       JOIN deckprofiles p ON p.id = d.profile_id
       WHERE p.exam_enabled = 1 AND p.deleted_at IS NULL
         AND d.id NOT IN (${UNTAGGED_DECK_IDS})`,
      []
    )) as (string | number | null)[][];
    return rows.map((row) => row[0] as string);
  }

  /** Per-deck exam health context (flag + grading mode) for validity badges. */
  async getDeckExamContexts(): Promise<
    Array<{ deckId: string; examEnabled: boolean; typedGrading: TypedGradingMode }>
  > {
    const rows = (await this.querySql(
      `SELECT d.id, p.exam_enabled, p.exam_settings FROM decks d
       JOIN deckprofiles p ON p.id = d.profile_id
       WHERE p.deleted_at IS NULL`,
      []
    )) as (string | number | null)[][];
    return rows.map((row) => ({
      deckId: row[0] as string,
      examEnabled: row[1] === 1,
      typedGrading: parseExamSettings(row[2] as string | null).typedGrading,
    }));
  }

  // EXAM ATTEMPT OPERATIONS
  // Append-only results store. No cross-worker transaction exists, so
  // completeExamSession writes answers first and the session row last — the
  // session row is the commit marker: partial answer writes stay invisible
  // (every query keys off exam_sessions) and re-runs are idempotent
  // (INSERT OR IGNORE + deterministic answer ids).

  async completeExamSession(
    session: Omit<ExamSession, "created">,
    answers: Array<Omit<ExamAnswer, "id" | "sessionId" | "created">>
  ): Promise<void> {
    const now = this.getCurrentTimestamp();
    for (const answer of answers) {
      await this.executeSql(SQL_QUERIES.INSERT_EXAM_ANSWER, [
        `${session.id}:${answer.ordinal}`,
        session.id,
        answer.flashcardId,
        answer.ordinal,
        answer.questionType,
        answer.gradingMethod,
        answer.prompt,
        answer.correctAnswer,
        answer.givenAnswer,
        answer.isCorrect ? 1 : 0,
        answer.timeMs ?? null,
        now,
      ]);
    }
    await this.executeSql(SQL_QUERIES.INSERT_EXAM_SESSION, [
      session.id,
      session.deckKey,
      session.deckKind,
      session.startedAt,
      session.endedAt,
      session.configJson,
      session.questionCount,
      session.correctCount,
      session.scorePct,
      session.passed ? 1 : 0,
      session.durationMs,
      now,
    ]);
    this.emitSyncOp({
      o: "exam_session_complete",
      p: { session: { ...session, created: now }, answers },
    });
  }

  async getExamSessionsForDeckKey(
    deckKey: string,
    limit = 50
  ): Promise<ExamSession[]> {
    const results = (await this.querySql(
      SQL_QUERIES.GET_EXAM_SESSIONS_FOR_DECK_KEY,
      [deckKey, limit]
    )) as (string | number | null)[][];
    return results.map((row) => this.rowToExamSession(row));
  }

  async getExamAnswersForSession(sessionId: string): Promise<ExamAnswer[]> {
    const results = (await this.querySql(
      SQL_QUERIES.GET_EXAM_ANSWERS_FOR_SESSION,
      [sessionId]
    )) as (string | number | null)[][];
    return results.map((row) => this.rowToExamAnswer(row));
  }

  async createCramSession(
    session: Omit<CramSession, "id" | "created" | "modified">
  ): Promise<string> {
    const id = `cram_${Date.now()}_${Math.random()
      .toString(36)
      .substring(2, 11)}`;
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.INSERT_CRAM_SESSION, [
      id,
      session.deckKey,
      session.deckKind,
      session.startedAt,
      session.endedAt ?? null,
      session.goalTotal,
      session.graduatedCount,
      now,
      now,
    ]);
    return id;
  }

  async getCramSessionById(id: string): Promise<CramSession | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_CRAM_SESSION_BY_ID, [
      id,
    ])) as (string | number | null)[][];
    return results.length > 0 ? this.rowToCramSession(results[0]) : null;
  }

  async getActiveCramSessionForDeck(
    deckKey: string
  ): Promise<CramSession | null> {
    const results = (await this.querySql(
      SQL_QUERIES.GET_ACTIVE_CRAM_SESSION_FOR_DECK,
      [deckKey]
    )) as (string | number | null)[][];
    return results.length > 0 ? this.rowToCramSession(results[0]) : null;
  }

  async updateCramSessionProgress(
    id: string,
    graduatedCount: number
  ): Promise<void> {
    await this.executeSql(SQL_QUERIES.UPDATE_CRAM_SESSION_PROGRESS, [
      graduatedCount,
      this.getCurrentTimestamp(),
      id,
    ]);
  }

  async endCramSession(id: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.UPDATE_CRAM_SESSION_END, [now, now, id]);
  }

  async batchCreateCramCards(
    cards: Array<Omit<CramCard, "created" | "modified">>
  ): Promise<void> {
    if (cards.length === 0) return;
    const now = this.getCurrentTimestamp();
    for (const card of cards) {
      await this.executeSql(SQL_QUERIES.INSERT_CRAM_CARD, [
        card.id,
        card.sessionId,
        card.flashcardId,
        card.tempState,
        card.tempStability,
        card.tempDifficulty,
        card.tempInterval,
        card.tempDueAt,
        card.reps,
        card.graduatedAt ?? null,
        now,
        now,
      ]);
    }
  }

  async getCramCardById(id: string): Promise<CramCard | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_CRAM_CARD_BY_ID, [
      id,
    ])) as (string | number | null)[][];
    return results.length > 0 ? this.rowToCramCard(results[0]) : null;
  }

  async getNextDueCramCard(sessionId: string): Promise<CramCard | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_NEXT_CRAM_CARD, [
      sessionId,
    ])) as (string | number | null)[][];
    return results.length > 0 ? this.rowToCramCard(results[0]) : null;
  }

  async countRemainingCramCards(sessionId: string): Promise<number> {
    const results = await this.querySql<{ count: number }>(
      SQL_QUERIES.COUNT_REMAINING_CRAM_CARDS,
      [sessionId],
      { asObject: true }
    );
    return results.length > 0 ? results[0].count : 0;
  }

  async updateCramCard(
    id: string,
    updates: {
      tempState: CramCard["tempState"];
      tempStability: number;
      tempDifficulty: number;
      tempInterval: number;
      tempDueAt: string;
      reps: number;
    }
  ): Promise<void> {
    await this.executeSql(SQL_QUERIES.UPDATE_CRAM_CARD, [
      updates.tempState,
      updates.tempStability,
      updates.tempDifficulty,
      updates.tempInterval,
      updates.tempDueAt,
      updates.reps,
      this.getCurrentTimestamp(),
      id,
    ]);
  }

  async graduateCramCard(
    id: string,
    graduatedAt: string,
    reps: number
  ): Promise<void> {
    await this.executeSql(SQL_QUERIES.GRADUATE_CRAM_CARD, [
      graduatedAt,
      reps,
      this.getCurrentTimestamp(),
      id,
    ]);
  }

  async restoreCramCard(card: CramCard): Promise<void> {
    await this.executeSql(SQL_QUERIES.RESTORE_CRAM_CARD, [
      card.tempState,
      card.tempStability,
      card.tempDifficulty,
      card.tempInterval,
      card.tempDueAt,
      card.reps,
      card.graduatedAt,
      this.getCurrentTimestamp(),
      card.id,
    ]);
  }

  async getDailyReviewCounts(
    deckId: string,
    nextDayStartsAt = 4
  ): Promise<{ newCount: number; reviewCount: number }> {
    const newCount = await this.countNewCardsToday(deckId, nextDayStartsAt);
    const reviewCount = await this.countReviewCardsToday(deckId, nextDayStartsAt);

    return { newCount, reviewCount };
  }

  // UTILITY OPERATIONS
  async purgeDatabase(): Promise<void> {
    await this.executeSql("DELETE FROM review_logs");
    await this.executeSql("DELETE FROM review_sessions");
    await this.executeSql("DELETE FROM flashcards");
    await this.executeSql("DELETE FROM decks");
  }

  async resetDeckProgress(deckId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.executeSql(SQL_QUERIES.DELETE_REVIEW_LOGS_FOR_DECK, [deckId]);
    await this.executeSql(SQL_QUERIES.DELETE_REVIEW_SESSIONS_FOR_DECK, [deckId]);
    await this.executeSql(SQL_QUERIES.RESET_DECK_FLASHCARDS, [now, deckId]);
    // Deck reset clears bury (daily-scoped) but preserves suspend; keep the
    // durable overlay in lockstep so a later mirror can't re-bury.
    await this.executeSql(
      `UPDATE card_state_overlays SET buried_until = NULL, modified = ?
       WHERE buried_until IS NOT NULL
         AND flashcard_id IN (SELECT id FROM flashcards WHERE deck_id = ?)`,
      [now, deckId]
    );
    const reset = await this.querySql<{ id: string }>("SELECT id FROM flashcards WHERE deck_id = ?", [deckId], {
      asObject: true,
    });
    await forgetStrandedHistory(this, reset.map((row) => row.id), now);
    this.emitSyncOp({ o: "deck_reset", p: { deckId, resetAt: now } });
  }

  /** Re-links reviews under the old id formulas only; restoring a pre-v36 backup uses it. */
  async rebuildCardStateFromReviewLogs(): Promise<number> {
    const result = await recoverReviewHistory(this, { contentMatch: false, now: this.getCurrentTimestamp() });
    return result.restored;
  }

  async recoverReviewHistory(): Promise<HistoryRecoveryResult> {
    const now = this.getCurrentTimestamp();
    const result = await recoverReviewHistory(this, { contentMatch: true, now });
    for (const op of historyRelinkOps(result.links, now)) this.emitSyncOp(op);
    return result;
  }

  // CARD STATE OVERLAYS (suspend, bury, reset)
  //
  // Durable suspend/bury state lives in card_state_overlays (preserved
  // across schema rebuilds and merged last-writer-wins on its own
  // `modified`). The flashcards columns are a query-time cache written in
  // lockstep here; sync-op replays and bulk merges re-mirror from the
  // overlay, so the cache never has to survive on its own.

  private async upsertCardStateOverlays(
    cardIds: string[],
    fields: { suspendedAt?: string | null; buriedUntil?: string | null },
    modified: string
  ): Promise<void> {
    const sets: string[] = ["modified = excluded.modified"];
    if ("suspendedAt" in fields) sets.push("suspended_at = excluded.suspended_at");
    if ("buriedUntil" in fields) sets.push("buried_until = excluded.buried_until");
    const sql = `INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(flashcard_id) DO UPDATE SET ${sets.join(", ")}`;
    for (const cardId of cardIds) {
      await this.executeSql(sql, [
        cardId,
        fields.suspendedAt ?? null,
        fields.buriedUntil ?? null,
        modified,
      ]);
    }
  }

  async setDeckArchived(deckId: string, archived: boolean): Promise<void> {
    const now = this.getCurrentTimestamp();
    this.emitSyncOp(await writeDeckArchive(this, deckId, archived ? now : null, now));
  }

  async setStudyGoal(scope: string, terms: GoalTerms | null): Promise<string> {
    const op = await writeStudyGoal(this, scope, terms, this.getCurrentTimestamp());
    this.emitSyncOp(op);
    return op.p.at;
  }

  async moveStudyGoal(from: string, to: string): Promise<void> {
    for (const op of await moveStudyGoal(this, from, to, this.getCurrentTimestamp())) this.emitSyncOp(op);
  }

  async changeCardTags(cardIds: string[], change: CardTagChange): Promise<void> {
    const op = await writeCardTags(this, cardIds, change, this.getCurrentTimestamp());
    if (op) this.emitSyncOp(op);
  }

  async suspendCard(cardId: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(
      `UPDATE flashcards SET suspended_at = ?, modified = ? WHERE id = ?`,
      [now, now, cardId]
    );
    await this.upsertCardStateOverlays([cardId], { suspendedAt: now }, now);
    this.emitSyncOp({ o: "card_suspend", p: { c: cardId, at: now } });
  }

  async unsuspendCard(cardId: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(
      `UPDATE flashcards SET suspended_at = NULL, modified = ? WHERE id = ?`,
      [now, cardId]
    );
    await this.upsertCardStateOverlays([cardId], { suspendedAt: null }, now);
    this.emitSyncOp({ o: "card_unsuspend", p: { c: cardId, at: now } });
  }

  async batchSuspendCards(cardIds: string[]): Promise<void> {
    if (cardIds.length === 0) return;
    const now = this.getCurrentTimestamp();
    const placeholders = cardIds.map(() => "?").join(",");
    await this.executeSql(
      `UPDATE flashcards SET suspended_at = ?, modified = ? WHERE id IN (${placeholders})`,
      [now, now, ...cardIds]
    );
    await this.upsertCardStateOverlays(cardIds, { suspendedAt: now }, now);
    for (const cardId of cardIds) {
      this.emitSyncOp({ o: "card_suspend", p: { c: cardId, at: now } });
    }
  }

  async batchUnsuspendCards(cardIds: string[]): Promise<void> {
    if (cardIds.length === 0) return;
    const now = this.getCurrentTimestamp();
    const placeholders = cardIds.map(() => "?").join(",");
    await this.executeSql(
      `UPDATE flashcards SET suspended_at = NULL, modified = ? WHERE id IN (${placeholders})`,
      [now, ...cardIds]
    );
    await this.upsertCardStateOverlays(cardIds, { suspendedAt: null }, now);
    for (const cardId of cardIds) {
      this.emitSyncOp({ o: "card_unsuspend", p: { c: cardId, at: now } });
    }
  }

  async buryCard(cardId: string, untilIso: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(
      `UPDATE flashcards SET buried_until = ?, modified = ? WHERE id = ?`,
      [untilIso, now, cardId]
    );
    await this.upsertCardStateOverlays([cardId], { buriedUntil: untilIso }, now);
    this.emitSyncOp({ o: "card_bury", p: { c: cardId, until: untilIso, at: now } });
  }

  async unburyCard(cardId: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(
      `UPDATE flashcards SET buried_until = NULL, modified = ? WHERE id = ?`,
      [now, cardId]
    );
    await this.upsertCardStateOverlays([cardId], { buriedUntil: null }, now);
    this.emitSyncOp({ o: "card_unbury", p: { c: cardId, at: now } });
  }

  async batchBuryCards(cardIds: string[], untilIso: string): Promise<void> {
    if (cardIds.length === 0) return;
    const now = this.getCurrentTimestamp();
    const placeholders = cardIds.map(() => "?").join(",");
    await this.executeSql(
      `UPDATE flashcards SET buried_until = ?, modified = ? WHERE id IN (${placeholders})`,
      [untilIso, now, ...cardIds]
    );
    await this.upsertCardStateOverlays(cardIds, { buriedUntil: untilIso }, now);
    for (const cardId of cardIds) {
      this.emitSyncOp({ o: "card_bury", p: { c: cardId, until: untilIso, at: now } });
    }
  }

  async batchUnburyCards(cardIds: string[]): Promise<void> {
    if (cardIds.length === 0) return;
    const now = this.getCurrentTimestamp();
    const placeholders = cardIds.map(() => "?").join(",");
    await this.executeSql(
      `UPDATE flashcards SET buried_until = NULL, modified = ? WHERE id IN (${placeholders})`,
      [now, ...cardIds]
    );
    await this.upsertCardStateOverlays(cardIds, { buriedUntil: null }, now);
    for (const cardId of cardIds) {
      this.emitSyncOp({ o: "card_unbury", p: { c: cardId, at: now } });
    }
  }

  // Reset is destructive: deletes review_logs for the card (mirrors
  // resetDeckProgress at a per-card granularity), then resets FSRS columns
  // to "new" defaults. Suspended/buried flags are intentionally CLEARED on
  // reset — a user resetting a card is starting it over from scratch, and
  // would not expect it to remain hidden from the queue.
  async resetCard(cardId: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(
      `DELETE FROM review_logs WHERE flashcard_id = ?`,
      [cardId]
    );
    await this.executeSql(
      `UPDATE flashcards SET
         state = 'new',
         due_date = ?,
         interval = 0,
         repetitions = 0,
         difficulty = 5.0,
         stability = 0,
         lapses = 0,
         last_reviewed = NULL,
         suspended_at = NULL,
         buried_until = NULL,
         modified = ?
       WHERE id = ?`,
      [now, now, cardId]
    );
    await this.upsertCardStateOverlays(
      [cardId],
      { suspendedAt: null, buriedUntil: null },
      now
    );
    await forgetStrandedHistory(this, [cardId], now);
    this.emitSyncOp({ o: "card_reset", p: { c: cardId, at: now } });
  }

  async batchResetCards(cardIds: string[]): Promise<void> {
    if (cardIds.length === 0) return;
    const now = this.getCurrentTimestamp();
    const placeholders = cardIds.map(() => "?").join(",");
    await this.executeSql(
      `DELETE FROM review_logs WHERE flashcard_id IN (${placeholders})`,
      cardIds
    );
    await this.executeSql(
      `UPDATE flashcards SET
         state = 'new',
         due_date = ?,
         interval = 0,
         repetitions = 0,
         difficulty = 5.0,
         stability = 0,
         lapses = 0,
         last_reviewed = NULL,
         suspended_at = NULL,
         buried_until = NULL,
         modified = ?
       WHERE id IN (${placeholders})`,
      [now, now, ...cardIds]
    );
    await this.upsertCardStateOverlays(
      cardIds,
      { suspendedAt: null, buriedUntil: null },
      now
    );
    await forgetStrandedHistory(this, cardIds, now);
    for (const cardId of cardIds) {
      this.emitSyncOp({ o: "card_reset", p: { c: cardId, at: now } });
    }
  }

  async resetCustomDeckProgress(customDeckId: string): Promise<void> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return;
    const now = new Date().toISOString();

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const cardIds = await this.getFlashcardIdsForCustomDeck(customDeckId);
      if (cardIds.length === 0) return;
      const placeholders = cardIds.map(() => "?").join(", ");
      await this.executeSql(
        `DELETE FROM review_logs WHERE flashcard_id IN (${placeholders})`,
        cardIds
      );
      await this.executeSql(
        `UPDATE flashcards SET state = 'new', due_date = ?, interval = 0, repetitions = 0, difficulty = 5.0, stability = 0, lapses = 0, last_reviewed = NULL, modified = ? WHERE id IN (${placeholders})`,
        [now, now, ...cardIds]
      );
      await forgetStrandedHistory(this, cardIds, now);
      this.emitSyncOp({ o: "custom_deck_reset", p: { customDeckId, resetAt: now } });
      return;
    }

    await this.executeSql(SQL_QUERIES.DELETE_REVIEW_LOGS_FOR_CUSTOM_DECK, [customDeckId]);
    await this.executeSql(SQL_QUERIES.RESET_CUSTOM_DECK_FLASHCARDS, [now, customDeckId]);
    await this.executeSql(
      `UPDATE card_state_overlays SET buried_until = NULL, modified = ?
       WHERE buried_until IS NOT NULL
         AND flashcard_id IN (SELECT flashcard_id FROM custom_deck_cards WHERE custom_deck_id = ?)`,
      [now, customDeckId]
    );
    const members = await this.querySql<{ flashcard_id: string }>(
      "SELECT flashcard_id FROM custom_deck_cards WHERE custom_deck_id = ?",
      [customDeckId],
      { asObject: true }
    );
    await forgetStrandedHistory(this, members.map((row) => row.flashcard_id), now);
    this.emitSyncOp({ o: "custom_deck_reset", p: { customDeckId, resetAt: now } });
  }

  // CUSTOM DECK OPERATIONS

  async createCustomDeck(
    name: string,
    deckType: CustomDeckType = 'manual',
    filterDefinition: string | null = null,
    customDeckId?: string
  ): Promise<string> {
    const id = customDeckId ?? generateCustomDeckId(name);
    const now = new Date().toISOString();
    await this.executeSql(SQL_QUERIES.INSERT_CUSTOM_DECK, [
      id, name, deckType, filterDefinition, null, now, now,
    ]);
    this.emitSyncOp({
      o: "custom_deck_upsert",
      p: {
        id,
        name,
        deckType,
        filterDefinition,
        lastReviewed: null,
        created: now,
        modified: now,
      },
    });
    return id;
  }

  async getCustomDeckById(id: string): Promise<CustomDeck | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_CUSTOM_DECK_BY_ID, [id])) as (
      | string | number | null
    )[][];
    return results.length > 0 ? this.parseCustomDeckRow(results[0]) : null;
  }

  async getCustomDeckByName(name: string): Promise<CustomDeck | null> {
    const results = (await this.querySql(SQL_QUERIES.GET_CUSTOM_DECK_BY_NAME, [name])) as (
      | string | number | null
    )[][];
    return results.length > 0 ? this.parseCustomDeckRow(results[0]) : null;
  }

  async getAllCustomDecks(): Promise<CustomDeck[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_ALL_CUSTOM_DECKS)) as (
      | string | number | null
    )[][];
    return results.map((row) => this.parseCustomDeckRow(row));
  }

  async updateCustomDeck(id: string, updates: { name?: string; filterDefinition?: string | null }): Promise<void> {
    const existing = await this.getCustomDeckById(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const newName = updates.name ?? existing.name;
    const newFilter = updates.filterDefinition !== undefined ? updates.filterDefinition : existing.filterDefinition;
    await this.executeSql(SQL_QUERIES.UPDATE_CUSTOM_DECK, [
      newName,
      newFilter,
      now,
      id,
    ]);
    this.emitSyncOp({
      o: "custom_deck_upsert",
      p: {
        id,
        name: newName,
        deckType: existing.deckType,
        filterDefinition: newFilter,
        lastReviewed: existing.lastReviewed,
        created: existing.created,
        modified: now,
      },
    });
  }

  async updateCustomDeckLastReviewed(id: string, timestamp: string): Promise<void> {
    const now = new Date().toISOString();
    await this.executeSql(SQL_QUERIES.UPDATE_CUSTOM_DECK_LAST_REVIEWED, [
      timestamp, now, id,
    ]);
    // last_reviewed updates are user-local and high-churn; intentionally not
    // emitted on the sync log to keep log size bounded. Other devices will
    // converge on their own last_reviewed values via their own usage.
  }

  async deleteCustomDeck(id: string): Promise<void> {
    const now = this.getCurrentTimestamp();
    await this.executeSql(SQL_QUERIES.DELETE_CUSTOM_DECK, [now, now, id]);
    this.emitSyncOp({ o: "custom_deck_delete", p: { id, deletedAt: now } });
  }

  async addCardsToCustomDeck(customDeckId: string, flashcardIds: string[]): Promise<void> {
    const now = new Date().toISOString();
    for (const flashcardId of flashcardIds) {
      const id = generateCustomDeckCardId(customDeckId, flashcardId);
      await this.executeSql(SQL_QUERIES.INSERT_CUSTOM_DECK_CARD, [
        id, customDeckId, flashcardId, now,
      ]);
      // Clear any local tombstone for this pair — the user just re-added it.
      await this.executeSql(
        "DELETE FROM custom_deck_card_tombstones WHERE custom_deck_id = ? AND flashcard_id = ?",
        [customDeckId, flashcardId]
      );
      this.emitSyncOp({
        o: "custom_deck_card_add",
        p: { customDeckId, flashcardId, created: now },
      });
    }
  }

  async removeCardsFromCustomDeck(customDeckId: string, flashcardIds: string[]): Promise<void> {
    const now = new Date().toISOString();
    for (const flashcardId of flashcardIds) {
      await this.executeSql(SQL_QUERIES.DELETE_CUSTOM_DECK_CARD, [
        customDeckId, flashcardId,
      ]);
      // Local tombstone so a stale remote `_add` op can't resurrect this row.
      await this.executeSql(
        `INSERT INTO custom_deck_card_tombstones (custom_deck_id, flashcard_id, removed_at_hlc)
         VALUES (?, ?, ?)
         ON CONFLICT(custom_deck_id, flashcard_id) DO UPDATE SET
           removed_at_hlc = excluded.removed_at_hlc`,
        [customDeckId, flashcardId, now]
      );
      this.emitSyncOp({
        o: "custom_deck_card_remove",
        p: { customDeckId, flashcardId, removedAt: now },
      });
    }
  }

  async removeAllCardsFromCustomDeck(customDeckId: string): Promise<void> {
    // Read membership first so each removed pair gets a tombstone +
    // sync op, matching the per-card removeCardsFromCustomDeck pattern.
    const cardIds = await this.getFlashcardIdsForCustomDeck(customDeckId);
    await this.executeSql(SQL_QUERIES.DELETE_ALL_CUSTOM_DECK_CARDS, [customDeckId]);
    if (cardIds.length === 0) return;
    const now = new Date().toISOString();
    for (const flashcardId of cardIds) {
      await this.executeSql(
        `INSERT INTO custom_deck_card_tombstones (custom_deck_id, flashcard_id, removed_at_hlc)
         VALUES (?, ?, ?)
         ON CONFLICT(custom_deck_id, flashcard_id) DO UPDATE SET
           removed_at_hlc = excluded.removed_at_hlc`,
        [customDeckId, flashcardId, now]
      );
      this.emitSyncOp({
        o: "custom_deck_card_remove",
        p: { customDeckId, flashcardId, removedAt: now },
      });
    }
  }

  private buildFilterQuery(filterDef: string, selectClause: string, extraWhere?: string, extraParams?: SqlJsValue[]): { sql: string; params: SqlJsValue[] } {
    const definition: FilterDefinition = JSON.parse(filterDef);
    const compiled = compileFilter(definition, this.filterCompileOptions);
    const from = compiled.requiresDeckJoin
      ? "flashcards f JOIN decks d ON f.deck_id = d.id"
      : "flashcards f";
    const listed = `f.deck_id NOT IN (${UNTAGGED_DECK_IDS})`;
    const where = extraWhere
      ? `(${compiled.whereClause}) AND (${extraWhere}) AND ${listed}`
      : `(${compiled.whereClause}) AND ${listed}`;
    const params = [...compiled.params, ...(extraParams ?? [])];
    return { sql: `SELECT ${selectClause} FROM ${from} WHERE ${where}`, params };
  }

  async getFlashcardsForCustomDeck(customDeckId: string): Promise<Flashcard[]> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return [];

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(deck.filterDefinition, "f.*", undefined, undefined);
      const results = (await this.querySql(`${sql} ORDER BY f.created`, params)) as (string | number | null)[][];
      return results.map((row) => this.rowToFlashcard(row));
    }

    const results = (await this.querySql(SQL_QUERIES.GET_FLASHCARDS_FOR_CUSTOM_DECK, [customDeckId])) as (
      | string | number | null
    )[][];
    return results.map((row) => this.rowToFlashcard(row));
  }

  async getCustomDecksForFlashcard(flashcardId: string): Promise<CustomDeck[]> {
    const results = (await this.querySql(SQL_QUERIES.GET_CUSTOM_DECKS_FOR_FLASHCARD, [flashcardId])) as (
      | string | number | null
    )[][];
    return results.map((row) => this.parseCustomDeckRow(row));
  }

  async getFlashcardIdsForCustomDeck(customDeckId: string): Promise<string[]> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return [];

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(deck.filterDefinition, "f.id");
      const results = (await this.querySql(sql, params)) as (string | number | null)[][];
      return results.map((row) => row[0] as string);
    }

    const results = (await this.querySql(SQL_QUERIES.GET_FLASHCARD_IDS_FOR_CUSTOM_DECK, [customDeckId])) as (
      | string | number | null
    )[][];
    return results.map((row) => row[0] as string);
  }

  async countNewCardsCustomDeck(customDeckId: string): Promise<number> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return 0;
    const now = new Date().toISOString();

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(
        deck.filterDefinition,
        "COUNT(*)",
        `f.state = ? AND f.due_date <= ? AND f.suspended_at IS NULL AND (f.buried_until IS NULL OR f.buried_until <= ?) AND ${CUSTOM_DECK_SERVES}`,
        ["new", now, now]
      );
      const results = (await this.querySql(sql, params)) as (string | number | null)[][];
      return (results[0]?.[0] as number) ?? 0;
    }

    const results = (await this.querySql(SQL_QUERIES.COUNT_NEW_CARDS_CUSTOM_DECK, [customDeckId, now, now])) as (
      | string | number | null
    )[][];
    return (results[0]?.[0] as number) ?? 0;
  }

  async countDueCardsCustomDeck(customDeckId: string): Promise<number> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return 0;
    const now = new Date().toISOString();

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(
        deck.filterDefinition,
        "COUNT(*)",
        `f.state = ? AND f.due_date <= ? AND f.suspended_at IS NULL AND (f.buried_until IS NULL OR f.buried_until <= ?) AND ${CUSTOM_DECK_SERVES}`,
        ["review", now, now]
      );
      const results = (await this.querySql(sql, params)) as (string | number | null)[][];
      return (results[0]?.[0] as number) ?? 0;
    }

    const results = (await this.querySql(SQL_QUERIES.COUNT_DUE_CARDS_CUSTOM_DECK, [customDeckId, now, now])) as (
      | string | number | null
    )[][];
    return (results[0]?.[0] as number) ?? 0;
  }

  async countTotalCardsCustomDeck(customDeckId: string): Promise<number> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return 0;

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(deck.filterDefinition, "COUNT(*)");
      const results = (await this.querySql(sql, params)) as (string | number | null)[][];
      return (results[0]?.[0] as number) ?? 0;
    }

    const results = (await this.querySql(SQL_QUERIES.COUNT_TOTAL_CARDS_CUSTOM_DECK, [customDeckId])) as (
      | string | number | null
    )[][];
    return (results[0]?.[0] as number) ?? 0;
  }

  async getDueCardsForCustomDeck(customDeckId: string): Promise<Flashcard[]> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return [];
    const now = new Date().toISOString();

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(
        deck.filterDefinition,
        "f.*",
        `f.state = ? AND f.due_date <= ? AND f.suspended_at IS NULL AND (f.buried_until IS NULL OR f.buried_until <= ?) AND ${CUSTOM_DECK_SERVES}`,
        ["review", now, now]
      );
      const results = (await this.querySql(`${sql} ORDER BY f.due_date ASC`, params)) as (string | number | null)[][];
      return results.map((row) => this.rowToFlashcard(row));
    }

    const results = (await this.querySql(SQL_QUERIES.GET_DUE_CARDS_FOR_CUSTOM_DECK, [customDeckId, now, now])) as (
      | string | number | null
    )[][];
    return results.map((row) => this.rowToFlashcard(row));
  }

  async getNewCardsForCustomDeck(customDeckId: string): Promise<Flashcard[]> {
    const deck = await this.getCustomDeckById(customDeckId);
    if (!deck) return [];
    const now = new Date().toISOString();

    if (deck.deckType === 'filter' && deck.filterDefinition) {
      const { sql, params } = this.buildFilterQuery(
        deck.filterDefinition,
        "f.*",
        `f.state = ? AND f.due_date <= ? AND f.suspended_at IS NULL AND (f.buried_until IS NULL OR f.buried_until <= ?) AND ${CUSTOM_DECK_SERVES}`,
        ["new", now, now]
      );
      const results = (await this.querySql(`${sql} ORDER BY f.due_date ASC`, params)) as (string | number | null)[][];
      return results.map((row) => this.rowToFlashcard(row));
    }

    const results = (await this.querySql(SQL_QUERIES.GET_NEW_CARDS_FOR_CUSTOM_DECK, [customDeckId, now, now])) as (
      | string | number | null
    )[][];
    return results.map((row) => this.rowToFlashcard(row));
  }

  async query(
    sql: string,
    params: SqlJsValue[] = [],
    config?: QueryConfig
  ): Promise<Record<string, SqlJsValue>[] | SqlJsValue[][]> {
    return (await this.querySql(
      sql,
      params,
      config
    ));
  }

  // BACKUP OPERATIONS - Concrete implementations using abstract db methods
  async createBackupDatabase(backupPath: string): Promise<void> {
    try {
      // Export current database to buffer
      const data = await this.exportDatabaseToBuffer();

      // Write the SQLite database file (convert Uint8Array to ArrayBuffer).
      // Atomic like the live save: a half-written backup is worse than none,
      // because it looks like a restore point until the day it is needed.
      await writeBinaryAtomic(
        this.adapter,
        backupPath,
        data.buffer.slice(0) as ArrayBuffer
      );

      this.debugLog(`SQLite backup created at: ${backupPath}`);
    } catch (error) {
      console.error("Failed to create backup database:", error);
      throw error;
    }
  }

  async restoreFromBackupDatabase(backupPath: string): Promise<void> {
    try {
      // Check if backup file exists
      if (!(await this.adapter.exists(backupPath))) {
        throw new Error(`Backup file not found: ${backupPath}`);
      }

      // Read the backup SQLite file
      const backupData = await this.adapter.readBinary(backupPath);

      // Restore from backup using concrete implementation
      await this.restoreFromBackupData(new Uint8Array(backupData));

      // Save the updated database
      await this.save();

      this.debugLog(`Database restored from backup: ${backupPath}`);
    } catch (error) {
      console.error("Failed to restore from backup database:", error);
      throw error;
    }
  }

  async restoreFromBackupData(backupData: Uint8Array): Promise<void> {
    // Old column names that were renamed in later schema versions
    const COLUMN_RENAMES: Record<string, string> = {
      new_due_date: "new_due_at",
      old_due_date: "old_due_at",
      new_interval: "new_interval_minutes",
      old_interval: "old_interval_minutes",
      weights_version: "fsrs_weights_version",
      time_elapsed: "time_elapsed_ms",
    };

    try {
      const backupDb = await this.createBackupDatabaseInstance(backupData);

      const backupVersionRows = await this.queryBackupDatabase(
        backupDb,
        "PRAGMA user_version"
      );
      const backupVersion = Number(backupVersionRows?.[0]?.[0] ?? 0);

      // Get current schema column names
      const currentLogColumns = new Set(
        (await this.querySql("PRAGMA table_info(review_logs)") as SqlJsValue[][])
          .map(row => row[1] as string)
      );
      const currentSessionColumns = new Set(
        (await this.querySql("PRAGMA table_info(review_sessions)") as SqlJsValue[][])
          .map(row => row[1] as string)
      );

      // Restore deckprofiles
      try {
        const currentProfileColumns = new Set(
          (await this.querySql("PRAGMA table_info(deckprofiles)") as SqlJsValue[][])
            .map(row => row[1] as string)
        );

        const backupProfileCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(deckprofiles)"
        )).map(row => row[1] as string);

        const profileMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupProfileCols.length; i++) {
          const col = backupProfileCols[i];
          if (currentProfileColumns.has(col)) {
            profileMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (profileMapping.length > 0) {
          const profiles = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM deckprofiles"
          );
          const columns = profileMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertIgnoreSql = `INSERT OR IGNORE INTO deckprofiles (${columns.join(", ")}) VALUES (${placeholders})`;
          const insertReplaceSql = `INSERT OR REPLACE INTO deckprofiles (${columns.join(", ")}) VALUES (${placeholders})`;

          const isDefaultIndex = backupProfileCols.indexOf("is_default");

          for (const profile of profiles) {
            const values = profileMapping.map(m => profile[m.backupIndex]);
            const isDefault = isDefaultIndex >= 0 && Boolean(profile[isDefaultIndex]);
            await this.executeSql(isDefault ? insertIgnoreSql : insertReplaceSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain deckprofiles table, skipping");
      }

      // Restore profile_tag_mappings
      try {
        const currentTagMappingColumns = new Set(
          (await this.querySql("PRAGMA table_info(profile_tag_mappings)") as SqlJsValue[][])
            .map(row => row[1] as string)
        );

        const backupTagMappingCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(profile_tag_mappings)"
        )).map(row => row[1] as string);

        const tagMappingMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupTagMappingCols.length; i++) {
          const col = backupTagMappingCols[i];
          if (currentTagMappingColumns.has(col)) {
            tagMappingMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (tagMappingMapping.length > 0) {
          const mappings = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM profile_tag_mappings"
          );
          const columns = tagMappingMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR REPLACE INTO profile_tag_mappings (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const mapping of mappings) {
            const values = tagMappingMapping.map(m => mapping[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain profile_tag_mappings table, skipping");
      }

      // Restore review_sessions (schema is stable across versions)
      try {
        const backupSessionCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(review_sessions)"
        )).map(row => row[1] as string);

        const sessionMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupSessionCols.length; i++) {
          const col = backupSessionCols[i];
          if (currentSessionColumns.has(col)) {
            sessionMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (sessionMapping.length > 0) {
          const sessions = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM review_sessions"
          );
          const columns = sessionMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR IGNORE INTO review_sessions (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const session of sessions) {
            const values = sessionMapping.map(m => session[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain review_sessions table, skipping");
      }

      // Restore review_logs (handles column renames across schema versions)
      try {
        const backupLogCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(review_logs)"
        )).map(row => row[1] as string);

        const logMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupLogCols.length; i++) {
          const backupCol = backupLogCols[i];
          const currentName = COLUMN_RENAMES[backupCol] ?? backupCol;
          if (currentLogColumns.has(currentName)) {
            logMapping.push({ backupIndex: i, currentName });
          }
        }

        if (logMapping.length > 0) {
          const logs = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM review_logs"
          );
          const columns = logMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR IGNORE INTO review_logs (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const log of logs) {
            const values = logMapping.map(m => log[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain review_logs table, skipping");
      }

      // Restore custom_decks
      try {
        const currentCustomDeckColumns = new Set(
          (await this.querySql("PRAGMA table_info(custom_decks)") as SqlJsValue[][])
            .map(row => row[1] as string)
        );

        const backupCustomDeckCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(custom_decks)"
        )).map(row => row[1] as string);

        const customDeckMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupCustomDeckCols.length; i++) {
          const col = backupCustomDeckCols[i];
          if (currentCustomDeckColumns.has(col)) {
            customDeckMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (customDeckMapping.length > 0) {
          const customDecks = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM custom_decks"
          );
          const columns = customDeckMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR REPLACE INTO custom_decks (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const deck of customDecks) {
            const values = customDeckMapping.map(m => deck[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain custom_decks table, skipping");
      }

      // Restore custom_deck_cards
      try {
        const currentCardColumns = new Set(
          (await this.querySql("PRAGMA table_info(custom_deck_cards)") as SqlJsValue[][])
            .map(row => row[1] as string)
        );

        const backupCardCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(custom_deck_cards)"
        )).map(row => row[1] as string);

        const cardMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupCardCols.length; i++) {
          const col = backupCardCols[i];
          if (currentCardColumns.has(col)) {
            cardMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (cardMapping.length > 0) {
          const cards = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM custom_deck_cards"
          );
          const columns = cardMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR IGNORE INTO custom_deck_cards (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const card of cards) {
            const values = cardMapping.map(m => card[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain custom_deck_cards table, skipping");
      }

      // Restore trained weight sets (column-intersection; backups predating the table are skipped)
      try {
        const currentWeightSetColumns = new Set(
          (await this.querySql("PRAGMA table_info(fsrs_weight_sets)") as SqlJsValue[][])
            .map(row => row[1] as string)
        );

        const backupWeightSetCols = (await this.queryBackupDatabase(
          backupDb, "PRAGMA table_info(fsrs_weight_sets)"
        )).map(row => row[1] as string);

        const wsMapping: { backupIndex: number; currentName: string }[] = [];
        for (let i = 0; i < backupWeightSetCols.length; i++) {
          const col = backupWeightSetCols[i];
          if (currentWeightSetColumns.has(col)) {
            wsMapping.push({ backupIndex: i, currentName: col });
          }
        }

        if (wsMapping.length > 0) {
          const sets = await this.queryBackupDatabase(
            backupDb, "SELECT * FROM fsrs_weight_sets"
          );
          const columns = wsMapping.map(m => m.currentName);
          const placeholders = columns.map(() => "?").join(", ");
          const insertSql = `INSERT OR IGNORE INTO fsrs_weight_sets (${columns.join(", ")}) VALUES (${placeholders})`;

          for (const set of sets) {
            const values = wsMapping.map(m => set[m.backupIndex]);
            await this.executeSql(insertSql, values);
          }
        }
      } catch {
        this.debugLog("Backup does not contain fsrs_weight_sets table, skipping");
      }

      // Restore durable suspend/bury state (newer wins), then mirror onto any
      // cards already present; cards restored later by vault sync pick the
      // overlay up through the synchronizer.
      try {
        const overlays = await this.queryBackupDatabase(
          backupDb,
          "SELECT flashcard_id, suspended_at, buried_until, modified FROM card_state_overlays"
        );
        for (const row of overlays) {
          await this.executeSql(
            `INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(flashcard_id) DO UPDATE SET
               suspended_at = excluded.suspended_at,
               buried_until = excluded.buried_until,
               modified = excluded.modified
             WHERE excluded.modified > card_state_overlays.modified`,
            row
          );
        }
        if (overlays.length > 0) {
          await this.executeSql(
            `UPDATE flashcards SET
               suspended_at = (SELECT o.suspended_at FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id),
               buried_until = (SELECT o.buried_until FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id)
             WHERE id IN (SELECT flashcard_id FROM card_state_overlays)`,
            []
          );
        }
      } catch {
        this.debugLog("Backup does not contain card_state_overlays table, skipping");
      }

      try {
        const archives = await this.queryBackupDatabase(backupDb, "SELECT deck_id, archived_at, modified FROM deck_archives");
        for (const row of archives) await this.executeSql(UPSERT_DECK_ARCHIVE_SQL, row);
      } catch {
        this.debugLog("Backup does not contain deck_archives table, skipping");
      }

      try {
        const tags = await this.queryBackupDatabase(backupDb, "SELECT flashcard_id, tag, present, modified FROM card_tags");
        for (const row of tags) await this.executeSql(UPSERT_CARD_TAG_SQL, row);
      } catch {
        this.debugLog("Backup does not contain card_tags table, skipping");
      }

      for (const columns of [STUDY_GOAL_COLUMNS, STUDY_GOAL_OLD_COLUMNS]) {
        try {
          const goals = await this.queryBackupDatabase(backupDb, `SELECT ${columns} FROM study_goals`);
          for (const row of goals) await this.executeSql(UPSERT_STUDY_GOAL_SQL, row);
          break;
        } catch {
          this.debugLog("Backup does not contain such a study_goals table, skipping");
        }
      }

      // Restore anchor bindings (append-only, first writer wins) so anchored
      // cards re-attach to their original ids and restored review history.
      try {
        const bindings = await this.queryBackupDatabase(
          backupDb,
          "SELECT anchor, flashcard_id, created FROM anchor_bindings"
        );
        for (const row of bindings) {
          await this.executeSql(
            "INSERT OR IGNORE INTO anchor_bindings (anchor, flashcard_id, created) VALUES (?, ?, ?)",
            row
          );
        }
      } catch {
        this.debugLog("Backup does not contain anchor_bindings table, skipping");
      }

      // Restore exam attempts (append-only, immutable — union by id).
      try {
        const examSessions = await this.queryBackupDatabase(
          backupDb,
          `SELECT id, deck_key, deck_kind, started_at, ended_at, config_json,
                  question_count, correct_count, score_pct, passed, duration_ms, created
           FROM exam_sessions`
        );
        for (const row of examSessions) {
          await this.executeSql(SQL_QUERIES.INSERT_EXAM_SESSION, row);
        }
        const examAnswers = await this.queryBackupDatabase(
          backupDb,
          `SELECT id, session_id, flashcard_id, ordinal, question_type, grading_method,
                  prompt, correct_answer, given_answer, is_correct, time_ms, created
           FROM exam_answers`
        );
        for (const row of examAnswers) {
          await this.executeSql(SQL_QUERIES.INSERT_EXAM_ANSWER, row);
        }
      } catch {
        this.debugLog("Backup does not contain exam tables, skipping");
      }

      await this.closeBackupDatabaseInstance(backupDb);
      this.debugLog("Database restored from backup data");

      // A pre-v36 backup's review_logs are keyed to deck-scoped card IDs
      // (hash(deckId + front)); re-link them to the vault's current deck-
      // independent cards so restored history isn't orphaned. (Restore skips the
      // flashcards table, so only the logs need re-pointing.)
      if (backupVersion > 0 && backupVersion < DECK_INDEPENDENT_ID_VERSION) {
        this.debugLog(
          `Restored a pre-v${DECK_INDEPENDENT_ID_VERSION} backup — re-linking review history to deck-independent IDs`
        );
        await this.rebuildCardStateFromReviewLogs();
      }
    } catch (error) {
      console.error("Failed to restore from backup data:", error);
      throw error;
    }
  }

  // Abstract methods for database-specific operations
  abstract exportDatabaseToBuffer(): Promise<Uint8Array>;
  abstract createBackupDatabaseInstance(
    backupData: Uint8Array
  ): Promise<string | object>;
  abstract queryBackupDatabase(
    backupDb: string | object,
    sql: string
  ): Promise<SqlJsValue[][]>;
  abstract closeBackupDatabaseInstance(
    backupDb: string | object
  ): Promise<void>;

  // Abstract querySql methods - implemented by concrete classes
  abstract querySql<T>(
    sql: string,
    params: SqlJsValue[],
    config: { asObject: true }
  ): Promise<T[]>;
  abstract querySql(
    sql: string,
    params?: SqlJsValue[],
    config?: { asObject?: false }
  ): Promise<SqlRow[]>;
  abstract querySql<T = SqlRecord>(
    sql: string,
    params?: SqlJsValue[],
    config?: QueryConfig
  ): Promise<T[] | SqlJsValue[][]>;

  abstract syncWithDisk(): Promise<void>;

  // Sync log idempotency state. Local-only (never propagated cross-device).
  async getJournalState(): Promise<JournalStateRow[]> {
    const rows = (await this.querySql(
      "SELECT source_device_id, last_applied_seq, last_applied_hlc, last_applied_at FROM journal_state"
    )) as Array<[string, number, string, string]>;
    return rows.map((r) => ({
      sourceDeviceId: r[0],
      lastAppliedSeq: r[1],
      lastAppliedHlc: r[2],
      lastAppliedAt: r[3],
    }));
  }

  async upsertJournalState(row: JournalStateRow): Promise<void> {
    await this.executeSql(
      `INSERT INTO journal_state
         (source_device_id, last_applied_seq, last_applied_hlc, last_applied_at, byte_offset)
       VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(source_device_id) DO UPDATE SET
         last_applied_seq = excluded.last_applied_seq,
         last_applied_hlc = excluded.last_applied_hlc,
         last_applied_at = excluded.last_applied_at`,
      [row.sourceDeviceId, row.lastAppliedSeq, row.lastAppliedHlc, row.lastAppliedAt]
    );
  }

  // mtime gate accessors. Local-per-device (excluded from cross-device merge).
  async getDeckLastSyncedMtime(deckId: string): Promise<number> {
    const rows = (await this.querySql(
      SQL_QUERIES.GET_DECK_LAST_SYNCED_MTIME,
      [deckId]
    )) as Array<[number]>;
    if (rows.length === 0) return 0;
    const value = rows[0][0];
    return typeof value === "number" ? value : 0;
  }

  // Every deck's id, filepath and last-synced mtime in one query (for the stale gate).
  async getAllDeckSyncMeta(): Promise<
    { id: string; filepath: string; lastSyncedMtime: number }[]
  > {
    const rows = (await this.querySql(
      "SELECT id, filepath, COALESCE(last_synced_mtime, 0) FROM decks",
      []
    )) as Array<[string, string, number]>;
    return rows.map((row) => ({
      id: String(row[0]),
      filepath: String(row[1]),
      lastSyncedMtime: typeof row[2] === "number" ? row[2] : 0,
    }));
  }

  async setDeckLastSyncedMtime(deckId: string, mtime: number): Promise<void> {
    await this.executeSql(SQL_QUERIES.UPDATE_DECK_LAST_SYNCED_MTIME, [mtime, deckId]);
  }

  async clearLastSyncedMtimeForProfile(profileId: string): Promise<void> {
    await this.executeSql(SQL_QUERIES.CLEAR_LAST_SYNCED_MTIME_BY_PROFILE, [profileId]);
  }

  // Anchor bindings: durable anchor-key -> card-id records (append-only).
  async getAnchorBinding(anchor: string): Promise<string | null> {
    const rows = (await this.querySql(
      "SELECT flashcard_id FROM anchor_bindings WHERE anchor = ?",
      [anchor]
    )) as Array<[string]>;
    return rows.length > 0 ? String(rows[0][0]) : null;
  }

  async insertAnchorBindings(
    rows: { anchor: string; flashcardId: string }[]
  ): Promise<void> {
    for (const row of rows) {
      await this.executeSql(
        "INSERT OR IGNORE INTO anchor_bindings (anchor, flashcard_id, created) VALUES (?, ?, datetime('now'))",
        [row.anchor, row.flashcardId]
      );
    }
  }

  async setFlashcardAnchor(flashcardId: string, anchor: string): Promise<void> {
    await this.executeSql(
      "UPDATE flashcards SET anchor = ? WHERE id = ?",
      [anchor, flashcardId]
    );
  }

  async countNodeCards(deckId: string, sourceNodeId: string): Promise<number> {
    const rows = (await this.querySql(
      "SELECT COUNT(*) FROM flashcards WHERE deck_id = ? AND source_node_id = ? AND edge_id IS NULL",
      [deckId, sourceNodeId]
    )) as Array<[number]>;
    return rows.length > 0 ? Number(rows[0][0]) : 0;
  }

  // Reviewed cards without an anchor (migration + lazy stamping candidates).
  async getReviewedUnanchoredCards(): Promise<Flashcard[]> {
    const results = (await this.querySql(
      "SELECT * FROM flashcards WHERE anchor IS NULL AND (last_reviewed IS NOT NULL OR repetitions > 0)",
      []
    )) as Array<(string | number | null)[]>;
    return results.map((row) => this.rowToFlashcard(row));
  }

  /** Read a JSON array column. Anything that does not parse as an array reads
   *  as empty — a merge from another build must not take the workbench down. */
  private parseJsonArray<T>(value: string | number | null): T[] {
    if (typeof value !== "string" || value.trim() === "") return [];
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  /* --- AI workbench ------------------------------------------------------ */

  protected rowToAiSession(row: (string | number | null)[]): AiSession {
    return {
      id: row[0] as string,
      sourceKind: row[1] as AiSession["sourceKind"],
      sourceRef: row[2] as string,
      sourceHash: row[3] as string | null,
      selectedIds: this.parseJsonArray<string>(row[4]),
      deckId: row[5] as string | null,
      profileId: row[6] as string | null,
      model: row[7] as string | null,
      spendCents: Number(row[8] ?? 0),
      turns: this.parseJsonArray<AiSessionTurn>(row[9]),
      archived: Boolean(row[10]),
      touchedAt: row[11] as string,
      created: row[12] as string,
      modified: row[13] as string,
      notebook: parseNotebook(row[14]),
    };
  }

  protected rowToAiStagedCard(row: (string | number | null)[]): AiStagedCard {
    return {
      id: row[0] as string,
      sessionId: row[1] as string,
      front: row[2] as string,
      back: (row[3] as string | null) ?? "",
      notes: (row[4] as string | null) ?? "",
      cardType: row[5] as AiStagedCard["cardType"],
      options: row[6] === null ? null : this.parseJsonArray<string>(row[6]),
      correct: row[7] === null ? null : this.parseJsonArray<number>(row[7]),
      explanation: row[8] as string | null,
      // Tri-state on purpose: null means the check has not run, which is not
      // the same as having run and failed.
      valid: row[9] === null ? null : Boolean(row[9]),
      sourcePage: row[10] === null ? null : Number(row[10]),
      sectionIdx: row[11] === null ? null : Number(row[11]),
      conceptId: row[12] as string | null,
      status: row[13] as AiStagedCard["status"],
      rubricVerdict: row[14] as AiStagedCard["rubricVerdict"],
      rubricCodes: this.parseJsonArray<RubricCode>(row[15]),
      fixProposal: row[16] as string | null,
      parentId: row[17] as string | null,
      origin: row[18] as AiStagedCard["origin"],
      dedupHash: row[19] as string | null,
      created: row[20] as string,
      modified: row[21] as string,
      sourceKey: (row[22] as string | null | undefined) ?? null,
    };
  }

  async createAiSession(
    session: Omit<AiSession, "id" | "created" | "modified" | "touchedAt">
  ): Promise<string> {
    const id = `ais_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    const now = this.getCurrentTimestamp();
    const row: AiSession = {
      ...session,
      id,
      selectedIds: session.selectedIds ?? [],
      spendCents: session.spendCents ?? 0,
      turns: session.turns ?? [],
      touchedAt: now,
      created: now,
      modified: now,
    };
    await this.executeSql(SQL_QUERIES.INSERT_AI_SESSION, aiSessionValues(row));
    this.emitSyncOp({ o: "ai_session_upsert", p: row });
    return id;
  }

  async getAiSession(id: string): Promise<AiSession | null> {
    const rows = (await this.querySql(
      "SELECT * FROM ai_sessions WHERE id = ?",
      [id]
    )) as (string | number | null)[][];
    return rows.length > 0 ? this.rowToAiSession(rows[0]) : null;
  }

  /** Hub ordering: live sessions first, most recently touched at the top. */
  async getAiSessions(includeArchived = false): Promise<AiSession[]> {
    const rows = (await this.querySql(
      includeArchived
        ? "SELECT * FROM ai_sessions ORDER BY archived ASC, touched_at DESC"
        : "SELECT * FROM ai_sessions WHERE archived = 0 ORDER BY touched_at DESC",
      []
    )) as (string | number | null)[][];
    return rows.map((row) => this.rowToAiSession(row));
  }

  /** Patch a session. `touched_at` moves unless the caller opts out, so
   *  archiving does not promote a session up the hub. */
  async updateAiSession(
    id: string,
    patch: Partial<
      Pick<
        AiSession,
        | "sourceKind"
        | "sourceRef"
        | "sourceHash"
        | "selectedIds"
        | "deckId"
        | "profileId"
        | "model"
        | "spendCents"
        | "turns"
        | "archived"
        | "notebook"
      >
    >,
    options: { touch?: boolean } = {}
  ): Promise<void> {
    // A write that changes nothing is skipped, so it neither re-sorts the hub nor syncs.
    const current = await this.getAiSession(id);
    if (!current) return;
    const { next, changed } = applyRowPatch(current, patch);
    if (!changed) return;

    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    const put = (column: string, value: string | number | null): void => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (patch.sourceKind !== undefined) put("source_kind", patch.sourceKind);
    if (patch.sourceRef !== undefined) put("source_ref", patch.sourceRef);
    if (patch.sourceHash !== undefined) put("source_hash", patch.sourceHash);
    if (patch.selectedIds !== undefined)
      put("selected_ids", JSON.stringify(patch.selectedIds));
    if (patch.deckId !== undefined) put("deck_id", patch.deckId);
    if (patch.profileId !== undefined) put("profile_id", patch.profileId);
    if (patch.model !== undefined) put("model", patch.model);
    if (patch.spendCents !== undefined) put("spend_cents", patch.spendCents);
    if (patch.turns !== undefined) put("turns", JSON.stringify(patch.turns));
    if (patch.archived !== undefined) put("archived", patch.archived ? 1 : 0);
    if (patch.notebook !== undefined) put("notebook", patch.notebook ? JSON.stringify(patch.notebook) : null);
    if (sets.length === 0) return;

    const now = this.getCurrentTimestamp();
    put("modified", now);
    if (options.touch !== false) put("touched_at", now);
    params.push(id);
    await this.executeSql(
      `UPDATE ai_sessions SET ${sets.join(", ")} WHERE id = ?`,
      params
    );
    this.emitSyncOp({
      o: "ai_session_upsert",
      p: {
        ...next,
        modified: now,
        touchedAt: options.touch !== false ? now : current.touchedAt,
      },
    });
  }

  /** Append a turn. The log is append-only: refinement adds, never rewrites. */
  async appendAiSessionTurn(id: string, turn: AiSessionTurn): Promise<void> {
    const session = await this.getAiSession(id);
    if (!session) return;
    await this.updateAiSession(id, { turns: [...session.turns, turn] });
  }

  async deleteAiSession(id: string): Promise<void> {
    await this.executeSql("DELETE FROM ai_staged_cards WHERE session_id = ?", [
      id,
    ]);
    await this.executeSql("DELETE FROM ai_sessions WHERE id = ?", [id]);
  }

  async createAiStagedCards(
    cards: Array<Omit<AiStagedCard, "created" | "modified">>
  ): Promise<void> {
    if (cards.length === 0) return;
    const now = this.getCurrentTimestamp();
    for (const card of cards) {
      await this.executeSql(
        SQL_QUERIES.INSERT_AI_STAGED_CARD,
        aiStagedCardValues({ ...card, created: now, modified: now })
      );
    }
    await this.emitStagedCardsStampedAt(
      cards.map((c) => c.id),
      now
    );
  }

  /** Sync the rows a write just stamped; the upsert leaves unchanged rows' `modified` alone. */
  private async emitStagedCardsStampedAt(
    ids: string[],
    stamp: string
  ): Promise<void> {
    if (!this.syncLog) return;
    for (let i = 0; i < ids.length; i += AI_STAGED_OP_ROWS) {
      const chunk = ids.slice(i, i + AI_STAGED_OP_ROWS);
      const rows = (await this.querySql(
        `SELECT * FROM ai_staged_cards WHERE modified = ? AND id IN (${chunk.map(() => "?").join(",")})
         ORDER BY created ASC, rowid ASC`,
        [stamp, ...chunk]
      )) as (string | number | null)[][];
      if (rows.length === 0) continue;
      this.emitSyncOp({
        o: "ai_staged_cards_upsert",
        p: { rows: rows.map((row) => this.rowToAiStagedCard(row)) },
      });
    }
  }

  /** Every staged card of a session, oldest first. `rowid` breaks the tie: a
   *  round shares one timestamp, and children could outrank their parent. */
  async getAiStagedCards(sessionId: string): Promise<AiStagedCard[]> {
    const rows = (await this.querySql(
      "SELECT * FROM ai_staged_cards WHERE session_id = ? ORDER BY created ASC, rowid ASC",
      [sessionId]
    )) as (string | number | null)[][];
    return rows.map((row) => this.rowToAiStagedCard(row));
  }

  /** Flagged cards across every session — the hub's one triage queue. */
  async getFlaggedAiStagedCards(): Promise<AiStagedCard[]> {
    const rows = (await this.querySql(
      `SELECT * FROM ai_staged_cards
       WHERE ${NEEDS_LOOK_SQL} AND status IN ('proposed', 'kept')
       ORDER BY created ASC, rowid ASC`,
      []
    )) as (string | number | null)[][];
    return rows.map((row) => this.rowToAiStagedCard(row));
  }

  async updateAiStagedCard(
    id: string,
    patch: Partial<
      Pick<
        AiStagedCard,
        | "front"
        | "back"
        | "notes"
        | "status"
        | "valid"
        | "rubricVerdict"
        | "rubricCodes"
        | "fixProposal"
        | "conceptId"
      >
    >
  ): Promise<void> {
    const stored = (await this.querySql(
      "SELECT * FROM ai_staged_cards WHERE id = ?",
      [id]
    )) as (string | number | null)[][];
    if (stored.length === 0) return;
    const { next, changed } = applyRowPatch(this.rowToAiStagedCard(stored[0]), patch);
    if (!changed) return;

    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    const put = (column: string, value: string | number | null): void => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (patch.front !== undefined) put("front", patch.front);
    if (patch.back !== undefined) put("back", patch.back);
    if (patch.notes !== undefined) put("notes", patch.notes);
    if (patch.status !== undefined) put("status", patch.status);
    if (patch.valid !== undefined)
      put("valid", patch.valid === null ? null : patch.valid ? 1 : 0);
    if (patch.rubricVerdict !== undefined)
      put("rubric_verdict", patch.rubricVerdict);
    if (patch.rubricCodes !== undefined)
      put("rubric_codes", JSON.stringify(patch.rubricCodes));
    if (patch.fixProposal !== undefined) put("fix_proposal", patch.fixProposal);
    if (patch.conceptId !== undefined) put("concept_id", patch.conceptId);
    if (sets.length === 0) return;

    const now = this.getCurrentTimestamp();
    put("modified", now);
    params.push(id);
    await this.executeSql(
      `UPDATE ai_staged_cards SET ${sets.join(", ")} WHERE id = ?`,
      params
    );
    this.emitSyncOp({
      o: "ai_staged_cards_upsert",
      p: { rows: [{ ...next, modified: now }] },
    });
  }

  /** What was saved and discarded over a window, counted over `modified`: the
   *  question is what was decided, not what was generated. */
  async getAiOutcome(
    sinceIso: string
  ): Promise<{ saved: number; discarded: number }> {
    const rows = (await this.querySql(
      `SELECT
         SUM(CASE WHEN status = 'saved' THEN 1 ELSE 0 END),
         SUM(CASE WHEN status = 'discarded' THEN 1 ELSE 0 END)
       FROM ai_staged_cards WHERE modified >= ?`,
      [sinceIso]
    )) as Array<[number | null, number | null]>;
    const [saved, discarded] = rows[0] ?? [0, 0];
    return { saved: Number(saved ?? 0), discarded: Number(discarded ?? 0) };
  }

  /** Per-session counts for the hub in one query. `saved` is separate from the
   *  live pile — it never returns to triage. */
  async getAiSessionCounts(): Promise<Record<string, SessionCounts>> {
    const rows = (await this.querySql(
      `SELECT session_id,
              SUM(CASE WHEN status IN ('proposed','kept') THEN 1 ELSE 0 END),
              SUM(CASE WHEN status IN ('proposed','kept') AND ${NEEDS_LOOK_SQL} THEN 1 ELSE 0 END),
              SUM(CASE WHEN status = 'saved' THEN 1 ELSE 0 END),
              MIN(CASE WHEN status NOT IN ('discarded','superseded') THEN source_page END),
              MAX(CASE WHEN status NOT IN ('discarded','superseded') THEN source_page END)
       FROM ai_staged_cards GROUP BY session_id`,
      []
    )) as Array<[string, number, number, number, number | null, number | null]>;
    const out: Record<string, SessionCounts> = {};
    for (const [sessionId, staged, flagged, saved, firstPage, lastPage] of rows) {
      out[sessionId] = {
        staged: Number(staged ?? 0),
        flagged: Number(flagged ?? 0),
        saved: Number(saved ?? 0),
        firstPage: firstPage === null ? null : Number(firstPage),
        lastPage: lastPage === null ? null : Number(lastPage),
      };
    }
    return out;
  }

  /* --- Concept ledger ---------------------------------------------------- */

  /**
   * Replace a source's ledger for the pages just extracted. Recording the pages
   * is what separates "nothing to learn here" from "nobody has read this".
   */
  async saveAiConcepts(
    sourceHash: string,
    pages: number[],
    concepts: Array<{ page: number; term: string; blurb: string }>
  ): Promise<void> {
    if (pages.length === 0) return;
    const now = this.getCurrentTimestamp();
    const list = pages.join(",");
    await this.executeSql(
      `DELETE FROM ai_source_concepts WHERE source_hash = ? AND page IN (${list})`,
      [sourceHash]
    );
    for (const c of concepts) {
      await this.executeSql(
        `INSERT OR REPLACE INTO ai_source_concepts
           (id, source_hash, page, term, blurb, created, modified)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          aiConceptId(sourceHash, c.page, c.term),
          sourceHash,
          c.page,
          c.term,
          c.blurb,
          now,
          now,
        ]
      );
    }
    for (const page of pages) {
      await this.executeSql(
        `INSERT OR REPLACE INTO ai_source_extractions (source_hash, page, created)
         VALUES (?, ?, ?)`,
        [sourceHash, page, now]
      );
    }
    this.emitSyncOp({
      o: "ai_concepts_save",
      p: {
        sourceHash,
        pages,
        concepts: concepts.map(({ page, term, blurb }) => ({ page, term, blurb })),
        at: now,
      },
    });
  }

  async getAiConcepts(sourceHash: string): Promise<AiSourceConcept[]> {
    const rows = (await this.querySql(
      "SELECT * FROM ai_source_concepts WHERE source_hash = ? ORDER BY page ASC, term ASC",
      [sourceHash]
    )) as (string | number | null)[][];
    return rows.map((row) => ({
      id: row[0] as string,
      sourceHash: row[1] as string,
      page: Number(row[2]),
      term: row[3] as string,
      blurb: (row[4] as string | null) ?? "",
      created: row[5] as string,
      modified: row[6] as string,
    }));
  }

  /** Pages that have been through extraction, whatever they yielded. */
  async getAiExtractedPages(sourceHash: string): Promise<number[]> {
    const rows = (await this.querySql(
      "SELECT page FROM ai_source_extractions WHERE source_hash = ? ORDER BY page ASC",
      [sourceHash]
    )) as Array<[number]>;
    return rows.map((r) => Number(r[0]));
  }

  /**
   * Every card this source has produced, across sessions, with the review
   * record of the ones that reached the vault. Discarded cards are left out —
   * they cover nothing.
   */
  async getAiCardsForSource(
    sourceHash: string,
    excludeSessionId?: string,
    studyOnly = false,
  ): Promise<ConceptCard[]> {
    const params: (string | number)[] = [sourceHash];
    let where = "COALESCE(c.source_key, s.source_hash) = ? AND c.status NOT IN ('discarded', 'superseded')";
    if (studyOnly) where += " AND c.card_type <> 'mcq'";
    if (excludeSessionId) {
      where += " AND c.session_id <> ?";
      params.push(excludeSessionId);
    }
    // A reverse card is its note card read backwards, so its record counts here. It pairs by the
    // note's token, else with a same-content note card that has none (as core noteCardGroups).
    const twin = `t.deck_id = f.deck_id AND substr(t.id, 1, 6) = 'rcard_'
                  AND t.front = f.back AND t.back = f.front
                  AND (t.anchor = f.anchor || ':rev'
                       OR (IFNULL(f.anchor, '') = '' AND NOT EXISTS (
                         SELECT 1 FROM flashcards o
                          WHERE o.deck_id = t.deck_id AND substr(o.id, 1, 6) <> 'rcard_'
                            AND o.front = t.back AND o.back = t.front
                            AND t.anchor = o.anchor || ':rev')))`;
    const misses = (id: string) =>
      `(SELECT COUNT(*) FROM exam_answers e WHERE e.flashcard_id = ${id} AND e.is_correct = 0)`;
    const rows = (await this.querySql(
      `SELECT c.front, c.back, c.notes, c.concept_id,
              COALESCE(f.lapses, 0)
                + COALESCE((SELECT SUM(t.lapses) FROM flashcards t WHERE ${twin}), 0),
              c.source_page, c.id AS staged_id, f.id AS flashcard_id, c.rubric_codes,
              CASE WHEN f.id IS NULL THEN 0 ELSE ${misses("f.id")}
                + COALESCE((SELECT SUM(${misses("t.id")}) FROM flashcards t WHERE ${twin}), 0) END
         FROM ai_staged_cards c
         JOIN ai_sessions s ON s.id = c.session_id
         LEFT JOIN flashcards f ON f.id = c.dedup_hash
        WHERE ${where}`,
      params
    )) as (string | number | null)[][];
    return rows.map((row) => ({
      text: [row[0], row[1], row[2]].filter(Boolean).join("\n"),
      id: String(row[6]),
      front: String(row[0] ?? ""),
      back: String(row[1] ?? ""),
      conceptId: (row[3] as string | null) ?? null,
      lapses: Number(row[4] ?? 0),
      page: row[5] === null ? null : Number(row[5]),
      flashcardId: (row[7] as string | null) ?? null,
      examMisses: Number(row[9] ?? 0),
      crammed: isCrammed(this.parseJsonArray<string>(row[8])),
    }));
  }

  /**
   * Where these cards came from, for cards the workbench wrote. Keyed on the
   * dedup hash, which is the flashcard id.
   */
  async getAiCardOrigins(
    cardIds: readonly string[],
  ): Promise<Map<string, { page: number | null; sourceHash: string | null; sourceRef: string }>> {
    const out = new Map<
      string,
      { page: number | null; sourceHash: string | null; sourceRef: string }
    >();
    if (cardIds.length === 0) return out;
    const placeholders = cardIds.map(() => "?").join(",");
    const rows = (await this.querySql(
      `SELECT c.dedup_hash, c.source_page,
              CASE WHEN c.source_key IS NULL THEN s.source_hash
                   WHEN c.source_key LIKE 'note:%' OR c.source_key LIKE 'photos:%' THEN NULL
                   ELSE c.source_key END,
              CASE WHEN c.source_key LIKE 'note:%' THEN substr(c.source_key, 6) ELSE s.source_ref END
         FROM ai_staged_cards c
         JOIN ai_sessions s ON s.id = c.session_id
        WHERE c.dedup_hash IN (${placeholders})
        ORDER BY c.source_page IS NULL, c.created DESC`,
      [...cardIds]
    )) as (string | number | null)[][];
    for (const row of rows) {
      const id = row[0] as string;
      // Ordered so a row that knows the page wins over one that does not; the
      // same card can have been staged in several sessions.
      if (out.has(id)) continue;
      out.set(id, {
        page: row[1] === null ? null : Number(row[1]),
        sourceHash: (row[2] as string | null) ?? null,
        sourceRef: (row[3] as string | null) ?? "",
      });
    }
    return out;
  }

  /** Forget a source's ledger, so Re-extract starts from nothing. */
  async clearAiConcepts(sourceHash: string): Promise<void> {
    await this.executeSql("DELETE FROM ai_source_concepts WHERE source_hash = ?", [
      sourceHash,
    ]);
    await this.executeSql(
      "DELETE FROM ai_source_extractions WHERE source_hash = ?",
      [sourceHash]
    );
  }
}
