// TEST-ONLY: in-process DB used by Jest integration tests.
// Production always uses WorkerDatabaseService via DatabaseFactory.
// Do not import this from production code — workers run on every Obsidian
// platform and the dual execution path is no longer maintained for production.
import type { DataAdapter } from "obsidian";
import { writeBinaryAtomic } from "./atomic-write";
import { BaseDatabaseService } from "./BaseDatabaseService";
import type { QueryConfig } from "./BaseDatabaseService";
import {
  buildMigrationSQL,
  CREATE_TABLES_SQL,
  CURRENT_SCHEMA_VERSION,
  ensureDirectoryTables,
  ensureAddedColumns,
  mergeCardTags,
  mergeDeckArchives,
  mergeStudyGoals,
  restoreLostProfileSwitches,
  ensureKeptReviewSums,
  FlashcardSynchronizer,
  foldDeckSpellings,
  importDpkgContent,
  materialiseDirectoryDecks,
  mergeDirectoryTables,
  remapCardIdsToDeckIndependent,
  finishLibraryCopy,
  sha256Hex,
  storeOwnPackage,
  unpackDpkg,
  yieldToUI,
} from "@decks/core";
import { materialiseChangedAnything } from "@decks/core";
import type { DpkgImportResult, HistoryLink, MaterialiseAllResult, OwnPackageInput } from "@decks/core";

// Schema version at which card IDs became deck-independent.
const DECK_INDEPENDENT_ID_VERSION = 36;
import type { Database, InitSqlJsStatic, SqlJsStatic } from "sql.js";
import type { SyncData, SyncResult, SqlJsValue } from "@decks/core";
import { getEmbeddedAssets } from "./embedded-assets";
import { isSqliteFile, type PeerDirectoryMergeResult } from "./peer-directory";

export class MainDatabaseService extends BaseDatabaseService {
  private db: Database | null = null;
  private SQL: InitSqlJsStatic | null = null;
  private sqlStatic: SqlJsStatic | null = null;
  private lastKnownModified = 0;
  private wasmBlobUrl: string | null = null;

  constructor(
    dbPath: string,
    adapter: DataAdapter,
    debugLog: (message: string, ...args: (string | number | object)[]) => void
  ) {
    super(dbPath, adapter, debugLog);
  }

  private getWasmUrl(): string | null {
    if (this.wasmBlobUrl) return this.wasmBlobUrl;

    const assets = getEmbeddedAssets();
    if (!assets?.sqlWasmBase64) return null;

    const binaryString = atob(assets.sqlWasmBase64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "application/wasm" });
    this.wasmBlobUrl = URL.createObjectURL(blob);
    return this.wasmBlobUrl;
  }

  private locateWasmFile(file: string): string {
    if (file.endsWith(".wasm")) {
      const wasmUrl = this.getWasmUrl();
      if (wasmUrl) return wasmUrl;
    }
    return file;
  }

  // In-process (test) service inits eagerly via setupTestDatabase, so it's
  // always ready by the time callers use it.
  whenReady(): Promise<void> {
    return Promise.resolve();
  }

  async initialize(): Promise<void> {
    try {
      // Load SQL.js
      if (
        typeof window !== "undefined" &&
        (window as Window & { initSqlJs?: InitSqlJsStatic }).initSqlJs
      ) {
        // Node test environment: test-setup polyfills `window`, onto which the
        // tests inject `initSqlJs`.
        this.SQL = (
          window as Window & { initSqlJs: InitSqlJsStatic }
        ).initSqlJs;
      } else {
        // For environments where SQL.js is not globally available
        const sqlJs = await import("sql.js");
        this.SQL = sqlJs.default;
      }

      // Initialize SQL.js
      if (!this.SQL) {
        throw new Error("Failed to load SQL.js");
      }
      const SQL = await this.SQL({
        locateFile: (file: string) => this.locateWasmFile(file),
      });
      this.sqlStatic = SQL;

      // Load existing database or create new one
      const buffer = await this.loadDatabaseFile();
      this.debugLog(
        `[DEBUG] Buffer exists: ${!!buffer}, SQL.Database type: ${typeof SQL.Database}`
      );
      if (buffer) {
        this.db = new SQL.Database(buffer);
        this.debugLog(
          `[DEBUG] Loaded existing database. Has exec: ${typeof this.db?.exec}`
        );

        // Update lastKnownModified
        await this.updateLastKnownModified();

        // Run migrations if needed
        await this.migrateSchemaIfNeeded();
      } else {
        this.db = new SQL.Database();
        this.debugLog(
          `[DEBUG] Created database instance. Has exec: ${typeof this.db
            ?.exec}, Constructor: ${SQL.Database?.name}`
        );
        await this.createFreshDatabase();
        this.debugLog("Created new database");
        this.lastKnownModified = 0;
      }
      ensureAddedColumns(this.db);
      ensureKeptReviewSums(this.db);
      this.foldSpellings();

      this.debugLog("MainDatabaseService initialized successfully");
    } catch (error) {
      console.error("Failed to initialize MainDatabaseService:", error);
      throw error;
    }
  }

  private async loadDatabaseFile(): Promise<Uint8Array | null> {
    try {
      if (await this.adapter.exists(this.dbPath)) {
        const data = await this.adapter.readBinary(this.dbPath);
        return new Uint8Array(data);
      }
      return null;
    } catch {
      this.debugLog("Database file doesn't exist yet, will create new one");
      return null;
    }
  }

  async save(): Promise<void> {
    if (!this.db) {
      throw new Error("Database not initialized");
    }

    try {
      // Sync with disk before saving
      await this.syncWithDisk();

      // Ensure directory exists
      const dir = this.dbPath.substring(0, this.dbPath.lastIndexOf("/"));
      if (!(await this.adapter.exists(dir))) {
        await this.adapter.mkdir(dir);
      }

      // Export database and save
      const data = this.db.export();
      await writeBinaryAtomic(
        this.adapter,
        this.dbPath,
        data.buffer.slice(0) as ArrayBuffer
      );

      // Update lastKnownModified after successful save
      await this.updateLastKnownModified();
      this.markDirty(false);

      this.debugLog("Database saved successfully");
    } catch (error) {
      console.error("Failed to save database:", error);
      throw error;
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      try {
        await this.save();
        this.db.close();
        this.db = null;
        this.debugLog("Database closed successfully");
      } catch (error) {
        console.error("Error closing database:", error);
        this.db = null; // Still null it out even if save failed
        throw error;
      }
    }
  }

  // Core SQL execution methods
  async executeSql(sql: string, params: SqlJsValue[] = []): Promise<void> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");

    const stmt = this.db.prepare(sql);
    try {
      stmt.run(params);
      this.markDirty(true);
    } finally {
      stmt.free();
    }
  }

  // Generic overload for object queries
  async querySql<T>(
    sql: string,
    params: SqlJsValue[],
    config: { asObject: true }
  ): Promise<T[]>;

  // Overload for array queries
  async querySql(
    sql: string,
    params?: SqlJsValue[],
    config?: { asObject?: false }
  ): Promise<SqlJsValue[][]>;

  // Implementation
  async querySql<T = Record<string, SqlJsValue>>(
    sql: string,
    params: SqlJsValue[] = [],
    config?: QueryConfig
  ): Promise<T[] | SqlJsValue[][]> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");

    const stmt = this.db.prepare(sql);

    try {
      stmt.bind(params);
      if (config?.asObject) {
        const results: T[] = [];
        while (stmt.step()) {
          results.push(stmt.getAsObject() as T);
        }
        return results;
      } else {
        const results: (string | number | null)[][] = [];
        while (stmt.step()) {
          results.push(stmt.get() as (string | number | null)[]);
        }
        return results;
      }
    } finally {
      stmt.free();
    }
  }

  // Database initialization and migration methods
  private async createFreshDatabase(): Promise<void> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");

    this.db.exec(CREATE_TABLES_SQL);
    this.debugLog("Fresh database created with all tables");
  }

  private async migrateSchemaIfNeeded(): Promise<void> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");

    try {
      // Check current schema version
      const versionResult = this.db.exec("PRAGMA user_version");
      this.debugLog(
        `PRAGMA user_version result: ${JSON.stringify(versionResult)}`
      );
      // Handle both empty array (new database) and result with values
      const currentVersion =
        versionResult && versionResult.length > 0 && versionResult[0].values
          ? Number(versionResult[0].values[0][0])
          : 0;

      if (currentVersion < CURRENT_SCHEMA_VERSION) {
        this.debugLog(
          `Migrating database from version ${currentVersion} to ${CURRENT_SCHEMA_VERSION}`
        );
        const reviewLogsBefore = this.getReviewLogsCount();
        // Re-point review history to deck-independent card IDs while the old IDs
        // are still present — buildMigrationSQL then drops/rebuilds flashcards.
        if (currentVersion > 0 && currentVersion < DECK_INDEPENDENT_ID_VERSION) {
          remapCardIdsToDeckIndependent(this.db);
        }
        const migrationSQL = buildMigrationSQL(this.db);
        this.db.exec(migrationSQL);
        this.debugLog(`Database migrated to version ${CURRENT_SCHEMA_VERSION}`);

        // Guard against silent review-history loss.
        const dropped = reviewLogsBefore - this.getReviewLogsCount();
        if (dropped > 0) {
          this.migrationNotice = `Database upgraded, but ${dropped} review log ${
            dropped === 1 ? "entry" : "entries"
          } could not be migrated and were skipped.`;
        }
      }
    } catch (error) {
      console.error("Schema migration failed:", error);
      // Do NOT drop tables or recreate a fresh database — that is what destroyed
      // review history before. Roll back the partial migration and leave the
      // user's existing data untouched so they can restore/upgrade.
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Transaction may not be open
      }
      this.migrationNotice =
        "Database migration failed. Your existing data was left untouched — no cards or review history were deleted. Please update the plugin or restore a recent backup.";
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

  // BACKUP OPERATIONS - Abstract method implementations
  async exportDatabaseToBuffer(): Promise<Uint8Array> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");
    return this.db.export();
  }

  async createBackupDatabaseInstance(
    backupData: Uint8Array
  ): Promise<Database> {
    if (!this.SQL) throw new Error("SQL.js not initialized");

    const SQL = await this.SQL({
      locateFile: (file: string) => {
        if (file.endsWith(".wasm")) {
          return `https://sql.js.org/dist/${file}`;
        }
        return file;
      },
    });

    return new SQL.Database(backupData);
  }

  async queryBackupDatabase(
    backupDb: Database,
    sql: string
  ): Promise<SqlJsValue[][]> {
    await yieldToUI();
    const result = backupDb.exec(sql);
    if (result.length === 0) return [];

    // Convert SQL.js result format to array of row arrays
    const resultData = result[0];
    return (resultData.values || []);
  }

  async closeBackupDatabaseInstance(backupDb: Database): Promise<void> {
    await yieldToUI();
    backupDb.close();
  }

  private async updateLastKnownModified(): Promise<void> {
    try {
      if (await this.adapter.exists(this.dbPath)) {
        const stat = await this.adapter.stat(this.dbPath);
        if (stat) {
          this.lastKnownModified = stat.mtime;
        }
      }
    } catch (error) {
      this.debugLog("Failed to update lastKnownModified:", error);
    }
  }

  async syncWithDisk(): Promise<void> {
    if (!this.db) {
      throw new Error("Database not initialized");
    }

    try {
      // Check if file exists on disk
      if (!(await this.adapter.exists(this.dbPath))) {
        this.debugLog("No file on disk to sync with");
        return;
      }

      // Check if file is newer than our last known version
      const stat = await this.adapter.stat(this.dbPath);
      if (!stat || stat.mtime <= this.lastKnownModified) {
        this.debugLog("Disk file is not newer, no sync needed");
        return;
      }

      this.debugLog(
        `Syncing with newer disk file (${stat.mtime} > ${this.lastKnownModified})`
      );

      // Read the disk file
      const diskData = await this.adapter.readBinary(this.dbPath);
      const diskBuffer = new Uint8Array(diskData);

      // Create temporary file path for mounting
      const tempPath = `/tmp_remote_${Date.now()}.db`;

      // Mount the disk database as a temporary file in sql.js filesystem
      this.db.exec(`SELECT 1`); // Ensure database is active
      const FS =
        (
          this.db as Database & {
            FS?: {
              createDataFile?: (
                parent: string,
                name: string,
                data: Uint8Array,
                canRead: boolean,
                canWrite: boolean,
                canOwn: boolean
              ) => void;
              unlink?: (path: string) => void;
            };
          }
        ).FS ||
        (
          window as Window & {
            FS?: {
              createDataFile?: (
                parent: string,
                name: string,
                data: Uint8Array,
                canRead: boolean,
                canWrite: boolean,
                canOwn: boolean
              ) => void;
              unlink?: (path: string) => void;
            };
          }
        ).FS;

      if (FS?.createDataFile) {
        // Create the temporary file in the virtual filesystem
        FS.createDataFile(
          "/",
          tempPath.substring(1),
          diskBuffer,
          true,
          true,
          true
        );

        try {
          // Attach the remote database
          this.db.exec(`ATTACH DATABASE '${tempPath}' AS remote`);

          // Begin transaction for atomic merge
          this.db.exec("BEGIN TRANSACTION");

          try {
            // Merge Review Sessions (INSERT OR IGNORE - never overwrite)
            this.db.exec(`
              INSERT OR IGNORE INTO review_sessions
              SELECT * FROM remote.review_sessions
            `);

            // Merge Review Logs (INSERT OR IGNORE - never overwrite)
            this.db.exec(`
              INSERT OR IGNORE INTO review_logs
              SELECT * FROM remote.review_logs
            `);

            // Merge Decks (REPLACE only if remote.modified > main.modified).
            // last_synced_mtime is local-per-device (each device sees its own
            // wall-clock mtime when iCloud delivers the markdown). Preserve
            // local's value for matched rows; default 0 for newly-inserted
            // rows so the next refresh re-parses them.
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO decks (id, name, filepath, tag, last_reviewed, profile_id, created, modified, last_synced_mtime, file_tags)
                SELECT remote.id, remote.name, remote.filepath, remote.tag, remote.last_reviewed, remote.profile_id, remote.created, remote.modified,
                       COALESCE(main.last_synced_mtime, 0), remote.file_tags
                FROM remote.decks
                LEFT JOIN decks AS main ON remote.id = main.id
                WHERE main.id IS NULL OR remote.modified > main.modified
              `);
            } catch {
              // Remote schema predates last_synced_mtime or file_tags on remote.decks.
              // Fall back to the legacy whole-row copy; the local column keeps its
              // default 0 for fresh rows and we accept temporary correctness loss
              // until both devices migrate.
              this.db.exec(`
                INSERT OR REPLACE INTO decks (id, name, filepath, tag, last_reviewed, profile_id, created, modified)
                SELECT remote.id, remote.name, remote.filepath, remote.tag, remote.last_reviewed, remote.profile_id, remote.created, remote.modified
                FROM remote.decks
                LEFT JOIN decks AS main ON remote.id = main.id
                WHERE main.id IS NULL OR remote.modified > main.modified
              `);
            }

            // Merge Flashcards (REPLACE only if remote.modified > main.modified).
            // Explicit column list matching the worker merge: suspended_at and
            // buried_until are excluded (REPLACE resets them to NULL) and
            // re-mirrored from card_state_overlays below.
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO flashcards
                (id, deck_id, front, back, type, source_file, content_hash, breadcrumb, notes,
                 cloze_text, cloze_order, source_node_id, edge_id, hint,
                 state, due_date, interval, repetitions, difficulty, stability, lapses,
                 last_reviewed, created, modified, tags, template_row, anchor)
                SELECT r.id, r.deck_id, r.front, r.back, r.type, r.source_file, r.content_hash,
                  r.breadcrumb, r.notes, r.cloze_text, r.cloze_order, r.source_node_id, r.edge_id, r.hint,
                  r.state, r.due_date, r.interval, r.repetitions, r.difficulty, r.stability, r.lapses,
                  r.last_reviewed, r.created, r.modified, r.tags, r.template_row, r.anchor
                FROM remote.flashcards r
                LEFT JOIN flashcards AS main ON r.id = main.id
                WHERE main.id IS NULL OR r.modified > main.modified
              `);
            } catch {
              // Remote DB has different schema (e.g., missing notes column) - use explicit columns
              this.db.exec(`
                INSERT OR REPLACE INTO flashcards
                (id, deck_id, front, back, type, source_file, content_hash, breadcrumb, notes,
                 state, due_date, interval, repetitions, difficulty, stability, lapses,
                 last_reviewed, created, modified)
                SELECT r.id, r.deck_id, r.front, r.back, r.type, r.source_file, r.content_hash,
                  COALESCE(r.breadcrumb, ''), '',
                  r.state, r.due_date, r.interval, r.repetitions, r.difficulty, r.stability, r.lapses,
                  r.last_reviewed, r.created, r.modified
                FROM remote.flashcards r
                LEFT JOIN flashcards AS main ON r.id = main.id
                WHERE main.id IS NULL OR r.modified > main.modified
              `);
            }

            // Merge durable suspend/bury state (newer wins), then re-mirror
            // onto the flashcards cache columns — required after the REPLACE
            // above reset them to NULL for replaced rows.
            try {
              this.db.exec(`
                INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
                SELECT r.flashcard_id, r.suspended_at, r.buried_until, r.modified
                FROM remote.card_state_overlays r
                WHERE true
                ON CONFLICT(flashcard_id) DO UPDATE SET
                  suspended_at = excluded.suspended_at,
                  buried_until = excluded.buried_until,
                  modified = excluded.modified
                WHERE excluded.modified > card_state_overlays.modified
              `);
            } catch {
              this.debugLog("Remote DB has no card_state_overlays table, skipping");
            }
            this.db.exec(`
              UPDATE flashcards SET
                suspended_at = (SELECT o.suspended_at FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id),
                buried_until = (SELECT o.buried_until FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id)
              WHERE id IN (SELECT flashcard_id FROM card_state_overlays)
            `);

            try {
              this.db.exec(`
                INSERT INTO deck_archives (deck_id, archived_at, modified)
                SELECT r.deck_id, r.archived_at, r.modified FROM remote.deck_archives r WHERE true
                ON CONFLICT(deck_id) DO UPDATE SET archived_at = excluded.archived_at, modified = excluded.modified
                WHERE excluded.modified > deck_archives.modified
              `);
            } catch {
              this.debugLog("Remote DB has no deck_archives table, skipping");
            }

            try {
              this.db.exec(`
                INSERT INTO study_goals (scope, target_date, study_days, minutes, cards, modified)
                SELECT r.scope, r.target_date, r.study_days, r.minutes, r.cards, r.modified FROM remote.study_goals r WHERE true
                ON CONFLICT(scope) DO UPDATE SET target_date = excluded.target_date, study_days = excluded.study_days,
                  minutes = excluded.minutes, cards = excluded.cards, modified = excluded.modified
                WHERE excluded.modified > study_goals.modified
              `);
            } catch {
              this.debugLog("Remote DB has no study_goals table, skipping");
            }

            try {
              this.db.exec(`
                INSERT INTO card_tags (flashcard_id, tag, present, modified)
                SELECT r.flashcard_id, r.tag, r.present, r.modified FROM remote.card_tags r WHERE true
                ON CONFLICT(flashcard_id, tag) DO UPDATE SET present = excluded.present, modified = excluded.modified
                WHERE excluded.modified > card_tags.modified
              `);
            } catch {
              this.debugLog("Remote DB has no card_tags table, skipping");
            }

            // Merge Profiles by effective timestamp COALESCE(deleted_at, modified)
            // so a soft-delete on one device propagates to the other.
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO deckprofiles
                SELECT remote.* FROM remote.deckprofiles
                LEFT JOIN deckprofiles AS main ON remote.id = main.id
                WHERE (main.id IS NULL
                   OR COALESCE(remote.deleted_at, remote.modified) > COALESCE(main.deleted_at, main.modified))
                  AND remote.id NOT LIKE 'profile_dir_%'
              `);
            } catch {
              // Pre-v17 remote DB lacks deleted_at and/or learning_steps. Fall back
              // to explicit columns and plain-modified comparison (no tombstones
              // to propagate in either direction here).
              try {
                this.db.exec(`
                  INSERT OR REPLACE INTO deckprofiles
                  (id, name, has_new_cards_limit_enabled, new_cards_per_day,
                   has_review_cards_limit_enabled, review_cards_per_day,
                   header_level, review_order, learning_steps, relearning_steps,
                   fsrs_request_retention, fsrs_profile, is_default, created, modified)
                  SELECT r.id, r.name, r.has_new_cards_limit_enabled, r.new_cards_per_day,
                    r.has_review_cards_limit_enabled, r.review_cards_per_day,
                    r.header_level, r.review_order, '1m', '10m',
                    r.fsrs_request_retention, r.fsrs_profile, r.is_default, r.created, r.modified
                  FROM remote.deckprofiles r
                  LEFT JOIN deckprofiles AS main ON r.id = main.id
                  WHERE main.id IS NULL OR r.modified > COALESCE(main.deleted_at, main.modified)
                `);
              } catch {
                this.debugLog("Remote DB has no deckprofiles table, skipping");
              }
            }

            // The same rule as restoreLostProfileSwitches, against the attached copy.
            for (const column of ["group_daily_limits", "bury_related_cards"]) {
              try {
                this.db.exec(`
                  UPDATE deckprofiles SET ${column} = 1
                  WHERE ${column} = 0 AND deleted_at IS NULL AND id NOT LIKE 'profile_dir_%' AND EXISTS (
                    SELECT 1 FROM remote.deckprofiles r
                    WHERE r.id = deckprofiles.id AND r.modified = deckprofiles.modified
                      AND r.deleted_at IS NULL AND r.${column} = 1)
                `);
              } catch {
                this.debugLog(`Remote DB has no ${column} column, skipping`);
              }
            }

            // Merge Profile Tag Mappings (INSERT OR IGNORE - first mapping wins)
            try {
              this.db.exec(`
                INSERT OR IGNORE INTO profile_tag_mappings
                SELECT * FROM remote.profile_tag_mappings
              `);
            } catch {
              this.debugLog("Remote DB has no profile_tag_mappings table, skipping");
            }

            // Merge anchor bindings (append-only; first writer wins per key)
            try {
              this.db.exec(`
                INSERT OR IGNORE INTO anchor_bindings
                SELECT * FROM remote.anchor_bindings
              `);
            } catch {
              this.debugLog("Remote DB has no anchor_bindings table, skipping");
            }

            // Merge Custom Decks by effective timestamp COALESCE(deleted_at, modified).
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO custom_decks
                SELECT remote.* FROM remote.custom_decks
                LEFT JOIN custom_decks AS main ON remote.id = main.id
                WHERE main.id IS NULL
                   OR COALESCE(remote.deleted_at, remote.modified) > COALESCE(main.deleted_at, main.modified)
              `);
            } catch {
              this.debugLog("Remote DB has no custom_decks table, skipping");
            }

            // Merge Custom Deck Cards — append-only, but never resurrect a pair
            // whose local tombstone is at least as new as the incoming row.
            try {
              this.db.exec(`
                INSERT OR IGNORE INTO custom_deck_cards
                SELECT r.* FROM remote.custom_deck_cards AS r
                WHERE NOT EXISTS (
                  SELECT 1 FROM custom_deck_card_tombstones t
                  WHERE t.custom_deck_id = r.custom_deck_id
                    AND t.flashcard_id = r.flashcard_id
                    AND t.removed_at_hlc >= r.created
                )
              `);
            } catch {
              this.debugLog("Remote DB has no custom_deck_cards table, skipping");
            }

            // Merge trained weight sets by effective timestamp COALESCE(deleted_at, modified).
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO fsrs_weight_sets
                SELECT remote.* FROM remote.fsrs_weight_sets
                LEFT JOIN fsrs_weight_sets AS main ON remote.id = main.id
                WHERE main.id IS NULL
                   OR COALESCE(remote.deleted_at, remote.modified) > COALESCE(main.deleted_at, main.modified)
              `);
            } catch {
              this.debugLog("Remote DB has no fsrs_weight_sets table, skipping");
            }

            // Merge cram (drill) state — mutable, newer-wins by modified.
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO cram_sessions
                SELECT remote.* FROM remote.cram_sessions
                LEFT JOIN cram_sessions AS main ON remote.id = main.id
                WHERE main.id IS NULL OR remote.modified > main.modified
              `);
              this.db.exec(`
                INSERT OR REPLACE INTO cram_cards
                SELECT remote.* FROM remote.cram_cards
                LEFT JOIN cram_cards AS main ON remote.id = main.id
                WHERE main.id IS NULL OR remote.modified > main.modified
              `);
            } catch {
              this.debugLog("Remote DB has no cram tables, skipping");
            }

            // Merge exam attempts (append-only, immutable once ended — union by id)
            try {
              this.db.exec(`
                INSERT OR IGNORE INTO exam_sessions
                SELECT * FROM remote.exam_sessions
              `);
              this.db.exec(`
                INSERT OR IGNORE INTO exam_answers
                SELECT * FROM remote.exam_answers
              `);
            } catch {
              this.debugLog("Remote DB has no exam tables, skipping");
            }

            // AI workbench: a pile started on one device is triaged on another.
            try {
              this.db.exec(`
                INSERT OR REPLACE INTO ai_sessions
                SELECT remote.* FROM remote.ai_sessions
                LEFT JOIN ai_sessions AS main ON remote.id = main.id
                WHERE main.id IS NULL OR remote.modified > main.modified
              `);
              // `saved` is terminal: a remote row still reading `proposed`
              // must not win.
              this.db.exec(`
                INSERT OR REPLACE INTO ai_staged_cards
                SELECT remote.* FROM remote.ai_staged_cards
                LEFT JOIN ai_staged_cards AS main ON remote.id = main.id
                WHERE (main.id IS NULL OR remote.modified > main.modified)
                  AND NOT (main.status = 'saved' AND remote.status <> 'saved')
              `);
              // The ledger is a cache of what a source contains, so either
              // device's copy is equally right and first writer wins.
              this.db.exec(`
                INSERT OR IGNORE INTO ai_source_concepts
                SELECT * FROM remote.ai_source_concepts
              `);
              this.db.exec(`
                INSERT OR IGNORE INTO ai_source_extractions
                SELECT * FROM remote.ai_source_extractions
              `);
            } catch {
              this.debugLog("Remote DB has no AI workbench tables, skipping");
            }

            // Commit the transaction
            this.db.exec("COMMIT");
            this.debugLog("Successfully merged data from disk");
          } catch (error) {
            // Rollback on error
            this.db.exec("ROLLBACK");
            throw error;
          }

          // Detach the remote database
          this.db.exec("DETACH DATABASE remote");
        } finally {
          // Clean up the temporary file
          if (FS?.unlink) {
            try {
              FS.unlink(tempPath);
            } catch (cleanupError) {
              this.debugLog("Failed to cleanup temp file:", cleanupError);
            }
          }
        }
      } else {
        // Fallback: Create a new database instance for merging
        if (!this.SQL) throw new Error("SQL.js not initialized");
        const SQL = await this.SQL({
          locateFile: (file: string) => {
            if (file.endsWith(".wasm")) {
              return `https://sql.js.org/dist/${file}`;
            }
            return file;
          },
        });

        const remoteDb = new SQL.Database(diskBuffer);

        try {
          // Begin transaction for atomic merge
          this.db.exec("BEGIN TRANSACTION");

          try {
            // Get data from remote database
            const remoteSessions = remoteDb.exec(
              "SELECT * FROM review_sessions"
            );
            const remoteLogs = remoteDb.exec("SELECT * FROM review_logs");
            const remoteDecks = remoteDb.exec("SELECT * FROM decks");
            const remoteFlashcards = remoteDb.exec("SELECT * FROM flashcards");

            // Merge sessions (INSERT OR IGNORE)
            if (remoteSessions.length > 0) {
              const sessionData = remoteSessions[0];
              const sessionStmt = this.db.prepare(`
                INSERT OR IGNORE INTO review_sessions (${sessionData.columns.join(",")})
                VALUES (${sessionData.columns.map(() => "?").join(",")})
              `);

              for (const row of sessionData.values) {
                sessionStmt.run(row);
              }
              sessionStmt.free();
            }

            // Merge logs (INSERT OR IGNORE)
            if (remoteLogs.length > 0) {
              const logData = remoteLogs[0];
              const logStmt = this.db.prepare(`
                INSERT OR IGNORE INTO review_logs (${logData.columns.join(",")})
                VALUES (${logData.columns.map(() => "?").join(",")})
              `);

              for (const row of logData.values) {
                logStmt.run(row);
              }
              logStmt.free();
            }

            // Merge decks (conditional replace). last_synced_mtime is
            // local-per-device; preserve the local value across INSERT OR
            // REPLACE by reading it first and rewriting the row before insert.
            if (remoteDecks.length > 0) {
              const deckData = remoteDecks[0];
              const modifiedIndex = deckData.columns.indexOf("modified");
              const localMtimeIndex = deckData.columns.indexOf("last_synced_mtime");

              for (const row of deckData.values) {
                const deckId = row[0]; // Assuming id is first column
                const remoteModified = row[modifiedIndex];

                const existingDeck = this.db.exec(
                  `SELECT modified, last_synced_mtime FROM decks WHERE id = ?`,
                  [deckId]
                );
                const localRow = existingDeck[0]?.values?.[0];
                const shouldReplace =
                  !localRow || (localRow[0] || 0) < (remoteModified || 0);

                if (shouldReplace) {
                  // Preserve local mtime (or 0 for brand-new rows).
                  if (localMtimeIndex >= 0) {
                    const localMtime = localRow ? (localRow[1] as number) || 0 : 0;
                    row[localMtimeIndex] = localMtime;
                  }
                  const deckStmt = this.db.prepare(`
                    INSERT OR REPLACE INTO decks (${deckData.columns.join(",")})
                    VALUES (${deckData.columns.map(() => "?").join(",")})
                  `);
                  deckStmt.run(row);
                  deckStmt.free();
                }
              }
            }

            // Merge flashcards (conditional replace). suspended_at and
            // buried_until are excluded like in the worker merge and
            // re-mirrored from card_state_overlays below.
            if (remoteFlashcards.length > 0) {
              const cardData = remoteFlashcards[0];
              const modifiedIndex = cardData.columns.indexOf("modified");
              const skipCols = new Set(["suspended_at", "buried_until"]);
              const colIndexes: number[] = [];
              const mergeColumns: string[] = [];
              for (let i = 0; i < cardData.columns.length; i++) {
                if (skipCols.has(cardData.columns[i])) continue;
                colIndexes.push(i);
                mergeColumns.push(cardData.columns[i]);
              }
              const hasNotesColumn = mergeColumns.includes("notes");
              const stateIndex = mergeColumns.indexOf("state");
              const columnList = hasNotesColumn
                ? mergeColumns.join(",")
                : [...mergeColumns.slice(0, stateIndex), "notes", ...mergeColumns.slice(stateIndex)].join(",");
              const placeholders = hasNotesColumn
                ? mergeColumns.map(() => "?").join(",")
                : [...mergeColumns.slice(0, stateIndex).map(() => "?"), "?", ...mergeColumns.slice(stateIndex).map(() => "?")].join(",");

              for (const row of cardData.values) {
                const cardId = row[0]; // Assuming id is first column
                const remoteModified = row[modifiedIndex];

                const existingCard = this.db.exec(
                  `SELECT modified FROM flashcards WHERE id = ?`,
                  [cardId]
                );
                const shouldReplace =
                  !existingCard.length ||
                  (existingCard[0]?.values?.[0]?.[0] || 0) <
                    (remoteModified || 0);

                if (shouldReplace) {
                  const projected = colIndexes.map((i) => row[i]);
                  const rowValues = hasNotesColumn
                    ? projected
                    : [...projected.slice(0, stateIndex), "", ...projected.slice(stateIndex)];
                  const cardStmt = this.db.prepare(`
                    INSERT OR REPLACE INTO flashcards (${columnList})
                    VALUES (${placeholders})
                  `);
                  cardStmt.run(rowValues);
                  cardStmt.free();
                }
              }
            }

            // Merge durable suspend/bury state (newer wins), then re-mirror
            // onto the flashcards cache columns.
            try {
              const remoteOverlays = remoteDb.exec(
                "SELECT flashcard_id, suspended_at, buried_until, modified FROM card_state_overlays"
              );
              if (remoteOverlays.length > 0) {
                const overlayStmt = this.db.prepare(`
                  INSERT INTO card_state_overlays (flashcard_id, suspended_at, buried_until, modified)
                  VALUES (?, ?, ?, ?)
                  ON CONFLICT(flashcard_id) DO UPDATE SET
                    suspended_at = excluded.suspended_at,
                    buried_until = excluded.buried_until,
                    modified = excluded.modified
                  WHERE excluded.modified > card_state_overlays.modified
                `);
                for (const row of remoteOverlays[0].values) {
                  overlayStmt.run(row);
                }
                overlayStmt.free();
              }
            } catch {
              this.debugLog("Remote DB has no card_state_overlays table, skipping");
            }
            this.db.exec(`
              UPDATE flashcards SET
                suspended_at = (SELECT o.suspended_at FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id),
                buried_until = (SELECT o.buried_until FROM card_state_overlays o WHERE o.flashcard_id = flashcards.id)
              WHERE id IN (SELECT flashcard_id FROM card_state_overlays)
            `);

            mergeDeckArchives(this.db, remoteDb);
            mergeStudyGoals(this.db, remoteDb);
            mergeCardTags(this.db, remoteDb);

            // Merge profiles by effective timestamp COALESCE(deleted_at, modified).
            try {
              const remoteProfiles = remoteDb.exec("SELECT * FROM deckprofiles");
              if (remoteProfiles.length > 0) {
                const profileData = remoteProfiles[0];
                const modifiedIndex = profileData.columns.indexOf("modified");
                const deletedIndex = profileData.columns.indexOf("deleted_at");

                for (const row of profileData.values) {
                  const profileId = row[0];
                  const remoteModified = row[modifiedIndex] as string;
                  const remoteDeleted = deletedIndex >= 0 ? (row[deletedIndex] as string | null) : null;
                  const remoteEffective = remoteDeleted || remoteModified;

                  const existingProfile = this.db.exec(
                    `SELECT COALESCE(deleted_at, modified) FROM deckprofiles WHERE id = ?`,
                    [profileId]
                  );
                  const localEffective = existingProfile.length
                    ? (existingProfile[0]?.values?.[0]?.[0] as string | null)
                    : null;
                  const shouldReplace = !localEffective || remoteEffective > localEffective;

                  if (shouldReplace) {
                    const profileStmt = this.db.prepare(`
                      INSERT OR REPLACE INTO deckprofiles (${profileData.columns.join(",")})
                      VALUES (${profileData.columns.map(() => "?").join(",")})
                    `);
                    profileStmt.run(row);
                    profileStmt.free();
                  }
                }
              }
            } catch {
              this.debugLog("Remote DB has no deckprofiles table, skipping");
            }

            restoreLostProfileSwitches(this.db, remoteDb);

            // Merge profile tag mappings (INSERT OR IGNORE)
            try {
              const remoteMappings = remoteDb.exec("SELECT * FROM profile_tag_mappings");
              if (remoteMappings.length > 0) {
                const mappingData = remoteMappings[0];
                const placeholders = mappingData.columns.map(() => "?").join(",");
                const stmt = this.db.prepare(
                  `INSERT OR IGNORE INTO profile_tag_mappings VALUES (${placeholders})`
                );
                for (const row of mappingData.values) {
                  stmt.run(row);
                }
                stmt.free();
              }
            } catch {
              this.debugLog("Remote DB has no profile_tag_mappings table, skipping");
            }

            // Merge anchor bindings (append-only; first writer wins per key)
            try {
              const remoteBindings = remoteDb.exec("SELECT * FROM anchor_bindings");
              if (remoteBindings.length > 0) {
                const bindingData = remoteBindings[0];
                const placeholders = bindingData.columns.map(() => "?").join(",");
                const stmt = this.db.prepare(
                  `INSERT OR IGNORE INTO anchor_bindings VALUES (${placeholders})`
                );
                for (const row of bindingData.values) {
                  stmt.run(row);
                }
                stmt.free();
              }
            } catch {
              this.debugLog("Remote DB has no anchor_bindings table, skipping");
            }

            // Merge custom decks by effective timestamp COALESCE(deleted_at, modified).
            try {
              const remoteCustomDecks = remoteDb.exec("SELECT * FROM custom_decks");
              if (remoteCustomDecks.length > 0) {
                const customDeckData = remoteCustomDecks[0];
                const modifiedIndex = customDeckData.columns.indexOf("modified");
                const deletedIndex = customDeckData.columns.indexOf("deleted_at");

                for (const row of customDeckData.values) {
                  const deckId = row[0];
                  const remoteModified = row[modifiedIndex] as string;
                  const remoteDeleted = deletedIndex >= 0 ? (row[deletedIndex] as string | null) : null;
                  const remoteEffective = remoteDeleted || remoteModified;

                  const existingDeck = this.db.exec(
                    `SELECT COALESCE(deleted_at, modified) FROM custom_decks WHERE id = ?`,
                    [deckId]
                  );
                  const localEffective = existingDeck.length
                    ? (existingDeck[0]?.values?.[0]?.[0] as string | null)
                    : null;
                  const shouldReplace = !localEffective || remoteEffective > localEffective;

                  if (shouldReplace) {
                    const deckStmt = this.db.prepare(`
                      INSERT OR REPLACE INTO custom_decks (${customDeckData.columns.join(",")})
                      VALUES (${customDeckData.columns.map(() => "?").join(",")})
                    `);
                    deckStmt.run(row);
                    deckStmt.free();
                  }
                }
              }
            } catch {
              this.debugLog("Remote DB has no custom_decks table, skipping");
            }

            // Merge custom deck cards — append-only, but never resurrect a pair
            // whose local tombstone is at least as new as the incoming row.
            try {
              const remoteCustomCards = remoteDb.exec("SELECT * FROM custom_deck_cards");
              if (remoteCustomCards.length > 0) {
                const cardData = remoteCustomCards[0];
                const deckIdx = cardData.columns.indexOf("custom_deck_id");
                const cardIdx = cardData.columns.indexOf("flashcard_id");
                const createdIdx = cardData.columns.indexOf("created");
                const placeholders = cardData.columns.map(() => "?").join(",");
                const stmt = this.db.prepare(
                  `INSERT OR IGNORE INTO custom_deck_cards VALUES (${placeholders})`
                );
                for (const row of cardData.values) {
                  const deckId = row[deckIdx] as string;
                  const cardId = row[cardIdx] as string;
                  const created = row[createdIdx] as string;
                  const tomb = this.db.exec(
                    "SELECT removed_at_hlc FROM custom_deck_card_tombstones WHERE custom_deck_id = ? AND flashcard_id = ?",
                    [deckId, cardId]
                  );
                  const removedAt = tomb.length ? (tomb[0].values[0][0] as string) : null;
                  if (removedAt && removedAt >= created) continue;
                  stmt.run(row);
                }
                stmt.free();
              }
            } catch {
              this.debugLog("Remote DB has no custom_deck_cards table, skipping");
            }

            // Merge trained weight sets by effective timestamp COALESCE(deleted_at, modified).
            try {
              const remoteWeightSets = remoteDb.exec("SELECT * FROM fsrs_weight_sets");
              if (remoteWeightSets.length > 0) {
                const wsData = remoteWeightSets[0];
                const idIdx = wsData.columns.indexOf("id");
                const modIdx = wsData.columns.indexOf("modified");
                const delIdx = wsData.columns.indexOf("deleted_at");
                for (const row of wsData.values) {
                  const id = row[idIdx] as string;
                  const remoteModified = row[modIdx] as string;
                  const remoteDeleted =
                    delIdx >= 0 ? (row[delIdx] as string | null) : null;
                  const remoteEffective = remoteDeleted || remoteModified;

                  const existing = this.db.exec(
                    `SELECT COALESCE(deleted_at, modified) FROM fsrs_weight_sets WHERE id = ?`,
                    [id]
                  );
                  const localEffective = existing.length
                    ? (existing[0]?.values?.[0]?.[0] as string | null)
                    : null;
                  if (!localEffective || remoteEffective > localEffective) {
                    const stmt = this.db.prepare(`
                      INSERT OR REPLACE INTO fsrs_weight_sets (${wsData.columns.join(",")})
                      VALUES (${wsData.columns.map(() => "?").join(",")})
                    `);
                    stmt.run(row);
                    stmt.free();
                  }
                }
              }
            } catch {
              this.debugLog("Remote DB has no fsrs_weight_sets table, skipping");
            }

            // Merge cram (drill) state — mutable, newer-wins by modified.
            for (const cramTable of ["cram_sessions", "cram_cards"]) {
              try {
                const remoteRows = remoteDb.exec(`SELECT * FROM ${cramTable}`);
                if (remoteRows.length > 0) {
                  const data = remoteRows[0];
                  const idIdx = data.columns.indexOf("id");
                  const modIdx = data.columns.indexOf("modified");
                  const stmt = this.db.prepare(
                    `INSERT OR REPLACE INTO ${cramTable} (${data.columns.join(",")})
                     VALUES (${data.columns.map(() => "?").join(",")})`
                  );
                  for (const row of data.values) {
                    const id = row[idIdx] as string;
                    const remoteModified = row[modIdx] as string;
                    const existing = this.db.exec(
                      `SELECT modified FROM ${cramTable} WHERE id = ?`,
                      [id]
                    );
                    const localModified = existing.length
                      ? (existing[0]?.values?.[0]?.[0] as string | null)
                      : null;
                    if (!localModified || remoteModified > localModified) {
                      stmt.run(row);
                    }
                  }
                  stmt.free();
                }
              } catch {
                this.debugLog(`Remote DB has no ${cramTable} table, skipping`);
              }
            }

            // Merge exam attempts (append-only, immutable — union by id).
            for (const examTable of ["exam_sessions", "exam_answers"]) {
              try {
                const remoteRows = remoteDb.exec(`SELECT * FROM ${examTable}`);
                if (remoteRows.length > 0) {
                  const data = remoteRows[0];
                  const stmt = this.db.prepare(
                    `INSERT OR IGNORE INTO ${examTable} (${data.columns.join(",")})
                     VALUES (${data.columns.map(() => "?").join(",")})`
                  );
                  for (const row of data.values) {
                    stmt.run(row);
                  }
                  stmt.free();
                }
              } catch {
                this.debugLog(`Remote DB has no ${examTable} table, skipping`);
              }
            }

            // AI workbench: newer-wins by modified, except that `saved` is
            // terminal.
            for (const aiTable of ["ai_sessions", "ai_staged_cards"]) {
              try {
                const remoteRows = remoteDb.exec(`SELECT * FROM ${aiTable}`);
                if (remoteRows.length > 0) {
                  const data = remoteRows[0];
                  const idIndex = data.columns.indexOf("id");
                  const modIndex = data.columns.indexOf("modified");
                  const statusIndex = data.columns.indexOf("status");
                  const stmt = this.db.prepare(
                    `INSERT OR REPLACE INTO ${aiTable} (${data.columns.join(",")})
                     VALUES (${data.columns.map(() => "?").join(",")})`
                  );
                  for (const row of data.values) {
                    const id = row[idIndex] as string;
                    const remoteModified = row[modIndex] as string;
                    const existing = this.db.exec(
                      statusIndex >= 0
                        ? `SELECT modified, status FROM ${aiTable} WHERE id = ?`
                        : `SELECT modified FROM ${aiTable} WHERE id = ?`,
                      [id]
                    );
                    if (!existing.length) {
                      stmt.run(row);
                      continue;
                    }
                    const localModified = existing[0]?.values?.[0]?.[0] as
                      | string
                      | null;
                    if (statusIndex >= 0) {
                      const localStatus = existing[0]?.values?.[0]?.[1] as
                        | string
                        | null;
                      const remoteStatus = row[statusIndex] as string;
                      if (localStatus === "saved" && remoteStatus !== "saved") {
                        continue;
                      }
                    }
                    if (!localModified || remoteModified > localModified) {
                      stmt.run(row);
                    }
                  }
                  stmt.free();
                }
              } catch {
                this.debugLog(`Remote DB has no ${aiTable} table, skipping`);
              }
            }

            for (const table of ["ai_source_concepts", "ai_source_extractions"]) {
              try {
                const remoteRows = remoteDb.exec(`SELECT * FROM ${table}`);
                if (remoteRows.length > 0) {
                  const data = remoteRows[0];
                  const stmt = this.db.prepare(
                    `INSERT OR IGNORE INTO ${table} (${data.columns.join(",")})
                     VALUES (${data.columns.map(() => "?").join(",")})`
                  );
                  for (const row of data.values) stmt.run(row);
                  stmt.free();
                }
              } catch {
                this.debugLog(`Remote DB has no ${table} table, skipping`);
              }
            }

            // Commit the transaction
            this.db.exec("COMMIT");
            this.debugLog(
              "Successfully merged data from disk using fallback method"
            );
          } catch (error) {
            // Rollback on error
            this.db.exec("ROLLBACK");
            throw error;
          }
        } finally {
          remoteDb.close();
        }
      }

      this.mergeDirectoryFrom(diskBuffer);
      this.foldSpellings();

      // Update our lastKnownModified to the disk file's timestamp
      if (stat) {
        this.lastKnownModified = stat.mtime;
      }
    } catch (error) {
      console.error("Failed to sync with disk:", error);
      throw error;
    }
  }

  // A failure leaves the decks for the next run.
  private foldSpellings(): void {
    if (!this.db) return;
    try {
      foldDeckSpellings(this.db);
    } catch (error) {
      this.debugLog("Deck paths not normalized:", error);
    }
  }

  private mergeDirectoryFrom(diskBuffer: Uint8Array): void {
    if (!this.db || !this.sqlStatic) return;
    const remoteDb = new this.sqlStatic.Database(diskBuffer);
    try {
      mergeDirectoryTables(this.db, remoteDb);
      materialiseDirectoryDecks(this.db, new Date().toISOString());
    } finally {
      remoteDb.close();
    }
  }

  /** Take the directory decks of another database file, such as the DecksMD app's. */
  mergePeerDirectory(bytes: Uint8Array): Promise<PeerDirectoryMergeResult> {
    const db = this.db;
    const SQL = this.sqlStatic;
    if (!db || !SQL) return Promise.reject(new Error("Database not initialized"));
    if (!isSqliteFile(bytes)) return Promise.resolve({ merged: false, changed: false });
    let remoteDb: Database;
    try {
      remoteDb = new SQL.Database(bytes);
    } catch {
      return Promise.resolve({ merged: false, changed: false });
    }
    db.exec("SAVEPOINT directory_merge");
    try {
      const taken = mergeDirectoryTables(db, remoteDb);
      const result = materialiseDirectoryDecks(db, new Date().toISOString());
      db.exec("RELEASE directory_merge");
      const changed = taken.length > 0 || materialiseChangedAnything(result);
      if (changed) this.markDirty(true);
      return Promise.resolve({ merged: true, changed });
    } catch {
      db.exec("ROLLBACK TO directory_merge");
      db.exec("RELEASE directory_merge");
      return Promise.resolve({ merged: false, changed: false });
    } finally {
      remoteDb.close();
    }
  }

  async importDirectoryPackage(bytes: Uint8Array): Promise<DpkgImportResult> {
    const db = this.db;
    const SQL = this.sqlStatic;
    if (!db || !SQL) throw new Error("Database not initialized");
    const contents = await unpackDpkg(bytes, { includeMedia: false });
    const archiveSha256 = await sha256Hex(bytes);
    db.exec("BEGIN TRANSACTION");
    let result: DpkgImportResult;
    try {
      result = importDpkgContent(db, contents, archiveSha256, (deckDb) => new SQL.Database(deckDb), new Date().toISOString());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    await this.save();
    return result;
  }

  async storeOwnPackage(input: OwnPackageInput): Promise<DpkgImportResult> {
    const result = this.inTransaction((db) => storeOwnPackage(db, input, new Date().toISOString()));
    await this.save();
    return result;
  }

  protected finishLibraryCopyRows(
    packageId: string,
    links: HistoryLink[],
    now: string
  ): Promise<{ moved: number; removed: boolean }> {
    try {
      const result = this.inTransaction((db) => finishLibraryCopy(db, packageId, links, now));
      this.markDirty(true);
      return Promise.resolve(result);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private inTransaction<T>(work: (db: Database) => T): T {
    const db = this.db;
    if (!db) throw new Error("Database not initialized");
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

  materialiseDirectoryDecks(): Promise<MaterialiseAllResult> {
    if (!this.db) return Promise.reject(new Error("Database not initialized"));
    ensureDirectoryTables(this.db);
    const result = materialiseDirectoryDecks(this.db, new Date().toISOString());
    if (materialiseChangedAnything(result)) this.markDirty(true);
    return Promise.resolve(result);
  }

  /**
   * Unified sync method - runs in main thread for MainDatabaseService
   */
  async syncFlashcardsForDeck(
    data: SyncData,
    progressCallback?: (progress: number, message?: string) => void
  ): Promise<SyncResult> {
    await yieldToUI();
    if (!this.db) throw new Error("Database not initialized");

    const synchronizer = new FlashcardSynchronizer(this.db);
    return synchronizer.syncFlashcardsForDeck(data, progressCallback);
  }
}
