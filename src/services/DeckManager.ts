import {
  TFile,
  Vault,
  MetadataCache,
  Notice,
  getAllTags,
  parseFrontMatterTags,
} from "obsidian";
import { type Deck, type DeckProfile, type Flashcard, type DeckStats, type DeckGroup, DEFAULT_PROFILE_ID } from "../database/types";
import type { IDatabaseService } from "../database/DatabaseFactory";
import {
  DeckIdCollisionError,
  I18n,
  NOTE_ORDER_PENDING_DECK_SQL,
  NOTE_ORDER_PENDING_DECKS_SQL,
  applyDeckDailyLimits,
  decksWithCodeBlockClozes,
  generateDeckGroupId,
  groupDayCounts,
  generateDeckId,
  isDirectoryDeckPath,
  UNTAGGED,
  yieldToUI,
  type StudiedToday,
} from "@decks/core";
import { Logger, formatTime } from "../utils/logging";
import { FileFilter } from "../utils/fileFilter";
import { noteDeckTag } from "../utils/deck-tag";
import { FlashcardParser, type ParsedFlashcard } from "@decks/core";
import { deckHeadingTags, hasDeckHeading, parseOptionsFor } from "@decks/core";
import { ProgressTracker } from "../utils/progress";
import { TagGroupService, tagScopeFromSettings, studyTagsFor } from "@decks/core";
import type { DecksSettings } from "../settings";

// Maximum number of flashcards to process per deck for performance
const MAX_FLASHCARDS_PER_DECK = 50000;

/** Order-insensitive comparison, so a reordered frontmatter list isn't a change. */
function sameTags(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((tag, i) => tag === right[i]);
}

type RawCounts = { newCount: number; dueCount: number };

// Clamp new/due by the shared global daily cap; reviews take the budget first.
function applyGlobalClamp(counts: RawCounts, globalDailyRemaining: number): RawCounts {
  const dueCount = Math.min(counts.dueCount, globalDailyRemaining);
  const newCount = Math.min(counts.newCount, Math.max(0, globalDailyRemaining - dueCount));
  return { newCount, dueCount };
}

export interface DeckManagerOptions {
  settings?: DecksSettings;
  configDir?: string;
}

export class DeckManager {
  private vault: Vault;
  private metadataCache: MetadataCache;
  private db: IDatabaseService;
  private settings?: DecksSettings;
  private logger?: Logger;
  private fileFilter: FileFilter;
  // Notes already told their path's deck id is taken, so each sync doesn't repeat it.
  private reportedDeckIdCollisions = new Set<string>();
  /** Notes that carried a deck tag when last looked at, so losing it is noticed without asking the database. */
  readonly taggedNotes = new Set<string>();

  constructor(
    vault: Vault,
    metadataCache: MetadataCache,
    db: IDatabaseService,
    options?: DeckManagerOptions,
    folderSearchPath?: string
  ) {
    this.vault = vault;
    this.metadataCache = metadataCache;
    this.db = db;
    this.settings = options?.settings;
    this.fileFilter = new FileFilter(folderSearchPath);
    if (options?.settings && options?.configDir) {
      this.logger = new Logger(
        options.settings,
        this.vault.adapter,
        options.configDir
      );
    }
  }

  /**
   * Update the folder search path for filtering files
   */
  updateFolderSearchPath(folderSearchPath?: string): void {
    this.fileFilter.updateFolderSearchPath(folderSearchPath);
  }

  /**
   * Remove decks from the DB whose source file no longer exists in the vault.
   * Cheaper than syncDecks — does not scan or re-parse content.
   * Returns the number of orphan decks deleted.
   */
  async cleanupOrphanedDecks(): Promise<number> {
    // Every deck, listed or not: an untagged note can be deleted too.
    const existingDecks = await this.db.getAllDeckSyncMeta();
    let deleted = 0;
    for (const deck of existingDecks) {
      if (await this.fileIsTrulyGone(deck.filepath)) {
        this.debugLog(`Cleaning up orphaned deck: ${deck.filepath}`);
        await this.db.deleteDeckByFilepath(deck.filepath);
        deleted++;
      }
    }
    return deleted;
  }

  // A deck counts as orphaned only when its file is gone from BOTH the vault's
  // in-memory registry AND the disk. The registry lags on cold startup, right
  // after a burst of imported files, and during iCloud/Dropbox delivery — so
  // trusting it alone would cascade-delete a live deck's cards. If the disk can't
  // be checked, be conservative and treat the file as present (don't delete).
  private async fileIsTrulyGone(filepath: string): Promise<boolean> {
    // Directory decks have no file; their own tables decide when they go.
    if (isDirectoryDeckPath(filepath)) return false;
    if (this.vault.getAbstractFileByPath(filepath) instanceof TFile) return false;
    try {
      if (await this.vault.adapter.exists(filepath)) return false;
    } catch {
      return false;
    }
    return true;
  }

  // Only when the index has read the note and the note has text: a cold index or an undelivered file proves nothing.
  private async lostDeckTag(filepath: string): Promise<boolean> {
    if (isDirectoryDeckPath(filepath) || !filepath.toLowerCase().endsWith(".md")) return false;
    const file = this.vault.getAbstractFileByPath(filepath);
    const metadata = file instanceof TFile ? this.metadataCache.getFileCache(file) : null;
    if (!(file instanceof TFile) || !metadata) return false;
    const baseTag = this.settings?.parsing.deckTag || "#decks";
    if (noteDeckTag(getAllTags(metadata) ?? [], baseTag)) return false;
    try {
      return (await this.vault.read(file)).trim() !== "";
    } catch {
      return false;
    }
  }

  private debugLog(message: string, ...args: unknown[]): void {
    this.logger?.debug(message, ...args);
  }

  private performanceLog(message: string, ...args: unknown[]): void {
    this.logger?.performance(message, ...args);
  }

  /**
   * Scan vault for all decks (files with the configured deck tag)
   */
  scanVaultForDecks(): Map<string, TFile[]> {
    const decksMap = new Map<string, TFile[]>();
    let files = this.vault.getMarkdownFiles();

    // Filter files by folder search path if specified
    files = this.fileFilter.filterFiles(files);
    this.debugLog(`Filtered to ${files.length} files for scanning`);

    this.debugLog(`Scanning ${files.length} markdown files for flashcard tags`);

    for (const file of files) {
      const metadata = this.metadataCache.getFileCache(file);
      if (!metadata) {
        this.debugLog(`No metadata for file: ${file.path}`);
        continue;
      }
      this.debugLog(`Checking file: ${file.path}`);

      // Get all tags using Obsidian's API (includes inline and frontmatter tags)
      const allTags = getAllTags(metadata) || [];
      this.debugLog(`File ${file.path} has tags:`, allTags);

      if (allTags.length === 0) {
        continue;
      }

      const baseTag = this.settings?.parsing.deckTag || "#decks";
      // A note is one deck, filed under the one tag picked for it, the tag a save of the note gives it.
      const deckTag = noteDeckTag(allTags, baseTag);
      this.debugLog(`All tags for ${file.path}:`, allTags);
      this.debugLog(`Deck tag for ${file.path}:`, deckTag);
      if (!deckTag) continue;

      const deckFiles = decksMap.get(deckTag) ?? [];
      deckFiles.push(file);
      decksMap.set(deckTag, deckFiles);
    }

    // Canvas decks: any .canvas file inside the configured folder is auto-tagged
    // with the configured canvas tag. Empty folderPath disables canvas scanning.
    const canvasFolderPath = this.settings?.canvasDecks?.folderPath?.trim() || "";
    if (canvasFolderPath !== "") {
      const canvasTag = this.settings?.canvasDecks?.tagName?.trim() || "#decks/canvas";
      const canvasFiles = this.vault
        .getFiles()
        .filter((f) => f.extension === "canvas");
      const canvasFilter = new FileFilter(canvasFolderPath);
      const filteredCanvas = canvasFilter.filterFiles(canvasFiles);
      this.debugLog(
        `Found ${filteredCanvas.length} canvas files in folder "${canvasFolderPath}" for tag ${canvasTag}`,
      );
      if (filteredCanvas.length > 0) {
        if (!decksMap.has(canvasTag)) {
          decksMap.set(canvasTag, []);
        }
        const bucket = decksMap.get(canvasTag);
        if (bucket) {
          for (const f of filteredCanvas) bucket.push(f);
        }
      }
    }

    this.debugLog(`Found ${decksMap.size} decks:`, Array.from(decksMap.keys()));
    return decksMap;
  }

  /**
   * Sync decks with database
   */
  async syncDecks(): Promise<void> {
    const syncDecksStartTime = performance.now();
    try {
      this.debugLog("Starting deck sync...");
      const decksMap = this.scanVaultForDecks();
      this.debugLog("Decks found in vault:", decksMap);
      const existingDecks = await this.db.getAllDecks();
      this.debugLog("Existing decks in database:", existingDecks);

      // Create a map of existing decks by file path for quick lookup
      const existingDecksByFile = new Map<string, Deck>();
      for (const deck of existingDecks) {
        existingDecksByFile.set(deck.filepath, deck);
      }

      let newDecksCreated = 0;
      let totalFiles = 0;
      const scope = tagScopeFromSettings(this.settings?.parsing);

      this.taggedNotes.clear();
      for (const files of decksMap.values()) for (const file of files) this.taggedNotes.add(file.path);

      // Process each file as its own deck
      for (const [tag, files] of decksMap) {
        for (const file of files) {
          totalFiles++;
          const filePath = file.path;
          const deckName = file.basename; // Use file basename as deck name

          // A deck hidden while its note had no deck tag is taken up again with its cards.
          const existingDeck = existingDecksByFile.get(filePath) ?? (await this.db.getDeckByFilepath(filePath));

          this.debugLog(`Checking file: ${filePath}`);
          this.debugLog(
            `Existing deck found:`,
            existingDeck ? `YES (ID: ${existingDeck.id})` : "NO"
          );

          // The note's frontmatter tags group it alongside its deck tag, so they
          // are refreshed here on every scan rather than behind the flashcard
          // sync's mtime gate — a note whose only edit was a tag would otherwise
          // keep its old grouping until something else made it reparse. Written
          // only on change, so a steady-state scan does no writes.
          const fileTags =
            parseFrontMatterTags(this.metadataCache.getFileCache(file)?.frontmatter ?? null) ?? [];

          if (existingDeck) {
            const fileTagsChanged = !sameTags(existingDeck.fileTags ?? [], fileTags);
            if (fileTagsChanged) {
              await this.db.setDeckFileTags(existingDeck.id, fileTags);
            }

            // Re-resolve profileId from tag mappings to ensure it's current. The
            // deck tag is tried first, so a mapping on it is never overridden by
            // one the note picked up from a flat tag.
            const resolvedProfileId =
              (await this.db.getProfileIdForTags(studyTagsFor({ tag, fileTags }, scope))) ||
              DEFAULT_PROFILE_ID;
            const needsTagUpdate = existingDeck.tag !== tag;
            const needsProfileUpdate = existingDeck.profileId !== resolvedProfileId;

            if (needsTagUpdate || needsProfileUpdate) {
              this.debugLog(
                `Updating deck "${deckName}"${needsTagUpdate ? ` tag: ${existingDeck.tag} → ${tag}` : ""}${needsProfileUpdate ? ` profileId: ${existingDeck.profileId} → ${resolvedProfileId}` : ""}`
              );
              await this.db.updateDeck(existingDeck.id, {
                ...(needsTagUpdate && { tag }),
                ...(needsProfileUpdate && { profileId: resolvedProfileId }),
              });
            } else {
              this.debugLog(
                `Deck "${deckName}" already exists with correct tag and profile, no update needed`
              );
            }
          } else {
            // Create new deck for this file
            // Note: profileId will be auto-assigned by createDeck based on tag mapping
            const deck = {
              id: generateDeckId(filePath),
              name: deckName, // Store clean file name
              filepath: filePath, // Store full file path separately
              tag: tag,
              lastReviewed: null,
            };
            this.debugLog(
              `Creating new deck: "${deckName}" with ID: ${generateDeckId(
                filePath
              )}, tag: ${tag}, filepath: ${filePath}`
            );
            const createdId = await this.createDeckOrReport(deck);
            if (createdId === null) continue;
            if (fileTags.length > 0) {
              await this.db.setDeckFileTags(createdId, fileTags);
              const resolvedProfileId = await this.db.getProfileIdForTags(
                studyTagsFor({ tag, fileTags }, scope)
              );
              if (resolvedProfileId) {
                await this.db.updateDeck(createdId, { profileId: resolvedProfileId });
              }
            }
            newDecksCreated++;
          }
        }
      }

      // Clean up orphaned decks — decks whose source FILE no longer exists.
      // Base this on the vault's file registry (populated at vault load), NOT on
      // the tag scan: at startup the metadata cache is cold, so tagged files are
      // skipped by scanVaultForDecks and would look "orphaned" — deleting live
      // decks (and cascade-deleting their cards). getAbstractFileByPath is
      // reliable before the cache resolves.
      let deletedDecks = 0;
      for (const deck of await this.db.getAllDeckSyncMeta()) {
        if (await this.fileIsTrulyGone(deck.filepath)) {
          this.debugLog(`Deleting orphaned deck: ${deck.filepath}`);
          await this.db.deleteDeckByFilepath(deck.filepath);
          deletedDecks++;
        }
      }

      for (const deck of existingDecks) {
        if (await this.lostDeckTag(deck.filepath)) {
          this.debugLog(`Hiding "${deck.name}": its note has no deck tag`);
          await this.db.updateDeck(deck.id, { tag: UNTAGGED });
        }
      }

      this.debugLog(
        `Deck sync completed. Processed ${totalFiles} files, created ${newDecksCreated} new decks, deleted ${deletedDecks} orphaned decks.`
      );
      const syncDecksTime = performance.now() - syncDecksStartTime;
      this.performanceLog(
        `Deck sync completed successfully in ${formatTime(
          syncDecksTime
        )} (${newDecksCreated} created, ${deletedDecks} deleted)`
      );
    } catch (error) {
      this.debugLog("Error during deck sync:", error);
      throw error; // Re-throw to let caller handle
    }
  }

  /**
   * Parse flashcards from a file
   */
  async parseFlashcardsFromFile(
    file: TFile,
    headerLevel: number | number[] = 2
  ): Promise<ParsedFlashcard[]> {
    const parseStartTime = performance.now();

    // Read and parse content
    const content = await this.vault.read(file);
    const readTime = performance.now() - parseStartTime;

    const parseContentStartTime = performance.now();
    const flashcards = this.parseFlashcardsFromContent(content, headerLevel);
    const parseTime = performance.now() - parseContentStartTime;

    const totalTime = performance.now() - parseStartTime;

    this.performanceLog(
      `Parsed ${flashcards.length} flashcards from ${
        file.path
      } in ${formatTime(totalTime)} (read: ${formatTime(
        readTime
      )}, parse: ${formatTime(parseTime)})`
    );

    return flashcards;
  }

  // Decks already told this session that their headings carry different deck tags.
  private mixedTagDecks = new Set<string>();

  private noticeMixedDeckTags(deckId: string, deckName: string, content: string): void {
    const baseTag = this.settings?.parsing?.deckTag;
    if (!baseTag || this.mixedTagDecks.has(deckId)) return;
    const tags = deckHeadingTags(content, baseTag);
    if (tags.length < 2) return;
    this.mixedTagDecks.add(deckId);
    new Notice(I18n.format(I18n.t.sectionDecks.mixedTags, { deckName, tags: tags.join(", ") }), 10000);
  }

  /** Decks whose note has a deck heading; their notes are read again under the section rule. */
  async rereadSectionDecks(): Promise<Array<{ name: string; lost: number }>> {
    const baseTag = this.settings?.parsing?.deckTag;
    if (!baseTag) return [];
    const reread: Array<{ name: string; lost: number }> = [];
    for (const deck of await this.db.getAllDecks()) {
      if (isDirectoryDeckPath(deck.filepath) || !deck.filepath.toLowerCase().endsWith(".md")) continue;
      const file = this.vault.getAbstractFileByPath(deck.filepath);
      if (!(file instanceof TFile)) continue;
      if (!hasDeckHeading(await this.vault.cachedRead(file), baseTag)) continue;
      const before = await this.db.countTotalCards(deck.id);
      await this.syncFlashcardsForDeck(deck.id, undefined, { force: true, refuseEmptyResult: true });
      reread.push({ name: deck.name, lost: Math.max(0, before - (await this.db.countTotalCards(deck.id))) });
    }
    return reread;
  }

  /** Reads the notes again whose cloze cards may come from a highlight in a code block; returns how many. */
  async rereadCodeBlockClozes(): Promise<number> {
    let reread = 0;
    const deckIds = await decksWithCodeBlockClozes(this.db);
    for (const { id, filepath } of await this.db.getAllDeckSyncMeta()) {
      if (!deckIds.has(id) || isDirectoryDeckPath(filepath)) continue;
      if (!(this.vault.getAbstractFileByPath(filepath) instanceof TFile)) continue;
      await this.syncFlashcardsForDeck(id, undefined, { force: true, refuseEmptyResult: true });
      reread++;
    }
    return reread;
  }

  /**
   * Parse flashcards from content string (delegates to FlashcardParser)
   */
  parseFlashcardsFromContent(
    content: string,
    headerLevel: number | number[] = 2,
    clozeEnabled = false,
    examEnabled = false
  ): ParsedFlashcard[] {
    return FlashcardParser.parseFlashcardsFromContent(content, {
      headerLevels: headerLevel,
      cloze: clozeEnabled,
      exam: examEnabled,
    });
  }

  /**
   * Sync flashcards for a specific deck - now delegates to worker.
   *
   * Mtime gate: skips the parse + DB write entirely when the source file's
   * stat.mtime is at or below the value we recorded on the last successful
   * sync. Pass `{ force: true }` to bypass (used by profile-driven reparses
   * and the manual force-full-resync command). Without the gate, every focus
   * event and every unrelated UI refresh would re-read + re-parse every
   * tagged file in the vault.
   */
  // Deck ids whose file changed since last sync (mtime gate, one bulk read). Stale = newer mtime, never-synced, or missing file.
  async getStaleDeckIds(): Promise<Set<string>> {
    const meta = await this.db.getAllDeckSyncMeta();
    const stale = new Set<string>();
    for (const { id, filepath, lastSyncedMtime } of meta) {
      if (isDirectoryDeckPath(filepath)) continue;
      const file = this.vault.getAbstractFileByPath(filepath);
      if (!(file instanceof TFile)) {
        stale.add(id);
        continue;
      }
      if (lastSyncedMtime <= 0 || file.stat.mtime > lastSyncedMtime) {
        stale.add(id);
      }
    }
    for (const id of await this.notePositionsPending()) stale.add(id);
    return stale;
  }

  // Note decks studied in note order whose cards have no place yet; each is parsed once more.
  private async notePositionsPending(deckId?: string): Promise<Set<string>> {
    try {
      const rows = deckId
        ? await this.db.querySql(NOTE_ORDER_PENDING_DECK_SQL, [deckId])
        : await this.db.querySql(NOTE_ORDER_PENDING_DECKS_SQL, []);
      return new Set(rows.filter((row) => !isDirectoryDeckPath(String(row[1]))).map((row) => String(row[0])));
    } catch {
      return new Set();
    }
  }

  // Resolves false when the deck's rows may not match its note: no deck, no file, or an empty parse refused.
  async syncFlashcardsForDeck(
    deckId: string,
    progressTracker?: ProgressTracker,
    options: {
      force?: boolean;
      // Receives the worker's within-deck progress (0-100) so callers can show
      // movement during a long deck instead of a frozen per-deck percentage.
      onProgress?: (progress: number, message?: string) => void;
      // The note is unchanged since its last sync, so an empty parse keeps the cards.
      refuseEmptyResult?: boolean;
    } = {}
  ): Promise<boolean> {
    const deckSyncStartTime = performance.now();
    this.debugLog(`Syncing flashcards for deck ID: ${deckId}`);

    const deck = await this.db.getDeckWithProfile(deckId);
    if (!deck) {
      this.debugLog(`No deck found for ID: ${deckId}`);
      return false;
    }
    this.debugLog(
      `Found deck ID: ${deck.id}, name: ${deck.name}, filepath: ${deck.filepath}`
    );

    const file = this.vault.getAbstractFileByPath(deck.filepath);
    if (!file || !(file instanceof TFile)) return false;

    // mtime gate
    const fileMtime = file.stat.mtime;
    if (!options.force) {
      const lastSyncedMtime = await this.db.getDeckLastSyncedMtime(deckId);
      if (lastSyncedMtime > 0 && fileMtime <= lastSyncedMtime) {
        // Self-heal: a deck stuck at 0 cards (e.g. from a prior wrongful wipe)
        // whose file is unchanged would stay empty forever behind this gate.
        // Re-parse when the DB shows 0 cards; otherwise skip as usual.
        const positionsPending = (await this.notePositionsPending(deckId)).size > 0;
        if (!positionsPending && (await this.db.countTotalCards(deckId)) > 0) {
          this.debugLog(
            `Skipping sync for ${deck.name}: file mtime ${fileMtime} <= last_synced_mtime ${lastSyncedMtime}`
          );
          return true;
        }
        this.debugLog(
          positionsPending
            ? `${deck.name} is studied in note order but has unplaced cards — re-syncing once`
            : `Self-heal: ${deck.name} has 0 cards but file unchanged — re-syncing`
        );
      }
    }

    // Read file content - this stays in DeckManager
    const fileContent = await this.vault.read(file);
    const fileTitle = file.basename.replace(/\.md$/i, "");

    // Create progress callback from ProgressTracker + caller's onProgress
    const progressCallback =
      progressTracker || options.onProgress
        ? (progress: number, message?: string) => {
            progressTracker?.update(message || "Processing...", progress);
            options.onProgress?.(progress, message);
          }
        : undefined;

    // Use unified sync method - implementation handles worker vs main thread
    let matchesNote = false;
    try {
      const fileMeta = this.metadataCache.getFileCache(file);
      const reverseCards = fileMeta?.frontmatter?.reverse === true;

      // Persist the deck file's tags for file-level (Tier 2) template binding.
      // Only frontmatter tags are deck-wide; inline #tags on a section stay
      // scoped to that section's cards (Tier 1), so a tag on one header doesn't
      // bind its template to the whole file's tables.
      const fileTags = parseFrontMatterTags(fileMeta?.frontmatter ?? null) ?? [];
      await this.db.setDeckFileTags(deck.id, fileTags);

      const parsing = this.settings?.parsing;
      const result = await this.db.syncFlashcardsForDeck(
        {
          deckId: deck.id,
          deckName: deck.name,
          deckFilepath: deck.filepath,
          deckConfig: deck.profile,
          fileContent: fileContent,
          fileTitle: fileTitle,
          reverseCards,
          parseOptions: parseOptionsFor(deck.profile, parsing, { fileTitle }),
          clozeEnabled: deck.profile.clozeEnabled,
          examEnabled: deck.profile.examEnabled ?? false,
          canvasSpatialCards: this.settings?.canvasDecks?.spatialCards !== false,
          refuseEmptyResult: options.refuseEmptyResult,
        },
        progressCallback
      );
      this.noticeMixedDeckTags(deck.id, deck.name, fileContent);

      const collisions = result.idCollisions ?? [];
      const duplicates = result.duplicatesSkipped - collisions.length;
      if (duplicates > 0) {
        this.debugLog(
          `⚠️ Deck "${deck.name}" has ${duplicates} duplicate flashcard(s) with the same front text. Only the first occurrence was kept.`
        );
        if (this.settings?.ui?.enableNotices) {
          new Notice(
            `⚠️ Deck "${deck.name}" has ${duplicates} duplicate flashcard(s) with the same front text. Only the first occurrence was kept.`,
            8000
          );
        }
      }
      // A collision drops a different card, so it is shown whatever the notice setting.
      for (const collision of collisions) {
        const message = I18n.format(I18n.t.notices.idCollision, {
          deckName: deck.name,
          first: collision.fronts[0],
          second: collision.fronts[1],
        });
        this.debugLog(message);
        new Notice(message, 12000);
      }

      if (result.parsedCount > MAX_FLASHCARDS_PER_DECK) {
        this.debugLog(
          `⚠️ Deck "${deck.name}" exceeds flashcard limit. ${
            result.parsedCount - MAX_FLASHCARDS_PER_DECK
          } flashcards will be skipped.`
        );
        if (this.settings?.ui?.enableNotices) {
          new Notice(
            `⚠️ Deck "${deck.name}" has ${result.parsedCount} flashcards. Only processing first ${MAX_FLASHCARDS_PER_DECK} for performance.`,
            8000
          );
        }
      }

      const totalDeckSyncTime = performance.now() - deckSyncStartTime;
      this.performanceLog(
        `Sync completed for deck: ${deck.name} in ${formatTime(
          totalDeckSyncTime
        )} (${result.parsedCount} flashcards, ${
          result.operationsCount
        } operations)`
      );

      // Stamp the mtime gate. Only after the sync succeeded — if anything
      // above threw, we want the next sync to retry (mtime stays unchanged
      // so the gate condition `fileMtime > lastSyncedMtime` is satisfied
      // and parse happens again next time). Also skip stamping when the sync
      // aborted on an empty parse (cards preserved) so the gate can't lock in a
      // stuck state — the next sync re-attempts once the read/config resolves.
      if (!result.skippedEmptyParse) {
        await this.db.setDeckLastSyncedMtime(deck.id, fileMtime);
      }
      matchesNote = !result.skippedEmptyParse;

      // Check for duplicates after sync
      try {
        this.debugLog(`Checking for duplicates in deck: ${deck.name}`);
        await this.checkForDuplicatesInDeck(deck.id);
        this.debugLog(`Duplicate check completed for deck: ${deck.name}`);
      } catch (error) {
        console.error(`Failed to check duplicates for ${deck.name}:`, error);
      }
    } catch (error) {
      console.error(`Sync failed for ${deck.name}:`, error);
      throw error;
    }

    await yieldToUI();
    return matchesNote;
  }

  /**
   * Create deck for a single file without running full sync
   */
  async createDeckForFile(filePath: string, tag: string): Promise<void> {
    this.taggedNotes.add(filePath);
    const file = this.vault.getAbstractFileByPath(filePath);
    if (!file || !(file instanceof TFile)) return;

    const deckName = file.basename;
    const existingDeck = await this.db.getDeckByFilepath(filePath);

    if (!existingDeck) {
      // Create new deck for this file
      // Note: profileId will be auto-assigned by createDeck based on tag mapping
      const deck = {
        id: generateDeckId(filePath),
        name: deckName,
        filepath: filePath,
        tag: tag,
        lastReviewed: null,
      };

      this.debugLog(
        `Creating new deck: "${deckName}" with ID: ${generateDeckId(
          filePath
        )}, tag: ${tag}, filepath: ${filePath}`
      );
      await this.createDeckOrReport(deck);
    }
  }

  // Null when another note's deck already holds the id; that note keeps it.
  private async createDeckOrReport(
    deck: Omit<Deck, "created" | "modified" | "profileId">
  ): Promise<string | null> {
    try {
      return await this.db.createDeck(deck);
    } catch (error) {
      if (!(error instanceof DeckIdCollisionError)) throw error;
      const message = I18n.format(I18n.t.notices.deckIdCollision, {
        path: error.filepath,
        other: error.heldBy,
      });
      this.debugLog(message);
      if (!this.reportedDeckIdCollisions.has(error.filepath)) {
        this.reportedDeckIdCollisions.add(error.filepath);
        new Notice(message, 12000);
      }
      return null;
    }
  }

  /**
   * Extract deck name from files (use the first file's name)
   */
  public extractDeckNameFromFiles(files: TFile[]): string {
    if (files.length === 0) {
      return "General";
    }

    // Use the first file's basename (without extension) as deck name
    const firstFile = files[0];
    return firstFile.basename;
  }

  /**
   * Check for duplicate flashcards in a deck and warn the user
   */
  async checkForDuplicatesInDeck(deckId: string): Promise<void> {
    const existingFlashcards = await this.db.getFlashcardsByDeck(deckId);
    const frontTextMap = new Map<string, Flashcard[]>();

    // Group flashcards by front text (skip cloze cards — they share front text by design)
    for (const card of existingFlashcards) {
      if (card.type === "cloze" || card.type === "image-occlusion") continue;
      const normalizedFront = card.front.trim().toLowerCase();
      if (!frontTextMap.has(normalizedFront)) {
        frontTextMap.set(normalizedFront, []);
      }
      frontTextMap.get(normalizedFront)?.push(card);
    }

    // Find and warn about duplicates
    const deck = await this.db.getDeckById(deckId);
    const deckName = deck?.name || "Unknown Deck";

    for (const [, cards] of frontTextMap) {
      if (cards.length > 1) {
        if (this.settings?.ui?.enableNotices) {
          new Notice(
            `⚠️ Found ${
              cards.length
            } duplicate flashcards in "${deckName}": "${cards[0].front.substring(
              0,
              50
            )}${
              cards[0].front.length > 50 ? "..." : ""
            }". Consider removing duplicates to avoid confusion.`,
            10000
          );
        }
        this.debugLog(
          `Duplicate flashcards found in deck "${deckName}": "${cards[0].front}" (${cards.length} copies)`
        );
      }
    }
  }

  /**
   * Update deck IDs for all flashcards when a deck ID changes (e.g., file rename)
   */
  async updateFlashcardDeckIds(
    oldDeckId: string,
    newDeckId: string
  ): Promise<void> {
    this.debugLog(
      `Updating flashcard deck IDs from ${oldDeckId} to ${newDeckId}`
    );
    await this.db.updateFlashcardDeckIds(oldDeckId, newDeckId);
  }

  /**
   * Get statistics for a single deck
   */
  /**
   * Cards (new + review) still allowed today under the global daily cap across
   * ALL decks. `Infinity` when the cap is disabled or set to 0. Also exposed for
   * the deck list header via getGlobalDailyCapStatus().
   */
  private async globalDailyRemaining(): Promise<number> {
    const r = this.settings?.review;
    if (!r?.hasGlobalReviewCap || !(r.globalReviewCapAmount > 0)) return Infinity;
    const done = await this.db.countCardsStudiedTodayAllDecks(r.nextDayStartsAt);
    return Math.max(0, r.globalReviewCapAmount - done);
  }

  /** Global daily-cap status for the deck list header; null when disabled. */
  async getGlobalDailyCapStatus(): Promise<{ done: number; cap: number } | null> {
    const r = this.settings?.review;
    if (!r?.hasGlobalReviewCap || !(r.globalReviewCapAmount > 0)) return null;
    const done = await this.db.countCardsStudiedTodayAllDecks(r.nextDayStartsAt);
    return { done, cap: r.globalReviewCapAmount };
  }

  /** What the last stats read saw of each deck, so decks studied together can be counted without a query. */
  private dayInputs: {
    raw: Map<string, RawCounts>;
    profiles: Map<string, DeckProfile>;
    studied: Map<string, StudiedToday>;
    globalRemaining: number;
  } | null = null;

  /** New and due cards of decks studied together, each within its own limits, under the global cap. */
  countDecks(deckIds: readonly string[]): RawCounts | undefined {
    const inputs = this.dayInputs;
    if (!inputs) return undefined;
    const counts = groupDayCounts({ deckIds }, inputs.raw, inputs.profiles, inputs.studied);
    return applyGlobalClamp(counts, inputs.globalRemaining);
  }

  async getDeckStats(
    deckId: string,
    respectDailyLimits = true,
    globalDailyRemaining = Infinity
  ): Promise<DeckStats> {
    // Get basic deck stats
    const totalCards = await this.db.countTotalCards(deckId);
    const newCards = await this.db.countNewCards(deckId);
    const dueCards = await this.db.countDueCards(deckId);
    // Count mature cards via SQL — avoids serializing every card across the
    // worker boundary just to filter by state/interval.
    const matureCount = await this.db.countMatureCards(deckId);

    let counts: RawCounts = { newCount: newCards, dueCount: dueCards };
    this.dayInputs?.raw.set(deckId, counts);

    // Apply per-deck daily limits if requested.
    if (respectDailyLimits) {
      const deck = await this.db.getDeckWithProfile(deckId);
      if (deck) {
        const dailyCounts = await this.db.getDailyReviewCounts(deckId);
        counts = applyDeckDailyLimits(counts, deck.profile, dailyCounts);
        this.dayInputs?.profiles.set(deckId, deck.profile);
        this.dayInputs?.studied.set(deckId, dailyCounts);
      }
    }

    // Clamp by the shared global daily cap (no-op when Infinity).
    counts = applyGlobalClamp(counts, globalDailyRemaining);

    return {
      deckId,
      newCount: counts.newCount,
      dueCount: counts.dueCount,
      totalCount: totalCards,
      matureCount,
    };
  }

  /**
   * Get statistics for a deck group (aggregates stats from all decks in the group)
   */
  async getDeckGroupStats(
    deckGroup: DeckGroup,
    globalDailyRemaining = Infinity
  ): Promise<DeckStats> {
    let totalCount = 0;
    let totalMature = 0;
    const raw = new Map<string, RawCounts>();
    const profiles = new Map<string, DeckProfile>();
    const studied = new Map<string, StudiedToday>();
    for (const deckId of deckGroup.deckIds) {
      const stats = await this.getDeckStats(deckId, false);
      raw.set(deckId, { newCount: stats.newCount, dueCount: stats.dueCount });
      totalCount += stats.totalCount;
      totalMature += stats.matureCount;
      const deck = await this.db.getDeckWithProfile(deckId);
      if (!deck) continue;
      profiles.set(deckId, deck.profile);
      studied.set(deckId, await this.db.getDailyReviewCounts(deckId));
    }

    // Counted as the group's review serves them, then clamped once by the shared global cap.
    const clamped = applyGlobalClamp(groupDayCounts(deckGroup, raw, profiles, studied), globalDailyRemaining);

    return {
      deckId: generateDeckGroupId(deckGroup.tag),
      newCount: clamped.newCount,
      dueCount: clamped.dueCount,
      totalCount: totalCount,
      matureCount: totalMature,
    };
  }

  /**
   * Get all deck stats (file decks + tag groups) as a Map. Uses batched
   * aggregate queries (GROUP BY deck_id) instead of ~7 queries per deck: the
   * whole refresh is ~4 worker round-trips regardless of deck/group count.
   * Per-deck limit + global-cap math runs in JS; group stats are summed in
   * memory from the per-deck results (no re-query of member decks).
   */
  async getAllDeckStatsMap(): Promise<Map<string, DeckStats>> {
    const tagGroupService = new TagGroupService(this.db, () =>
      tagScopeFromSettings(this.settings?.parsing)
    );
    const statsMap = new Map<string, DeckStats>();
    const nextDayStartsAt = this.settings?.review.nextDayStartsAt ?? 4;

    // Four aggregate queries for the whole vault (was 3 + ~7 per deck).
    const [decksWithProfiles, cardStatsRows, dailyRows, globalDailyRemaining] =
      await Promise.all([
        this.db.getAllDecksWithProfiles(),
        this.db.getDeckCardStatsBatch(),
        this.db.getDailyReviewCountsBatch(nextDayStartsAt),
        this.globalDailyRemaining(),
      ]);

    const cardStatsById = new Map(cardStatsRows.map((r) => [r.deckId, r]));
    const dailyById = new Map(dailyRows.map((r) => [r.deckId, r]));

    // Per-deck stats BEFORE the global clamp — reused for group summation.
    const perDeck = new Map<
      string,
      { newCount: number; dueCount: number; totalCount: number; matureCount: number }
    >();

    for (const deck of decksWithProfiles) {
      const cs = cardStatsById.get(deck.id);
      const raw: RawCounts = {
        newCount: cs?.newCount ?? 0,
        dueCount: cs?.dueCount ?? 0,
      };
      const daily = dailyById.get(deck.id) ?? { newCount: 0, reviewCount: 0 };
      const limited = applyDeckDailyLimits(raw, deck.profile, daily);
      const totalCount = cs?.total ?? 0;
      const matureCount = cs?.matureCount ?? 0;
      perDeck.set(deck.id, { ...limited, totalCount, matureCount });

      const clamped = applyGlobalClamp(limited, globalDailyRemaining);
      statsMap.set(deck.id, {
        deckId: deck.id,
        newCount: clamped.newCount,
        dueCount: clamped.dueCount,
        totalCount,
        matureCount,
      });
    }

    // Tag groups: counted as their review serves them (shared allowances once), then clamped once.
    const tagGroups = await tagGroupService.aggregateByTag(decksWithProfiles);
    const rawById = new Map<string, RawCounts>(
      cardStatsRows.map((r) => [r.deckId, { newCount: r.newCount, dueCount: r.dueCount }])
    );
    const profileById = new Map(decksWithProfiles.map((deck) => [deck.id, deck.profile]));
    this.dayInputs = { raw: rawById, profiles: profileById, studied: dailyById, globalRemaining: globalDailyRemaining };
    for (const g of tagGroups) {
      let totalCount = 0;
      let totalMature = 0;
      for (const deckId of g.deckIds) {
        const pd = perDeck.get(deckId);
        if (!pd) continue;
        totalCount += pd.totalCount;
        totalMature += pd.matureCount;
      }
      const clamped = applyGlobalClamp(
        groupDayCounts(g, rawById, profileById, dailyById),
        globalDailyRemaining
      );
      const groupId = generateDeckGroupId(g.tag);
      statsMap.set(groupId, {
        deckId: groupId,
        newCount: clamped.newCount,
        dueCount: clamped.dueCount,
        totalCount,
        matureCount: totalMature,
      });
    }

    return statsMap;
  }
}
