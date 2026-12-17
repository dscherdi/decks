import type { DataAdapter } from "obsidian";
import { writeBinaryAtomic } from "./atomic-write";
import { readDatabaseFile } from "./read-database-file";
import { serialized } from "../utils/serialized";
import { toArrayBuffer, transferOf } from "../utils/bytes";
import { BaseDatabaseService } from "./BaseDatabaseService";
import type { QueryConfig } from "./BaseDatabaseService";
import { materialiseChangedAnything } from "@decks/core";
import type { DpkgImportResult, HistoryLink, MaterialiseAllResult, OwnPackageInput, SqlJsValue, SyncData, SyncResult } from "@decks/core";
import type { DatabaseWorkerMessage } from "../workers/worker-entry";
import { ProgressTracker } from "../utils/progress";
import { getEmbeddedAssets } from "./embedded-assets";
import type { PeerDirectoryMergeResult } from "./peer-directory";

export class WorkerDatabaseService extends BaseDatabaseService {
  private worker: Worker | null = null;
  private configDir: string;
  private messageId = 0;
  private pendingRequests = new Map<
    string,
    {
      resolve: (value?: string | number | object) => void;
      reject: (reason?: Error) => void;
    }
  >();
  private progressTracker?: ProgressTracker;
  // Receives the worker's `progress` messages for the deck sync currently in
  // flight (syncs are serialized); undefined outside a sync call.
  private activeSyncProgress?: (progress: number, message?: string) => void;
  // Worker init runs off the onload critical path; ops queue behind it.
  private workerReady = false;
  private readyPromise: Promise<void> | null = null;

  constructor(
    dbPath: string,
    adapter: DataAdapter,
    configDir: string,
    debugLog: (message: string, ...args: (string | number | object)[]) => void
  ) {
    super(dbPath, adapter, debugLog);
    this.configDir = configDir;
  }

  // Idempotent; kicked off (not awaited) by DatabaseFactory so onload returns
  // fast. Operations gate on whenReady() until the worker + SQL.js are up.
  initialize(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this._doInitialize();
    return this.readyPromise;
  }

  whenReady(): Promise<void> {
    return this.readyPromise ?? this.initialize();
  }

  private async _doInitialize(): Promise<void> {
    try {
      // Get embedded assets (all assets are now embedded in main.js)
      const embeddedAssets = getEmbeddedAssets();

      if (!embeddedAssets) {
        throw new Error(
          "Embedded assets not found. This should not happen - please report this issue."
        );
      }

      this.debugLog("Using embedded assets for worker initialization");

      // Extract worker code and SQL.js assets
      const workerScript = embeddedAssets.workerCode;
      const sqlJsCode = embeddedAssets.sqlJsCode;

      // Convert base64 WASM to ArrayBuffer
      const binaryString = atob(embeddedAssets.sqlWasmBase64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const wasmBytes = bytes.buffer;

      // Start worker using the embedded worker script
      const workerBlob = new Blob([workerScript], {
        type: "application/javascript",
      });
      const workerUrl = URL.createObjectURL(workerBlob);
      this.worker = new Worker(workerUrl, { type: "classic" });

      // Load database file if exists
      const buffer = await this.loadDatabaseFile();

      // Setup message handler
      this.worker.onmessage = (event: MessageEvent) => {
        const { type, id, success, data, error } = event.data;

        if (type === "ready") {
          this.debugLog("Database worker ready");
          return;
        }

        if (type === "progress") {
          // Handle progress updates from worker
          if (this.progressTracker) {
            this.progressTracker.update(
              event.data.message,
              event.data.progress
            );
          }
          // Forward to the in-flight sync's caller (deck syncs are serialized),
          // so a long deck visibly advances instead of freezing the UI at the
          // last painted percentage.
          this.activeSyncProgress?.(
            event.data.progress as number,
            event.data.message as string | undefined
          );
          return;
        }

        if (type === "error") {
          this.debugLog("Database worker error:", error);
          return;
        }

        if (type === "migrationComplete") {
          if (event.data.success) {
            this.debugLog("Database migration completed successfully");
          }
          if (event.data.migrationNotice) {
            this.migrationNotice = event.data.migrationNotice as string;
          }
          return;
        }

        if (type === "dbg") {
          const text: unknown = event.data.message;
          if (typeof text === "string") this.debugLog(`Database worker: ${text}`);
          else this.debugLog("Database worker", event.data as object);
          return;
        }

        if (id) {
          const request = this.pendingRequests.get(id);
          if (request) {
            this.pendingRequests.delete(id);
            if (success) {
              request.resolve(data);
            } else {
              request.reject(new Error(error || "Worker operation failed"));
            }
          }
        }
      };

      this.worker.onerror = (error) => {
        console.error("Database worker error:", error);
        // Reject all pending requests
        this.pendingRequests.forEach((request) => {
          request.reject(new Error("Worker error"));
        });
        this.pendingRequests.clear();
      };
      // Transfer assets to worker for initialization
      this.worker.postMessage(
        {
          type: "init",
          data: { data: buffer },
          sqlJsCode,
          wasmBytes,
        },
        // Both move to the worker; a copy of the database would double its footprint here.
        buffer ? [wasmBytes, ...transferOf(buffer)] : [wasmBytes]
      );

      // Wait for worker to be ready
      await new Promise((resolve, reject) => {
        const timeout = window.setTimeout(
          () => reject(new Error("Worker initialization timeout")),
          10000
        );

        const originalHandler = this.worker?.onmessage || null;
        if (this.worker) {
          this.worker.onmessage = (event) => {
            if (event.data.type === "ready") {
              window.clearTimeout(timeout);
              if (this.worker) {
                this.worker.onmessage = originalHandler;
              }
              // Flip ready BEFORE updateLastKnownModified() below so init's own
              // tail ops don't wait on the still-pending readyPromise.
              this.workerReady = true;
              resolve(void 0);
            } else if (event.data.type === "initError") {
              window.clearTimeout(timeout);
              reject(new Error(event.data.error));
            } else if (originalHandler) {
              originalHandler.call(this.worker, event);
            }
          };
        }
      });

      // Initialize lastKnownModified
      await this.updateLastKnownModified();

      this.debugLog("WorkerDatabaseService initialized successfully");
    } catch (error) {
      console.error("Failed to initialize WorkerDatabaseService:", error);
      throw error;
    }
  }

  /** A file that is there but cannot be read fails the start, so nothing is saved over it. */
  private loadDatabaseFile(): Promise<Uint8Array | null> {
    return readDatabaseFile(this.adapter, this.dbPath, (message) => this.debugLog(message));
  }

  private async sendMessage(
    type: string,
    data?: object,
    transferables?: Transferable[]
  ): Promise<string | number | object> {
    // Every DB op routes through here — transparently wait for background init.
    if (!this.workerReady) await this.whenReady();
    return new Promise((resolve, reject) => {
      if (!this.worker) {
        reject(new Error("Worker not initialized"));
        return;
      }

      const id = (this.messageId++).toString();
      this.pendingRequests.set(id, { resolve, reject });

      const message: DatabaseWorkerMessage = {
        id,
        type,
        data,
      };

      if (transferables) {
        this.worker.postMessage(message, transferables);
      } else {
        this.worker.postMessage(message);
      }
    });
  }

  private readonly saveInTurn = serialized(() => this.saveNow());

  /** Two saves at once would share one temporary file, so they take turns. */
  async save(): Promise<void> {
    return this.saveInTurn();
  }

  private async saveNow(): Promise<void> {
    if (!this.workerReady) await this.whenReady();

    try {
      // Sync with disk before saving
      await this.syncWithDisk();

      const data = await this.sendMessage("export");
      const exportData = data as { buffer: Uint8Array };

      // Ensure directory exists
      const dir = this.dbPath.substring(0, this.dbPath.lastIndexOf("/"));
      if (!(await this.adapter.exists(dir))) {
        await this.adapter.mkdir(dir);
      }

      // data.buffer is a Uint8Array from worker.export()
      // Obsidian's writeBinary expects an ArrayBuffer
      await writeBinaryAtomic(
        this.adapter,
        this.dbPath,
        toArrayBuffer(exportData.buffer)
      );

      // Update lastKnownModified after successful save
      await this.updateLastKnownModified();
      this.markDirty(false);

      this.debugLog("Database saved successfully!");
    } catch (error) {
      console.error("Failed to save database:", error);
      throw error;
    }
  }

  async close(): Promise<void> {
    if (this.worker) {
      await this.sendMessage("close");
      this.worker.terminate();
      this.worker = null;
    }
  }

  // Transaction methods removed - no longer using transactions

  // Core SQL execution methods - delegate to worker
  async executeSql(sql: string, params: SqlJsValue[] = []): Promise<void> {
    if (!this.workerReady) await this.whenReady();
    await this.sendMessage("executeSql", { sql, params });
    this.markDirty(true);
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
    if (!this.workerReady) await this.whenReady();
    return (await this.sendMessage("querySql", { sql, params, config })) as
      | T[]
      | SqlJsValue[][];
  }

  // BACKUP OPERATIONS - Abstract method implementations
  async exportDatabaseToBuffer(): Promise<Uint8Array> {
    if (!this.workerReady) await this.whenReady();
    const data = await this.sendMessage("export");
    return (data as { buffer: Uint8Array }).buffer;
  }

  async createBackupDatabaseInstance(backupData: Uint8Array): Promise<string> {
    if (!this.workerReady) await this.whenReady();

    try {
      const response = (await this.sendMessage("createBackupDb", {
        backupData,
      })) as { backupDbId: string };
      return response.backupDbId;
    } catch (error) {
      console.error("Failed to create backup database instance:", error);
      throw error;
    }
  }

  async queryBackupDatabase(
    backupDbId: string,
    sql: string
  ): Promise<SqlJsValue[][]> {
    if (!this.workerReady) await this.whenReady();

    try {
      const response = (await this.sendMessage("queryBackupDb", {
        backupDbId,
        sql,
      })) as { data: (string | number | null)[][] };
      return response.data || [];
    } catch (error) {
      console.error("Failed to query backup database:", error);
      throw error;
    }
  }

  async closeBackupDatabaseInstance(backupDbId: string): Promise<void> {
    if (!this.workerReady) await this.whenReady();

    try {
      await this.sendMessage("closeBackupDb", { backupDbId });
      this.debugLog("Backup database instance closed");
    } catch (error) {
      console.error("Failed to close backup database instance:", error);
      throw error;
    }
  }

  // Synchronization operations
  private lastKnownModified = 0;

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
    if (!this.workerReady) await this.whenReady();

    try {
      // 1. Check if file exists
      if (!(await this.adapter.exists(this.dbPath))) {
        this.debugLog("No file on disk to sync with");
        return;
      }

      // 2. Check timestamp
      const stat = await this.adapter.stat(this.dbPath);
      if (!stat || stat.mtime <= this.lastKnownModified) {
        this.debugLog("Disk file is not newer, no sync needed");
        return;
      }

      this.debugLog(
        `Syncing with newer disk file on worker (${stat.mtime} > ${this.lastKnownModified})`
      );

      // 3. Read file (Main Thread I/O)
      const diskData = await this.adapter.readBinary(this.dbPath);

      // 4. Send to Worker (Transferable for speed)
      // We pass the ArrayBuffer in the transfer list to avoid copying
      await this.sendMessage("syncWithDisk", { buffer: diskData }, [diskData]);

      // 5. Update Timestamp
      this.lastKnownModified = stat.mtime;
      this.debugLog("Worker completed disk sync");
    } catch (error) {
      console.error("Failed to sync with disk in worker:", error);
      throw error;
    }
  }

  /**
   * Unified sync method - runs in worker for WorkerDatabaseService. The worker
   * posts `progress` messages during the sync; they are routed to
   * `progressCallback` for the duration of this call (deck syncs are
   * serialized, so a single active callback suffices).
   */
  async syncFlashcardsForDeck(
    data: SyncData,
    progressCallback?: (progress: number, message?: string) => void
  ): Promise<SyncResult> {
    if (!this.workerReady) await this.whenReady();

    this.activeSyncProgress = progressCallback;
    try {
      // The whole result: callers read skippedEmptyParse and idCollisions too.
      return (await this.sendMessage("syncFlashcardsForDeck", data)) as SyncResult;
    } finally {
      this.activeSyncProgress = undefined;
    }
  }

  async importDirectoryPackage(bytes: Uint8Array): Promise<DpkgImportResult> {
    const result = (await this.sendMessage("importDirectoryPackage", {
      bytes,
      now: new Date().toISOString(),
    })) as DpkgImportResult;
    // No sync op carries an import, so it is on disk before anything else can happen.
    await this.save();
    return result;
  }

  async storeOwnPackage(input: OwnPackageInput): Promise<DpkgImportResult> {
    const result = (await this.sendMessage("storeOwnPackage", {
      input,
      now: new Date().toISOString(),
    })) as DpkgImportResult;
    // No sync op carries the package, so it is on disk before anything else can happen.
    await this.save();
    return result;
  }

  protected async finishLibraryCopyRows(
    packageId: string,
    links: HistoryLink[],
    now: string
  ): Promise<{ moved: number; removed: boolean }> {
    const result = (await this.sendMessage("finishLibraryCopy", { packageId, links, now })) as {
      moved: number;
      removed: boolean;
    };
    this.markDirty(true);
    return result;
  }

  /** Take the directory decks of another database file, such as the DecksMD app's. */
  async mergePeerDirectory(bytes: Uint8Array): Promise<PeerDirectoryMergeResult> {
    const result = (await this.sendMessage(
      "mergePeerDirectory",
      { bytes },
      transferOf(bytes)
    )) as PeerDirectoryMergeResult;
    if (result.changed) this.markDirty(true);
    return result;
  }

  async materialiseDirectoryDecks(): Promise<MaterialiseAllResult> {
    const result = (await this.sendMessage("materialiseDirectoryDecks", {
      now: new Date().toISOString(),
    })) as MaterialiseAllResult;
    if (materialiseChangedAnything(result)) this.markDirty(true);
    return result;
  }

  // Worker-specific operations (deprecated - use syncFlashcardsForDeck)
  async syncFlashcardsForDeckWorker(
    data: SyncData,
    progressTracker?: ProgressTracker
  ): Promise<SyncResult> {
    if (!this.workerReady) await this.whenReady();

    try {
      // Set progress tracker for this operation
      this.progressTracker = progressTracker;

      const result = await this.sendMessage("syncFlashcardsForDeck", data);

      // Clear progress tracker after operation
      this.progressTracker = undefined;

      return result as SyncResult;
    } catch (error) {
      console.error("Worker sync failed:", error);
      throw error;
    }
  }
}
