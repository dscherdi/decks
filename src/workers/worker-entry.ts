// Simplified Worker entry point for database operations
// Handles only: init, close, executesql, export

// Worker environment type declarations
interface CustomWorkerGlobalScope {
  window?: CustomWorkerGlobalScope;
  process?: NodeJS.Process;
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void | Promise<void>) | null;
}
declare const self: CustomWorkerGlobalScope;

// Import SQL.js types only (not the runtime code)
import type { Database, InitSqlJsStatic, SqlJsStatic, SqlValue } from "sql.js";

// SQL.js runtime will be loaded dynamically
declare const initSqlJs: InitSqlJsStatic;

// Web Worker API declaration
declare function importScripts(...urls: string[]): void;

import { FlashcardParser, FlashcardSynchronizer } from "@decks/core";
import type { ParsedFlashcard, ParseOptions, SyncResult, SyncData } from "@decks/core";
import {
  CREATE_TABLES_SQL,
  CURRENT_SCHEMA_VERSION,
  buildMigrationSQL,
  ensureDirectoryTables,
  ensureAddedColumns,
  mergeCardTags,
  mergeDeckArchives,
  mergeStudyGoals,
  restoreLostProfileSwitches,
  ensureKeptReviewSums,
  foldDeckSpellings,
  importDpkgContent,
  DROP_DIRECTORY_PROFILES_SQL,
  materialiseChangedAnything,
  materialiseDirectoryDecks,
  mergeDirectoryTables,
  remapCardIdsToDeckIndependent,
  finishLibraryCopy,
  sha256Hex,
  storeOwnPackage,
  unpackDpkg,
} from "@decks/core";
import type { DpkgImportResult, HistoryLink, MaterialiseAllResult, OwnPackageInput } from "@decks/core";
import { isSqliteFile, type PeerDirectoryMergeResult } from "../database/peer-directory";
import { transferOf } from "../utils/bytes";

function isOwnPackageRequest(data: object | undefined): data is { input: OwnPackageInput; now: string } {
  return !!data && "input" in data && typeof data.input === "object" && "now" in data && typeof data.now === "string";
}

function isLibraryCopyRequest(data: object | undefined): data is { packageId: string; links: HistoryLink[]; now: string } {
  return (
    !!data &&
    "packageId" in data &&
    typeof data.packageId === "string" &&
    "links" in data &&
    Array.isArray(data.links) &&
    "now" in data &&
    typeof data.now === "string"
  );
}

// Schema version at which card IDs became deck-independent. Upgrading from an
// earlier version re-points review history to the new IDs before the rebuild.
const DECK_INDEPENDENT_ID_VERSION = 36;

export interface QueryConfig {
  asObject?: boolean;
}

export interface DatabaseWorkerMessage {
  id: string;
  type: string;
  data?: object;
  sqlJsCode?: string;
  wasmBytes?: ArrayBuffer;
}

export interface DatabaseWorkerResponse {
  id: string;
  success: boolean;
  data?: string | number | object;
  error?: string;
}

/** One prepared lookup reused across a merge's rows; `Database.exec` per row is slow and has leaked stack. */
function rowLookup(db: Database, sql: string): { first(params: SqlValue[]): SqlValue[] | null; free(): void } {
  const stmt = db.prepare(sql);
  return {
    first(params) {
      stmt.bind(params);
      try {
        return stmt.step() ? stmt.get() : null;
      } finally {
        stmt.reset();
      }
    },
    free: () => stmt.free(),
  };
}

class SimpleDatabaseWorker {
  private initialized = false;
  public db: Database | null = null;
  private SQL: SqlJsStatic | null = null;
  private flashcardSynchronizer: FlashcardSynchronizer | null = null;

  async initialize(
    dbBuffer?: Uint8Array,
    sqlJsCode?: string,
    wasmBytes?: ArrayBuffer
  ): Promise<void> {
    try {
      if (sqlJsCode && wasmBytes) {
        // Initialize from assets passed from main thread
        // Force browser path; kill Node detection in Electron workers
        self.window = self;
        try {
          delete self.process;
        } catch {
          // in case Electron injects it
        }

        const jsUrl = URL.createObjectURL(
          new Blob([sqlJsCode], { type: "application/javascript" })
        );
        const wasmUrl = URL.createObjectURL(
          new Blob([wasmBytes], { type: "application/wasm" })
        );

        // Load sql.js into the worker
        importScripts(jsUrl);
        URL.revokeObjectURL(jsUrl);

        self.postMessage({ type: "dbg", hasInit: typeof initSqlJs });
        self.postMessage({ type: "dbg", wasmLen: wasmBytes.byteLength });

        // Initialize with explicit wasm location

        this.SQL = await initSqlJs({
          locateFile: () => wasmUrl,
        });
        self.postMessage({ type: "dbg", sqlobj: typeof this.SQL });

        if (this.SQL === undefined) {
          throw new Error(`SQL is undefined ${wasmUrl}`);
        }
        if (dbBuffer) {
          this.db = new this.SQL.Database(new Uint8Array(dbBuffer));
        } else {
          this.db = new this.SQL.Database();
        }

        // Clean up blob URLs
        URL.revokeObjectURL(wasmUrl);
      } else {
        throw new Error("Missing sqlJsCode and wasmBytes for initialization");
      }

      this.initialized = true;
      if (this.db) {
        this.flashcardSynchronizer = new FlashcardSynchronizer(this.db);
      }
    } catch (error) {
      self.postMessage({ type: "error", error });
      throw new Error(
        `Failed to initialize database: ${(error as Error).message}`
      );
    }
  }

  executeSql(sql: string, params: SqlValue[] = []): void {
    if (!this.db || !this.initialized) {
      throw new Error("Database not initialized");
    }

    const stmt = this.db.prepare(sql);
    try {
      stmt.run(params);
    } catch (error) {
      self.postMessage({ type: "error", error });
      throw new Error(`Failed to execute sql: ${(error as Error).message}`);
    } finally {
      stmt.free();
    }
  }

  querySql(
    sql: string,
    params: SqlValue[] = [],
    config?: QueryConfig
  ): unknown[] {
    if (!this.db || !this.initialized) {
      throw new Error("Database not initialized");
    }

    const stmt = this.db.prepare(sql);
    const results: unknown[] = [];

    try {
      stmt.bind(params);
      while (stmt.step()) {
        if (config?.asObject) {
          results.push(stmt.getAsObject());
        } else {
          results.push(stmt.get());
        }
      }
    } catch (error) {
      self.postMessage({ type: "error", error });
      throw new Error(`Failed to query sql: ${(error as Error).message}`);
    } finally {
      stmt.free();
    }

    return results;
  }

  export(): Uint8Array {
    if (!this.db || !this.initialized) {
      throw new Error("Database not initialized");
    }
    return this.db.export();
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.initialized = false;
  }

  // Database initialization method using imported SQL
  createFreshDatabase(): void {
    if (!this.db) throw new Error("Database not initialized");
    this.db.exec(CREATE_TABLES_SQL);
  }

  // Columns added without a schema version bump, so a database at the current version still gets them.
  addMissingColumns(): void {
    if (this.db) ensureAddedColumns(this.db);
  }

  // Review sums kept by triggers (per card, per quarter hour); statistics read the logs without them.
  keepReviewTotals(): void {
    if (this.db) ensureKeptReviewSums(this.db);
  }

  // Backup database management
  private backupDatabases = new Map<string, Database>();
  private nextBackupId = 1;

  createBackupDatabase(backupData: Uint8Array): string {
    if (!this.SQL) throw new Error("SQL.js not initialized");

    try {
      const backupDbId = `backup_${this.nextBackupId++}`;
      const backupDb = new this.SQL.Database(backupData);
      this.backupDatabases.set(backupDbId, backupDb);
      return backupDbId;
    } catch (error) {
      throw new Error(
        `Failed to create backup database: ${(error as Error).message}`
      );
    }
  }

  queryBackupDatabase(backupDbId: string, sql: string): unknown[] {
    const backupDb = this.backupDatabases.get(backupDbId);
    if (!backupDb) {
      throw new Error(`Backup database not found: ${backupDbId}`);
    }

    try {
      const result = backupDb.exec(sql);
      if (result.length === 0) return [];

      // Convert SQL.js result format to array of row arrays
      const resultData = result[0];
      return resultData.values || [];
    } catch (error) {
      throw new Error(
        `Failed to query backup database: ${(error as Error).message}`
      );
    }
  }

  closeBackupDatabase(backupDbId: string): void {
    const backupDb = this.backupDatabases.get(backupDbId);
    if (backupDb) {
      backupDb.close();
      this.backupDatabases.delete(backupDbId);
    }
  }

  // Count review_logs rows, tolerating the table not existing yet.
  private getReviewLogsCount(): number {
    if (!this.db) return 0;
    try {
      const result = this.db.exec("SELECT COUNT(*) FROM review_logs");
      return Number(result[0]?.values[0]?.[0]) || 0;
    } catch {
      return 0;
    }
  }

  // Check if migration is needed and execute it directly
  checkMigrationNeeded(): void {
    if (!this.db) throw new Error("Database not initialized");

    try {
      // Check current schema version
      const versionResult = this.db.exec("PRAGMA user_version");
      const currentVersion = Number(versionResult[0]?.values[0]?.[0]) || 0;

      if (currentVersion < CURRENT_SCHEMA_VERSION) {
        const reviewLogsBefore = this.getReviewLogsCount();
        try {
          // Re-point review history to deck-independent card IDs while the old
          // IDs are still present — buildMigrationSQL then drops and rebuilds
          // the flashcards table.
          if (
            currentVersion > 0 &&
            currentVersion < DECK_INDEPENDENT_ID_VERSION
          ) {
            remapCardIdsToDeckIndependent(this.db);
          }
          const migrationSQL = buildMigrationSQL(this.db);
          this.db.exec(migrationSQL);

          // Guard against silent review-history loss: if the rebuild dropped any
          // rows (an unforeseen value the normalization didn't cover), surface it
          // instead of failing quietly.
          const dropped = reviewLogsBefore - this.getReviewLogsCount();
          self.postMessage({
            type: "migrationComplete",
            success: true,
            ...(dropped > 0
              ? {
                  migrationNotice: `Database upgraded, but ${dropped} review log ${
                    dropped === 1 ? "entry" : "entries"
                  } could not be migrated and were skipped.`,
                }
              : {}),
          });
        } catch (migrationError) {
          // Do NOT drop tables or recreate a fresh database — that is what
          // destroyed review history before. Roll back the partial migration and
          // leave the user's existing data untouched so they can restore/upgrade.
          try {
            this.db.exec("ROLLBACK");
          } catch {
            // Transaction may not be open
          }
          self.postMessage({
            type: "migrationComplete",
            success: false,
            migrationNotice:
              "Database migration failed. Your existing data was left untouched — no cards or review history were deleted. Please update the plugin or restore a recent backup.",
            error: (migrationError as Error).message,
          });
        }
      } else {
        // No migration needed
        self.postMessage({
          type: "migrationComplete",
          success: true,
        });
      }
    } catch (error) {
      self.postMessage({
        type: "migrationError",
        error: (error as Error).message,
      });
    }
  }

  /**
   * Parse flashcards from content string (delegates to FlashcardParser)
   */
  parseFlashcardsFromContent(
    content: string,
    headerLevel: number | number[] = 2,
    fileTitle?: string,
    clozeEnabled = false,
    examEnabled = false
  ): ParsedFlashcard[] {
    return FlashcardParser.parseFlashcardsFromContent(content, {
      headerLevels: headerLevel,
      fileTitle,
      cloze: clozeEnabled,
      exam: examEnabled,
    });
  }

  /**
   * Sync flashcards for a deck - delegates to DeckSynchronizer
   */
  syncFlashcardsForDeck(data: SyncData): SyncResult {
    if (!this.flashcardSynchronizer) {
      throw new Error("FlashcardSynchronizer not initialized");
    }

    // Create progress callback that sends messages to main thread
    const progressCallback = (progress: number, message?: string) => {
      self.postMessage({
        type: "progress",
        progress: progress,
        message: message,
      });
    };

    return this.flashcardSynchronizer.syncFlashcardsForDeck(
      data,
      progressCallback
    );
  }

  /** Install a .dpkg package into the database in one transaction. */
  async importDirectoryPackage(bytes: Uint8Array, now: string): Promise<DpkgImportResult> {
    if (!this.db || !this.initialized) throw new Error("Database not initialized");
    const SQL = this.SQL;
    if (!SQL) throw new Error("SQL.js not initialized");
    const contents = await unpackDpkg(bytes, { includeMedia: false });
    const archiveSha256 = await sha256Hex(bytes);
    this.db.exec("BEGIN TRANSACTION");
    try {
      const result = importDpkgContent(this.db, contents, archiveSha256, (deckDb) => new SQL.Database(deckDb), now);
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Store a package the user's own import built, in one transaction. */
  storeOwnPackage(input: OwnPackageInput, now: string): DpkgImportResult {
    return this.inTransaction((db) => storeOwnPackage(db, input, now));
  }

  /** Move a copied library package's history onto its note cards and remove it, in one transaction. */
  finishLibraryCopy(packageId: string, links: HistoryLink[], now: string): { moved: number; removed: boolean } {
    return this.inTransaction((db) => finishLibraryCopy(db, packageId, links, now));
  }

  private inTransaction<T>(work: (db: Database) => T): T {
    const db = this.db;
    if (!db || !this.initialized) throw new Error("Database not initialized");
    db.exec("BEGIN TRANSACTION");
    try {
      const result = work(db);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Rebuild directory decks' working rows from their stored content where it changed. */
  materialiseDirectoryDecks(now: string): MaterialiseAllResult {
    if (!this.db || !this.initialized) throw new Error("Database not initialized");
    ensureDirectoryTables(this.db);
    return materialiseDirectoryDecks(this.db, now);
  }

  /**
   * Sync with disk file - performs merge entirely in worker.
   * Merges the remote DB's state into the in-memory DB. Does NOT write back to disk.
   * Same code path is used by reloadFromDiskIfNewer (auto-refresh on focus).
   */
  syncWithDisk(fileBuffer: Uint8Array): void {
    if (!this.db || !this.initialized) {
      throw new Error("Database not initialized");
    }
    if (!this.SQL) throw new Error("SQL.js not initialized");

    let remoteDb: Database | null = null;
    try {
      remoteDb = new this.SQL.Database(fileBuffer);
      // Package profiles are built here from the package; a copied one could take a name a profile here holds.
      try {
        remoteDb.run(DROP_DIRECTORY_PROFILES_SQL);
      } catch {
        // An older copy without the table has none to drop.
      }
      this.performMerge(remoteDb);
    } finally {
      if (remoteDb) remoteDb.close();
    }
  }

  /**
   * Core merge: take a fully-opened remote DB and merge its data into the
   * in-memory DB. Wrapped in a transaction; rolled back on error.
   *
   * Conflict resolution:
   *   - Append-only tables (review_sessions, review_logs):
   *     INSERT OR IGNORE — both sides' rows survive.
   *   - custom_deck_cards: append-only, but a row is NOT resurrected if the
   *     local custom_deck_card_tombstones has a removal at least as new as the
   *     row's `created` (otherwise a stale disk snapshot re-adds just-removed
   *     memberships on every save).
   *   - decks, flashcards: conditional replace by `modified` (markdown is the
   *     source of truth, no tombstones).
   *   - card_state_overlays: conditional replace by `modified` (newer wins),
   *     then mirrored onto the flashcards suspend/bury cache columns.
   *   - deckprofiles, custom_decks: conditional replace by effective timestamp
   *     COALESCE(deleted_at, modified) — propagates tombstones.
   *   - profile_tag_mappings: conditional replace by COALESCE(deleted_at, created).
   *
   *   - ai_sessions: conditional replace by `modified` (newer wins).
   *   - ai_staged_cards: same, except `saved` is terminal and never walked back.
   *   - ai_source_concepts, ai_source_extractions: union by id (a cache).
   *
   * Consulted but never merged (local-only): custom_deck_card_tombstones.
   * Excluded (local-only): journal_state.
   */
  private performMerge(remoteDb: Database): void {
    if (!this.db) throw new Error("Database not initialized");

    this.db.exec("BEGIN TRANSACTION");
    try {
      this.mergeAppendOnly(remoteDb, "review_sessions");
      this.mergeAppendOnly(remoteDb, "review_logs");
      this.mergeDecks(remoteDb);
      this.mergeFlashcards(remoteDb);
      // Must follow mergeFlashcards: the overlay mirror rewrites the
      // suspend/bury cache columns on the final merged rows.
      this.mergeCardStateOverlays(remoteDb);
      mergeDeckArchives(this.db, remoteDb);
      mergeStudyGoals(this.db, remoteDb);
      mergeCardTags(this.db, remoteDb);
      this.mergeProfiles(remoteDb);
      restoreLostProfileSwitches(this.db, remoteDb);
      // profile_tag_mappings: bulk merge stays additive (first writer wins per tag);
      // the sync log path (HLC-ordered tag_mapping_upsert/_delete) handles cross-
      // device conflicts and tombstones precisely.
      this.mergeAppendOnly(remoteDb, "profile_tag_mappings");
      // Anchor bindings are immutable once written (first writer wins per key).
      this.mergeAppendOnly(remoteDb, "anchor_bindings");
      this.mergeCustomDecks(remoteDb);
      this.mergeCustomDeckCards(remoteDb);
      // Trained weight sets: immutable history + soft-delete, newer-wins by effective ts.
      this.mergeByEffectiveTimestamp(remoteDb, "fsrs_weight_sets");
      // Cram (drill) state: mutable, per-device but resumable across devices — newer-wins by modified.
      this.mergeByModified(remoteDb, "cram_sessions");
      this.mergeByModified(remoteDb, "cram_cards");
      // Exam attempts: append-only and immutable once ended — union by id.
      this.mergeAppendOnly(remoteDb, "exam_sessions");
      this.mergeAppendOnly(remoteDb, "exam_answers");
      // AI workbench: a pile started on one device is triaged on another.
      // Sessions are plain newer-wins; staged cards need one extra rule.
      this.mergeByModified(remoteDb, "ai_sessions", true);
      this.mergeStagedCards(remoteDb);
      // The ledger is a cache of what a source contains, so either device's copy
      // is equally right and first writer wins.
      this.mergeAppendOnly(remoteDb, "ai_source_concepts");
      this.mergeAppendOnly(remoteDb, "ai_source_extractions");
      this.mergeDirectory(remoteDb);
      // A copy can bring back a deck under another spelling of its note's path.
      this.foldSpellings();

      this.db.exec("COMMIT");
      self.postMessage({ type: "dbg", message: "Sync with disk completed" });
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /** Moves decks stored under a non-NFC path onto their NFC deck; a failure leaves them for the next run. */
  foldSpellings(): number {
    if (!this.db) return 0;
    try {
      return foldDeckSpellings(this.db);
    } catch (error) {
      self.postMessage({ type: "dbg", message: `Deck paths not normalized: ${(error as Error).message}` });
      return 0;
    }
  }

  /** Take only the directory decks of another database, such as the DecksMD app's own file. */
  mergePeerDirectory(fileBuffer: Uint8Array): PeerDirectoryMergeResult {
    if (!this.db || !this.initialized) throw new Error("Database not initialized");
    if (!this.SQL) throw new Error("SQL.js not initialized");
    if (!isSqliteFile(fileBuffer)) return { merged: false, changed: false };
    let remoteDb: Database;
    try {
      remoteDb = new this.SQL.Database(fileBuffer);
    } catch {
      return { merged: false, changed: false };
    }
    try {
      return this.mergeDirectory(remoteDb);
    } finally {
      remoteDb.close();
    }
  }

  // Newer stored content wins and working rows follow it, which also drops rows
  // mergeDecks brought back for a deck removed here. A failure here never blocks the rest.
  private mergeDirectory(remoteDb: Database): PeerDirectoryMergeResult {
    if (!this.db) return { merged: false, changed: false };
    this.db.exec("SAVEPOINT directory_merge");
    try {
      const taken = mergeDirectoryTables(this.db, remoteDb);
      const result = materialiseDirectoryDecks(this.db, new Date().toISOString());
      this.db.exec("RELEASE directory_merge");
      return { merged: true, changed: taken.length > 0 || materialiseChangedAnything(result) };
    } catch (error) {
      this.db.exec("ROLLBACK TO directory_merge");
      this.db.exec("RELEASE directory_merge");
      self.postMessage({ type: "dbg", message: `Directory merge skipped: ${(error as Error).message}` });
      return { merged: false, changed: false };
    }
  }

  private mergeAppendOnly(remoteDb: Database, table: string): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec(`SELECT * FROM ${table}`);
      if (result.length === 0) return;
      const columns = result[0].columns;
      const placeholders = columns.map(() => "?").join(",");
      const columnList = columns.join(",");
      const stmt = this.db.prepare(
        `INSERT OR IGNORE INTO ${table} (${columnList}) VALUES (${placeholders})`
      );
      for (const row of result[0].values) stmt.run(row);
      stmt.free();
    } catch {
      // Remote may lack the table on older schemas.
    }
  }

  /**
   * Append-only merge of custom_deck_cards that honours local removals. A blind
   * INSERT OR IGNORE would re-add a membership the user just removed, because the
   * on-disk snapshot predates the delete — so every save resurrected it. We skip
   * any (custom_deck_id, flashcard_id) pair whose local tombstone is at least as
   * new as the incoming row's `created` (a genuine re-add clears the tombstone,
   * so it is not blocked).
   */
  private mergeCustomDeckCards(remoteDb: Database): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec("SELECT * FROM custom_deck_cards");
      if (result.length === 0) return;
      const columns = result[0].columns;
      const deckIdx = columns.indexOf("custom_deck_id");
      const cardIdx = columns.indexOf("flashcard_id");
      const createdIdx = columns.indexOf("created");
      const placeholders = columns.map(() => "?").join(",");
      const columnList = columns.join(",");
      const stmt = this.db.prepare(
        `INSERT OR IGNORE INTO custom_deck_cards (${columnList}) VALUES (${placeholders})`
      );
      const tombstone = rowLookup(
        this.db,
        "SELECT removed_at_hlc FROM custom_deck_card_tombstones WHERE custom_deck_id = ? AND flashcard_id = ?"
      );
      try {
        for (const row of result[0].values) {
          const deckId = row[deckIdx] as string;
          const cardId = row[cardIdx] as string;
          const created = row[createdIdx] as string;
          const removedAt = (tombstone.first([deckId, cardId])?.[0] as string | undefined) ?? null;
          if (removedAt && removedAt >= created) continue;
          stmt.run(row);
        }
      } finally {
        tombstone.free();
      }
      stmt.free();
    } catch {
      // Remote may lack the table on older schemas.
    }
  }

  private mergeByModified(remoteDb: Database, table: string, keepLocalColumns = false): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec(`SELECT * FROM ${table}`);
      if (result.length === 0) return;
      const columns = result[0].columns;
      const modIndex = columns.indexOf("modified");
      const idIndex = columns.indexOf("id");
      const placeholders = columns.map(() => "?").join(",");
      const columnList = columns.join(",");
      const stmt = this.db.prepare(
        keepLocalColumns
          ? upsertKeepingLocalColumns(table, columns)
          : `INSERT OR REPLACE INTO ${table} (${columnList}) VALUES (${placeholders})`
      );
      const local = rowLookup(this.db, `SELECT modified FROM ${table} WHERE id = ?`);
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const localMod = (local.first([id])?.[0] as string | undefined) ?? null;
          if (!localMod || remoteMod > localMod) stmt.run(row);
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Remote may lack the table.
    }
  }

  /** Staged cards: newer-wins by `modified`, except that `saved` is terminal. */
  private mergeStagedCards(remoteDb: Database): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec(`SELECT * FROM ai_staged_cards`);
      if (result.length === 0) return;
      const columns = result[0].columns;
      const modIndex = columns.indexOf("modified");
      const idIndex = columns.indexOf("id");
      const statusIndex = columns.indexOf("status");
      const stmt = this.db.prepare(upsertKeepingLocalColumns("ai_staged_cards", columns));
      const local = rowLookup(this.db, "SELECT modified, status FROM ai_staged_cards WHERE id = ?");
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const remoteStatus = row[statusIndex] as string;
          const localRow = local.first([id]);
          if (!localRow) {
            stmt.run(row);
            continue;
          }
          const localMod = localRow[0] as string;
          const localStatus = localRow[1] as string;
          if (localStatus === "saved" && remoteStatus !== "saved") continue;
          if (remoteMod > localMod) stmt.run(row);
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Remote may lack the table on an older schema.
    }
  }

  /**
   * Specialized decks merge: preserves the local `last_synced_mtime` value
   * across cross-device sync. That column is per-device (each device sees
   * its own wall-clock mtime when iCloud delivers the source markdown), so
   * the remote's value would be wrong for us. We read local mtime first and
   * splice it into the row before INSERT OR REPLACE.
   */
  private mergeDecks(remoteDb: Database): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec("SELECT * FROM decks");
      if (result.length === 0) return;
      const columns = result[0].columns;
      const modIndex = columns.indexOf("modified");
      const idIndex = columns.indexOf("id");
      const localMtimeIndex = columns.indexOf("last_synced_mtime");
      const placeholders = columns.map(() => "?").join(",");
      const columnList = columns.join(",");
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO decks (${columnList}) VALUES (${placeholders})`
      );
      const local = rowLookup(this.db, "SELECT modified, last_synced_mtime FROM decks WHERE id = ?");
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const localRow = local.first([id]);
          const localMod = localRow ? (localRow[0] as string) : null;
          if (!localMod || remoteMod > localMod) {
            // Preserve local mtime (or 0 for brand-new rows).
            if (localMtimeIndex >= 0) {
              const localMtime = localRow ? (localRow[1] as number) || 0 : 0;
              // Mutate a copy so we don't poison subsequent iterations.
              const writeRow = [...row];
              writeRow[localMtimeIndex] = localMtime;
              stmt.run(writeRow);
            } else {
              stmt.run(row);
            }
          }
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Remote may have a pre-v18 schema. Fall back to the generic merge,
      // accepting that the local column keeps its current value (since
      // INSERT OR REPLACE without that column in the list reverts to default).
      this.mergeByModified(remoteDb, "decks");
    }
  }

  private mergeFlashcards(remoteDb: Database): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec("SELECT * FROM flashcards");
      if (result.length === 0) return;
      const remoteColumns = result[0].columns;
      const modIndex = remoteColumns.indexOf("modified");
      const idIndex = remoteColumns.indexOf("id");
      // Exclude `suspended_at` and `buried_until` from the bulk merge.
      // Those columns are converged exclusively by their dedicated SyncLog
      // op handlers (handleCardSuspend, handleCardBury, etc.) so that a
      // later rate on a different device cannot accidentally clobber a
      // remote device's suspend/bury — the rate path does not touch those
      // columns, but INSERT OR REPLACE on the whole row would overwrite
      // them with whatever value the rating device happened to have.
      const skipCols = new Set(["suspended_at", "buried_until"]);
      const colIndexes: number[] = [];
      const insertColumns: string[] = [];
      for (let i = 0; i < remoteColumns.length; i++) {
        if (skipCols.has(remoteColumns[i])) continue;
        colIndexes.push(i);
        insertColumns.push(remoteColumns[i]);
      }
      // Use only the remote's columns in the INSERT. Columns missing on the
      // remote (e.g., `notes` on pre-v15 DBs, `source_node_id` on pre-v19
      // DBs) are not listed, so SQLite uses their local DEFAULT (NULL for
      // source_node_id; '' for notes).
      const columnList = insertColumns.join(",");
      const placeholders = insertColumns.map(() => "?").join(",");
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO flashcards (${columnList}) VALUES (${placeholders})`
      );
      const local = rowLookup(this.db, "SELECT modified FROM flashcards WHERE id = ?");
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const localMod = (local.first([id])?.[0] as string | undefined) ?? null;
          if (!localMod || remoteMod > localMod) {
            const projected = colIndexes.map((i) => row[i]);
            stmt.run(projected);
          }
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Schema or table missing on remote.
    }
  }

  // Last-writer-wins merge of durable suspend/bury state, then re-mirror onto
  // the flashcards cache columns. The mirror runs even when the remote lacks
  // the table: the flashcards INSERT OR REPLACE above resets unlisted columns
  // to NULL, so local state must be re-asserted after every merge.
  private mergeCardStateOverlays(remoteDb: Database): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec(
        "SELECT flashcard_id, suspended_at, buried_until, modified FROM card_state_overlays"
      );
      if (result.length > 0) {
        const stmt = this.db.prepare(
          `INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(flashcard_id) DO UPDATE SET
             suspended_at = excluded.suspended_at,
             buried_until = excluded.buried_until,
             modified = excluded.modified
           WHERE excluded.modified > card_state_overlays.modified`
        );
        for (const row of result[0].values) stmt.run(row);
        stmt.free();
      }
    } catch {
      // Remote may lack the table on older schemas.
    }
    this.db.exec(
      `UPDATE flashcards SET
         suspended_at = (SELECT o.suspended_at FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id),
         buried_until = (SELECT o.buried_until FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id)
       WHERE id IN (SELECT flashcard_id FROM card_state_overlays)`
    );
  }

  /**
   * Tombstone-aware merge by effective timestamp = COALESCE(deleted_at, modified).
   * A deletion on one device wins over a stale local row even when the local
   * `modified` was bumped later, because deleted_at takes precedence.
   * Pre-v17 remote schemas lack deleted_at; treated as alive (degrades to plain
   * modified comparison).
   */
  private mergeByEffectiveTimestamp(remoteDb: Database, table: string): void {
    if (!this.db) return;
    try {
      const result = remoteDb.exec(`SELECT * FROM ${table}`);
      if (result.length === 0) return;
      const remoteColumns = result[0].columns;
      // Only copy columns that exist locally too. Across an upgrade boundary the two
      // devices' schemas can differ (e.g. a column was dropped); intersecting avoids an
      // "INSERT into a non-existent column" failure that would silently skip the merge.
      const localColumns = new Set(
        (this.db.exec(`PRAGMA table_info(${table})`)[0]?.values ?? []).map(
          (info) => info[1] as string
        )
      );
      const useIndexes = remoteColumns
        .map((name, index) => ({ name, index }))
        .filter((c) => localColumns.has(c.name));

      const idIndex = remoteColumns.indexOf("id");
      const modIndex = remoteColumns.indexOf("modified");
      const deletedIndex = remoteColumns.indexOf("deleted_at");
      const placeholders = useIndexes.map(() => "?").join(",");
      const columnList = useIndexes.map((c) => c.name).join(",");
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO ${table} (${columnList}) VALUES (${placeholders})`
      );
      const local = rowLookup(this.db, `SELECT COALESCE(deleted_at, modified) FROM ${table} WHERE id = ?`);
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const remoteDel = deletedIndex >= 0 ? (row[deletedIndex] as string | null) : null;
          const remoteEffective = remoteDel || remoteMod;
          const localEffective = (local.first([id])?.[0] as string | undefined) ?? null;
          if (!localEffective || remoteEffective > localEffective) {
            stmt.run(useIndexes.map((c) => row[c.index]));
          }
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Table may not exist on remote.
    }
  }

  private mergeProfiles(remoteDb: Database): void {
    if (!this.db) return;
    // deckprofiles has both `modified` and `deleted_at` (v17+).
    // Schema-mismatch fallback: if remote lacks learning_steps, inject defaults.
    try {
      const result = remoteDb.exec("SELECT * FROM deckprofiles");
      if (result.length === 0) return;
      const columns = result[0].columns;
      const hasLearningSteps = columns.includes("learning_steps");
      if (hasLearningSteps) {
        // Hot path: schemas match, use the generic merge.
        this.mergeByEffectiveTimestamp(remoteDb, "deckprofiles");
        return;
      }
      // Cold path: pre-v9 remote schema. Mirror the old explicit-column logic.
      const idIndex = columns.indexOf("id");
      const modIndex = columns.indexOf("modified");
      const reviewOrderIndex = columns.indexOf("review_order");
      const effectiveColumns = [
        ...columns.slice(0, reviewOrderIndex + 1),
        "learning_steps",
        "relearning_steps",
        ...columns.slice(reviewOrderIndex + 1),
      ];
      const columnList = effectiveColumns.join(",");
      const placeholders = effectiveColumns.map(() => "?").join(",");
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO deckprofiles (${columnList}) VALUES (${placeholders})`
      );
      const local = rowLookup(this.db, "SELECT COALESCE(deleted_at, modified) FROM deckprofiles WHERE id = ?");
      try {
        for (const row of result[0].values) {
          const id = row[idIndex] as string;
          const remoteMod = row[modIndex] as string;
          const localEff = (local.first([id])?.[0] as string | undefined) ?? null;
          if (!localEff || remoteMod > localEff) {
            const effectiveRow = [
              ...row.slice(0, reviewOrderIndex + 1),
              "1m",
              "10m",
              ...row.slice(reviewOrderIndex + 1),
            ];
            stmt.run(effectiveRow);
          }
        }
      } finally {
        local.free();
      }
      stmt.free();
    } catch {
      // Remote may lack the table.
    }
  }

  private mergeCustomDecks(remoteDb: Database): void {
    this.mergeByEffectiveTimestamp(remoteDb, "custom_decks");
  }
}

// Worker instance
const worker = new SimpleDatabaseWorker();

// Message handler
self.onmessage = async (event: MessageEvent<DatabaseWorkerMessage>) => {
  const { id, type, data, sqlJsCode, wasmBytes } = event.data;

  try {
    let result: unknown;
    let transfer: Transferable[] = [];

    switch (type) {
      case "init":
        if (sqlJsCode && wasmBytes) {
          await worker.initialize(
            (data as { data?: Uint8Array })?.data,
            sqlJsCode,
            wasmBytes
          );

          // Handle fresh database creation or migration check
          if (!(data as { data?: Uint8Array })?.data) {
            worker.createFreshDatabase();
          } else {
            worker.checkMigrationNeeded();
          }
          worker.addMissingColumns();
          try {
            worker.keepReviewTotals();
          } catch (totalsError) {
            self.postMessage({ type: "dbg", message: `Review totals not built: ${(totalsError as Error).message}` });
          }
          try {
            worker.materialiseDirectoryDecks(new Date().toISOString());
          } catch (directoryError) {
            self.postMessage({ type: "dbg", message: `Directory decks not rebuilt: ${(directoryError as Error).message}` });
          }
          const folded = worker.foldSpellings();
          if (folded > 0) self.postMessage({ type: "dbg", message: `Moved ${folded} decks to their normalized paths` });
          self.postMessage({ type: "ready" });
          return;
        } else {
          throw new Error("Missing required initialization parameters");
        }

      case "executeSql":
        if (
          data &&
          typeof data === "object" &&
          "sql" in data &&
          "params" in data
        ) {
          const execData = data as { sql: string; params?: SqlValue[] };
          worker.executeSql(execData.sql, execData.params);
          result = { executed: true };
        }
        break;

      case "querySql":
        if (
          data &&
          typeof data === "object" &&
          "sql" in data &&
          "params" in data
        ) {
          const queryData = data as {
            sql: string;
            params?: SqlValue[];
            config?: QueryConfig;
          };
          result = worker.querySql(
            queryData.sql,
            queryData.params,
            queryData.config
          );
        }
        break;

      case "export": {
        const exported = worker.export();
        result = { buffer: exported };
        // Moved, not copied: the export is as large as the whole database.
        transfer = transferOf(exported);
        break;
      }

      case "close":
        worker.close();
        result = { closed: true };
        break;

      case "createBackupDb":
        if (data && typeof data === "object" && "backupData" in data) {
          const backupData = (
            data as { backupData: Uint8Array | Record<string, number> }
          ).backupData;
          result = {
            backupDbId: worker.createBackupDatabase(
              backupData instanceof Uint8Array
                ? backupData
                : new Uint8Array(Object.values(backupData))
            ),
          };
        }
        break;

      case "queryBackupDb":
        if (
          data &&
          typeof data === "object" &&
          "backupDbId" in data &&
          "sql" in data
        ) {
          result = {
            data: worker.queryBackupDatabase(
              (data as { backupDbId: string }).backupDbId,
              (data as { sql: string }).sql
            ),
          };
        }
        break;

      case "closeBackupDb":
        if (data && typeof data === "object" && "backupDbId" in data) {
          worker.closeBackupDatabase(
            (data as { backupDbId: string }).backupDbId
          );
          result = { success: true };
        }
        break;

      case "syncFlashcardsForDeck":
        if (data && typeof data === "object") {
          result = worker.syncFlashcardsForDeck(data as SyncData);
        }
        break;

      case "parseFlashcardsFromContent":
        if (
          data &&
          typeof data === "object" &&
          "content" in data &&
          "headerLevel" in data
        ) {
          const request = data as {
            content: string;
            headerLevel: number;
            fileTitle?: string;
            clozeEnabled?: boolean;
            examEnabled?: boolean;
            parseOptions?: ParseOptions;
          };
          result = {
            flashcards: FlashcardParser.parseFlashcardsFromContent(
              request.content,
              request.parseOptions ?? {
                headerLevels: request.headerLevel,
                fileTitle: request.fileTitle,
                cloze: request.clozeEnabled ?? false,
                exam: request.examEnabled ?? false,
              }
            ),
          };
        }
        break;

      case "importDirectoryPackage":
        if (data && "bytes" in data && data.bytes instanceof Uint8Array && "now" in data && typeof data.now === "string") {
          result = await worker.importDirectoryPackage(data.bytes, data.now);
        }
        break;

      case "storeOwnPackage":
        if (isOwnPackageRequest(data)) result = worker.storeOwnPackage(data.input, data.now);
        break;

      case "finishLibraryCopy":
        if (isLibraryCopyRequest(data)) result = worker.finishLibraryCopy(data.packageId, data.links, data.now);
        break;

      case "materialiseDirectoryDecks":
        if (data && "now" in data && typeof data.now === "string") {
          result = worker.materialiseDirectoryDecks(data.now);
        }
        break;

      case "mergePeerDirectory":
        if (data && "bytes" in data && data.bytes instanceof Uint8Array) {
          result = worker.mergePeerDirectory(data.bytes);
        }
        break;

      case "syncWithDisk":
        if (data && typeof data === "object" && "buffer" in data) {
          worker.syncWithDisk(
            new Uint8Array(
              (data as { buffer: ArrayBuffer | number[] }).buffer as number[]
            )
          );
          result = { success: true };
        }
        break;

      default:
        throw new Error(`Unknown operation: ${type}`);
    }

    const response: DatabaseWorkerResponse = {
      id,
      success: true,
      data: result as string | number | object | undefined,
    };

    self.postMessage(response, transfer);
  } catch (error) {
    const response: DatabaseWorkerResponse = {
      id,
      success: false,
      error: (error as Error).message,
    };

    self.postMessage(response);
  }
};

/** An upsert by id that writes only the other copy's columns, so a column an older build lacks keeps its local value. */
function upsertKeepingLocalColumns(table: string, columns: readonly string[]): string {
  const placeholders = columns.map(() => "?").join(",");
  const updates = columns
    .filter((c) => c !== "id")
    .map((c) => `${c} = excluded.${c}`)
    .join(", ");
  return `INSERT INTO ${table} (${columns.join(",")}) VALUES (${placeholders})
    ON CONFLICT(id) DO UPDATE SET ${updates}`;
}
