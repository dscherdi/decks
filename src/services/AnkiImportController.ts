import { App, FileSystemAdapter, Platform, TFile, normalizePath } from "obsidian";
import { unzipSync } from "fflate";
import {
  AnkiCollectionParser,
  AnkiDeckRenderer,
  AnkiHistoryImporter,
  ankiLibraryTitle,
  deriveDirectoryCardId,
  directoryDeckId,
  directoryMediaMime,
  generateDeckId,
  isZstd,
  mapWithConcurrency,
  newDirectoryPublisherId,
  planAnkiLibraryPackages,
  readAnkiEarlierRows,
  readAnkiPins,
  sha256Hex,
  yieldEvery,
} from "@decks/core";
import type {
  AnkiParseResult,
  AnkiDeckItem,
  AnkiTemplateFile,
  DeckProfile,
  DpkgMediaEntry,
  DpkgPublisher,
  MigrationProfileFsrs,
  RawDatabase,
} from "@decks/core";
import type { DirectoryService } from "@/services/DirectoryService";
import type { Database } from "sql.js";
import type { DecksSettings } from "@/settings";
import type { DeckSynchronizer } from "@/services/DeckSynchronizer";
import type { IDatabaseService } from "@/database/DatabaseFactory";
import type { Logger } from "@/utils/logging";
import { loadSqlJsMainThread } from "@/database/loadSqlJsMainThread";
import { htmlToMarkdown } from "@/utils/htmlToMarkdown";
import { decompressZstd } from "@/utils/zstd";
import { toArrayBuffer } from "@/utils/bytes";
import { openAnkiCollection, pickAnkiCollection, readAnkiMediaMap } from "@/utils/ankiCollection";
import { imageDimensions } from "@/utils/imageDimensions";

export type AnkiProgressPhase = "read" | "write" | "media" | "sync" | "import";
export type AnkiProgress = (
  done: number,
  total: number,
  phase: AnkiProgressPhase,
  detail?: string
) => void;

/** Where imported decks go: the Decks library, or notes in the vault. */
export type AnkiDestination = "library" | "notes";

export interface AnkiImportOptions {
  destination: AnkiDestination;
  /** The .apkg's name; a library package without one top-level deck is named after it. */
  fileName: string;
  targetFolder: string; // vault folder the imported decks are written under
  profileId: string;
  split: boolean; // break large decks into numbered part-files (subdecks always split)
  cardsPerFile: number; // max cards per part-file when split is on
}

export interface AnkiScanResult {
  deckCount: number;
  cardCount: number;
  noteCount: number;
  withHistory: number;
  mediaCount: number;
}

export interface AnkiImportSummary {
  decksCreated: number;
  cardsImported: number;
  // Source cards whose front collided with another and merged into one card.
  duplicateFronts: number;
  mediaCopied: number;
  reviewsImported: number;
  withHistory: number;
  templatesWritten: number;
}

const MEDIA_SUBFOLDER = "media";
// Media files written concurrently. Bounded so bulk imports pipeline disk I/O
// without exhausting file descriptors or the mobile filesystem bridge.
const MEDIA_WRITE_CONCURRENCY = 8;

interface LoadedCollection {
  db: Database;
  mediaByName: Map<string, string>; // filename → zip entry key
  entries: Record<string, Uint8Array>;
}

// Minimal shapes for the Node modules reached only on Electron desktop.
interface NodeFsPromises {
  writeFile(path: string, data: Uint8Array): Promise<void>;
}
interface NodePathModule {
  join(...parts: string[]): string;
}
interface WindowWithRequire {
  require?: (module: string) => unknown;
}

/**
 * Orchestrates importing an Anki `.apkg` export into Decks: unzip, read the
 * embedded SQLite collection, translate notes/cards to Decks markdown + media,
 * sync the new decks, then import scheduling/review history.
 */
export class AnkiImportController {
  constructor(
    private readonly app: App,
    private readonly db: IDatabaseService,
    private readonly deckSynchronizer: DeckSynchronizer,
    private readonly settings: DecksSettings,
    private readonly logger: Logger,
    // Optional: refresh the template cache + persist the template folder after
    // generated templates are written (so multi-field cards render immediately).
    private readonly templateSyncService?: { syncFile(file: TFile): Promise<void> },
    private readonly saveSettings?: () => Promise<void>,
    // Where library imports keep their media; without it only notes can be imported.
    private readonly directory?: DirectoryService,
    private readonly generator = "decks-plugin"
  ) {}

  // Cached desktop fs writer: undefined = not resolved yet, null = unavailable.
  private fastWriter?: ((normPath: string, buffer: ArrayBuffer) => Promise<void>) | null;

  // Migrated Anki decks nest under a `/anki` subtag so the chosen profile maps
  // only to them — never the user's own decks.
  private get ankiSubtag(): string {
    return `${this.settings.parsing.deckTag.replace(/^#/, "")}/anki`;
  }

  /** Parse the apkg in memory and report counts for the modal preview. */
  async scan(bytes: Uint8Array): Promise<AnkiScanResult> {
    const loaded = await this.loadCollection(bytes);
    try {
      const parsed = AnkiCollectionParser.parse(loaded.db, {
        hintLabel: "hint",
        htmlToMarkdown,
        getMediaText: (name) => AnkiImportController.mediaText(loaded, name),
        getMediaSize: (name) => AnkiImportController.mediaSize(loaded, name),
      });
      return {
        deckCount: parsed.deckNames.length,
        cardCount: parsed.cardCount,
        noteCount: parsed.noteCount,
        withHistory: parsed.withHistory,
        mediaCount: parsed.mediaFiles.length,
      };
    } finally {
      loaded.db.close();
    }
  }

  async import(
    bytes: Uint8Array,
    opts: AnkiImportOptions,
    onProgress?: AnkiProgress
  ): Promise<AnkiImportSummary> {
    onProgress?.(0, 1, "read");
    const loaded = await this.loadCollection(bytes);
    const rawDb: RawDatabase = loaded.db;

    const profile = await this.db.getProfileById(opts.profileId);
    const headerLevel = profile?.headerLevel ?? 2;
    const profileFsrs: MigrationProfileFsrs = {
      requestRetention: profile?.fsrs.requestRetention ?? 0.9,
      profile: profile?.fsrs.profile ?? "STANDARD",
    };

    this.deckSynchronizer.isMigrating = true;
    try {
      const parsed = AnkiCollectionParser.parse(rawDb, {
        hintLabel: "hint",
        htmlToMarkdown,
        getMediaText: (name) => AnkiImportController.mediaText(loaded, name),
        getMediaSize: (name) => AnkiImportController.mediaSize(loaded, name),
      });
      if (opts.destination === "library") {
        return await this.importToLibrary(parsed, loaded, rawDb, opts, profile, profileFsrs, onProgress);
      }
      const base = normalizePath(opts.targetFolder.trim());
      // A re-import keeps the ids an earlier import anchored, and any " (n)" front it wrote.
      const pins = await readAnkiPins(this.db);
      const earlierRows = await readAnkiEarlierRows(this.db, `${base}/`);
      const decks = AnkiDeckRenderer.render(
        parsed.cards,
        this.ankiSubtag,
        headerLevel,
        opts.split,
        opts.cardsPerFile,
        { pins, earlierRows }
      );

      await this.db.createTagMapping(opts.profileId, this.ankiSubtag);

      const deckItems: AnkiDeckItem[] = [];
      const deckMetaById = new Map<string, { path: string; name: string }>();
      let decksCreated = 0;

      // Progress is reported per-phase (done/total within the current phase) so the
      // bar visibly advances during every long phase, not just the deck write.
      for (let i = 0; i < decks.length; i++) {
        const deck = decks[i];
        onProgress?.(i + 1, decks.length, "write", deck.relativePath);
        const outPath = normalizePath(`${base}/${deck.relativePath}.md`);
        try {
          await this.createOrOverwrite(outPath, deck.content);
          decksCreated++;
          const deckId = generateDeckId(outPath);
          deckItems.push({ deckId, profileFsrs, cards: deck.cards });
          deckMetaById.set(deckId, { path: outPath, name: deck.relativePath });
          // Bindings before the sync below, so the first parse resolves every
          // emitted token to the id the history importer keys to.
          await this.db.insertAnchorBindings(deck.bindings);
        } catch (error) {
          this.logger.error(`Anki import failed for deck ${deck.deckName}`, error);
        }
        await yieldEvery(i, 100);
      }

      // Templates + deck sync run BEFORE the media copy: writing thousands of
      // media files kicks off Obsidian's background indexing on the main thread,
      // which starved the sync and froze the modal's repaint. The DB sync doesn't
      // need the media — embeds resolve at render time.
      onProgress?.(0, 100, "sync");
      const templatesWritten = await this.writeTemplates(parsed.templateFiles, base);

      // Non-force: only the newly written/overwritten decks are stale (new decks
      // register with lastSyncedMtime 0, overwrites bump mtime), so unchanged
      // decks elsewhere in the vault aren't needlessly re-parsed.
      await this.deckSynchronizer.sync({
        showProgress: true,
        onProgress: (p) => onProgress?.(Math.round(p.percentage), 100, "sync"),
      });

      // Count what actually landed in the imported decks (not the pre-sync render
      // count) in a single grouped query — one worker round-trip instead of one
      // per deck.
      const importedIds = new Set(deckItems.map((item) => item.deckId));
      const fetchImportedStats = async (): Promise<Map<string, number>> =>
        new Map(
          (await this.db.getDeckCardStatsBatch())
            .filter((s) => importedIds.has(s.deckId))
            .map((s) => [s.deckId, s.total])
        );
      const sumCounts = (landed: Map<string, number>): number =>
        [...landed.values()].reduce((sum, n) => sum + n, 0);
      let landedByDeck = await fetchImportedStats();
      let cardsImported = sumCounts(landedByDeck);

      // Retry pass: a card whose front moved between part-files since the last
      // import can be dropped when its NEW home syncs before its OLD home's
      // delete ran (the create refuses to steal from a live deck). After the full
      // sync every delete has been applied, so one targeted re-sync of the short
      // decks lands those cards, restoring their state from review_logs.
      // Anything still short afterwards is a genuine conflict.
      if (cardsImported < parsed.cardCount && profile) {
        for (const item of deckItems) {
          if ((landedByDeck.get(item.deckId) ?? 0) >= item.cards.length) continue;
          const meta = deckMetaById.get(item.deckId);
          if (!meta) continue;
          const file = this.app.vault.getAbstractFileByPath(meta.path);
          if (!(file instanceof TFile)) continue;
          try {
            await this.db.syncFlashcardsForDeck({
              deckId: item.deckId,
              deckName: meta.name,
              deckFilepath: meta.path,
              deckConfig: profile,
              fileContent: await this.app.vault.read(file),
            });
          } catch (error) {
            this.logger.error(`Anki import: retry sync failed for ${meta.path}`, error);
          }
        }
        landedByDeck = await fetchImportedStats();
        cardsImported = sumCounts(landedByDeck);
      }

      // After the retry, so every card that lands has its row when Anki's state is weighed.
      const { injected, reviews } = await AnkiHistoryImporter.importHistory(this.db, deckItems, {
        collectionCreatedMs: AnkiCollectionParser.readCollectionCreatedMs(rawDb),
        revlogByCard: AnkiCollectionParser.readRevlog(rawDb),
        onProgress: (done, historyTotal) => onProgress?.(done, historyTotal, "import"),
      });

      const mediaCopied = await this.copyMedia(parsed, loaded, base, (done, mediaTotal) =>
        onProgress?.(done, mediaTotal, "media")
      );

      // duplicateFronts is any remaining shortfall — cards whose front collided
      // with another and merged into a single card.
      const duplicateFronts = Math.max(0, parsed.cardCount - cardsImported);

      return {
        decksCreated,
        cardsImported,
        duplicateFronts,
        mediaCopied,
        reviewsImported: reviews,
        withHistory: injected,
        templatesWritten,
      };
    } finally {
      loaded.db.close();
      this.deckSynchronizer.isMigrating = false;
    }
  }

  /** One package per import in the Decks library: no notes, media kept by content hash. */
  private async importToLibrary(
    parsed: AnkiParseResult,
    loaded: LoadedCollection,
    rawDb: RawDatabase,
    opts: AnkiImportOptions,
    profile: DeckProfile | null,
    profileFsrs: MigrationProfileFsrs,
    onProgress?: AnkiProgress
  ): Promise<AnkiImportSummary> {
    const directory = this.directory;
    if (!directory) throw new Error("The Decks library is not available");
    const media = await this.storeLibraryMedia(parsed, loaded, directory, (done, total) =>
      onProgress?.(done, total, "media")
    );
    const packages = planAnkiLibraryPackages(parsed.cards, parsed.templateFiles, {
      title: ankiLibraryTitle(parsed.deckNames, opts.fileName),
      publisher: await this.publisher(),
      collectionKey: String(AnkiCollectionParser.readCollectionCreatedMs(rawDb) ?? opts.fileName),
      profile,
      media,
      generator: this.generator,
    });

    const items: AnkiDeckItem[] = [];
    let decksCreated = 0;
    let cardsImported = 0;
    for (let i = 0; i < packages.length; i++) {
      const pkg = packages[i];
      onProgress?.(i + 1, packages.length, "write", pkg.input.title);
      await this.db.storeOwnPackage(pkg.input);
      decksCreated += pkg.input.decks.length;
      cardsImported += pkg.input.decks.reduce((sum, deck) => sum + deck.cards.length, 0);
      items.push({
        deckId: directoryDeckId(pkg.ref),
        profileFsrs,
        cards: pkg.ankiCards,
        cardIdOf: (id) => deriveDirectoryCardId(pkg.ref, id),
      });
    }

    const { injected, reviews } = await AnkiHistoryImporter.importHistory(this.db, items, {
      collectionCreatedMs: AnkiCollectionParser.readCollectionCreatedMs(rawDb),
      revlogByCard: AnkiCollectionParser.readRevlog(rawDb),
      onProgress: (done, historyTotal) => onProgress?.(done, historyTotal, "import"),
    });
    return {
      decksCreated,
      cardsImported,
      duplicateFronts: Math.max(0, parsed.cardCount - cardsImported),
      mediaCopied: media.size,
      reviewsImported: reviews,
      withHistory: injected,
      templatesWritten: 0,
    };
  }

  // The handle own packages are published under; made once, as an export does.
  private async publisher(): Promise<DpkgPublisher> {
    const current = this.settings.directoryPublisher;
    if (current?.id) return { id: current.id, name: "" };
    this.settings.directoryPublisher = { id: newDirectoryPublisherId(), name: current?.name ?? "" };
    await this.saveSettings?.();
    return { id: this.settings.directoryPublisher.id, name: "" };
  }

  // Referenced media into the library's folder under its content hash; a file already there is kept.
  private async storeLibraryMedia(
    parsed: AnkiParseResult,
    loaded: LoadedCollection,
    directory: DirectoryService,
    onProgress?: (done: number, total: number) => void
  ): Promise<Map<string, DpkgMediaEntry>> {
    const entries = new Map<string, DpkgMediaEntry>();
    const total = parsed.mediaFiles.length;
    if (total === 0) return entries;
    const folder = directory.mediaFolder;
    await this.ensureFolderFor(`${folder}/.`);
    const present = new Set<string>();
    try {
      for (const file of (await this.app.vault.adapter.list(folder)).files) present.add(file.slice(file.lastIndexOf("/") + 1));
    } catch (error) {
      this.logger.debug("Could not list the library media folder", folder, error);
    }

    const writes: Array<{ name: string; target: string; buffer: ArrayBuffer }> = [];
    for (let i = 0; i < total; i++) {
      const name = parsed.mediaFiles[i];
      const entryKey = loaded.mediaByName.get(name);
      let data = entryKey ? loaded.entries[entryKey] : undefined;
      const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
      if (!data || !name.includes(".") || !/^[a-z0-9]{1,8}$/.test(ext)) continue;
      if (isZstd(data)) data = decompressZstd(data);
      const sha256 = await sha256Hex(data);
      const stored = `${sha256}.${ext}`;
      entries.set(name, { sha256, ext, mime: directoryMediaMime(ext) ?? "application/octet-stream", size: data.length });
      if (!present.has(stored)) {
        present.add(stored);
        writes.push({ name: stored, target: normalizePath(`${folder}/${stored}`), buffer: toArrayBuffer(data) });
      }
      if ((i + 1) % 50 === 0) onProgress?.(i + 1, total);
      await yieldEvery(i, 100);
    }

    const written = await mapWithConcurrency(writes, MEDIA_WRITE_CONCURRENCY, async ({ name, target, buffer }) => {
      try {
        await this.writeBinary(target, buffer);
        return name;
      } catch (error) {
        this.logger.debug("Could not store Anki media in the library", target, error);
        return null;
      }
    });
    directory.remember(written.filter((name): name is string => name !== null));
    onProgress?.(total, total);
    return entries;
  }

  // Write the generated per-model HTML templates into the template folder (auto-
  // configuring it on first use), then refresh the template cache for exactly the
  // files written so multi-field cards render via their template right away — a
  // vault-wide rescan here re-read every markdown file for no benefit.
  private async writeTemplates(templateFiles: AnkiTemplateFile[], base: string): Promise<number> {
    if (templateFiles.length === 0) return 0;
    const folder = await this.ensureTemplateFolder(base);
    let written = 0;
    const writtenPaths: string[] = [];
    for (let i = 0; i < templateFiles.length; i++) {
      const file = templateFiles[i];
      const outPath = normalizePath(`${folder}/${file.relativePath}`);
      try {
        await this.createOrOverwrite(outPath, file.content);
        written++;
        writtenPaths.push(outPath);
      } catch (error) {
        this.logger.error(`Anki import: failed to write template ${file.relativePath}`, error);
      }
      await yieldEvery(i, 100);
    }
    for (const path of writtenPaths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) await this.templateSyncService?.syncFile(file);
    }
    return written;
  }

  private async ensureTemplateFolder(base: string): Promise<string> {
    const configured = this.settings.templates?.templateFolder?.trim();
    if (configured) return configured;
    const folder = normalizePath(`${base}/_anki-templates`);
    this.settings.templates.templateFolder = folder;
    await this.saveSettings?.();
    return folder;
  }

  private static mediaText(loaded: LoadedCollection, filename: string): string | undefined {
    const key = loaded.mediaByName.get(filename);
    let bytes = key ? loaded.entries[key] : undefined;
    if (bytes && isZstd(bytes)) bytes = decompressZstd(bytes);
    return bytes ? new TextDecoder().decode(bytes) : undefined;
  }

  private static mediaSize(
    loaded: LoadedCollection,
    filename: string
  ): { width: number; height: number } | undefined {
    const key = loaded.mediaByName.get(filename);
    let bytes = key ? loaded.entries[key] : undefined;
    if (bytes && isZstd(bytes)) bytes = decompressZstd(bytes);
    return bytes ? imageDimensions(bytes) : undefined;
  }

  // --- collection loading ---

  private async loadCollection(bytes: Uint8Array): Promise<LoadedCollection> {
    const entries = unzipSync(bytes);
    const collectionBytes = pickAnkiCollection(entries);
    const SQL = await loadSqlJsMainThread();
    const db = openAnkiCollection(SQL, collectionBytes);
    return { db, mediaByName: AnkiImportController.readMediaMap(entries), entries };
  }

  // The `media` entry maps zip entry keys (numbers) to filenames — legacy JSON or
  // the newer (possibly zstd-compressed) protobuf manifest, handled in the util.
  private static readMediaMap(entries: Record<string, Uint8Array>): Map<string, string> {
    return readAnkiMediaMap(entries);
  }

  private async copyMedia(
    parsed: AnkiParseResult,
    loaded: LoadedCollection,
    base: string,
    onProgress?: (done: number, total: number) => void
  ): Promise<number> {
    const total = parsed.mediaFiles.length;
    if (total === 0) return 0;
    const folder = normalizePath(`${base}/${MEDIA_SUBFOLDER}`);

    // Phase A — build the write list (CPU only): resolve each entry, decompress
    // if needed, convert to a buffer. Also collect the distinct parent folders.
    const writes: Array<{ target: string; buffer: ArrayBuffer }> = [];
    const parents = new Set<string>();
    for (let i = 0; i < total; i++) {
      const name = parsed.mediaFiles[i];
      const entryKey = loaded.mediaByName.get(name);
      let data = entryKey ? loaded.entries[entryKey] : undefined;
      if (!data) continue;
      if (isZstd(data)) data = decompressZstd(data);
      const target = normalizePath(`${folder}/${name}`);
      const parent = target.slice(0, Math.max(0, target.lastIndexOf("/")));
      if (parent) parents.add(parent);
      writes.push({ target, buffer: toArrayBuffer(data) });
      await yieldEvery(i, 100);
    }

    // Phase B — create each distinct parent folder once (all media share
    // base/media, bar the rare nested name), before any parallel write.
    for (const parent of parents) {
      await this.ensureFolderFor(`${parent}/.`);
    }

    // Phase C — write files concurrently. Distinct paths, folders already
    // created, so bounded-parallel writes are safe; the shared counter keeps
    // progress monotonic. Overwrite on re-import to refresh changed media.
    let completed = 0;
    const results = await mapWithConcurrency(
      writes,
      MEDIA_WRITE_CONCURRENCY,
      async ({ target, buffer }) => {
        let ok = false;
        try {
          await this.writeBinary(target, buffer);
          ok = true;
        } catch (error) {
          this.logger.debug("Could not copy Anki media", target, error);
        }
        completed++;
        if (completed % 50 === 0) onProgress?.(completed, total);
        await yieldEvery(completed, 100);
        return ok;
      }
    );

    onProgress?.(total, total);
    return results.filter(Boolean).length;
  }

  // --- file helpers (mirror SrMigrationController) ---

  private async createOrOverwrite(path: string, content: string): Promise<void> {
    const norm = normalizePath(path);
    await this.ensureFolderFor(norm);
    const existing = this.app.vault.getAbstractFileByPath(norm);
    if (existing instanceof TFile) await this.app.vault.modify(existing, content);
    else await this.app.vault.create(norm, content);
  }

  // On desktop, resolve a direct Node fs writer once: writing straight to the
  // vault path lets libuv's threadpool run writes in parallel and skips the
  // adapter's per-file bookkeeping/fsync that serialises bulk media imports.
  // Null on mobile or if Node isn't reachable — callers fall back to the adapter.
  private resolveFastWriter(): ((normPath: string, buffer: ArrayBuffer) => Promise<void>) | null {
    if (this.fastWriter !== undefined) return this.fastWriter;
    this.fastWriter = null;
    const adapter = this.app.vault.adapter;
    const req =
      typeof window !== "undefined" ? (window as unknown as WindowWithRequire).require : undefined;
    if (Platform.isDesktopApp && adapter instanceof FileSystemAdapter && req) {
      const fs = (req("fs") as { promises: NodeFsPromises }).promises;
      const path = req("path") as NodePathModule;
      const base = adapter.getBasePath();
      this.fastWriter = (normPath, buffer) =>
        fs.writeFile(path.join(base, normPath), new Uint8Array(buffer));
    }
    return this.fastWriter;
  }

  // Caller ensures the parent folder exists (copyMedia does so once per folder).
  // Desktop uses the direct fs writer; everything else (mobile, or a failed fast
  // write) falls back to the adapter. Obsidian's file watcher registers the files
  // either way, so embeds resolve at review time.
  private async writeBinary(path: string, buffer: ArrayBuffer): Promise<void> {
    const norm = normalizePath(path);
    const fast = this.resolveFastWriter();
    if (fast) {
      try {
        await fast(norm, buffer);
        return;
      } catch (error) {
        this.logger.debug("fs fast-write failed, using adapter", norm, error);
      }
    }
    await this.app.vault.adapter.writeBinary(norm, buffer);
  }

  private async ensureFolderFor(filePath: string): Promise<void> {
    const slash = filePath.lastIndexOf("/");
    if (slash < 0) return;
    const segments = filePath
      .slice(0, slash)
      .split("/")
      .filter((s) => s.length > 0);
    let current = "";
    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      const norm = normalizePath(current);
      if (!(await this.app.vault.adapter.exists(norm))) {
        try {
          await this.app.vault.adapter.mkdir(norm);
        } catch (error) {
          this.logger.debug("Folder already exists or could not be created", norm, error);
        }
      }
    }
  }
}
