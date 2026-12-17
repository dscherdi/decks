import { getAllTags, normalizePath, TFile, type App } from "obsidian";
import {
  DEFAULT_PROFILE_ID,
  I18n,
  LibraryCopyError,
  cardContentFromRow,
  isOwnDirectoryPackage,
  parseDpkgManifest,
  parseHeaderLevels,
  pickProfileMapping,
  planLibraryCopy,
  type DirectoryDeckRecord,
  type LibraryCopyDeck,
  type SqlRecord,
} from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DecksSettings } from "../settings";
import type { DeckSynchronizer } from "./DeckSynchronizer";
import type { DirectoryService } from "./DirectoryService";
import type { Logger } from "../utils/logging";

/** `written` says notes were made though the library copy stays, so the copy is not to be tried again as is. */
export type LibraryCopyResult = { ok: true; folder: string } | { ok: false; error: string; written: boolean };

const CHUNK = 400;

/** Writes an own library package as notes, moves its history to them and removes the library copy. */
const INDEX_STALL_MS = 3000;
const INDEX_POLL_MS = 50;

export class LibraryCopyService {
  constructor(
    private app: App,
    private db: IDatabaseService,
    private deckSynchronizer: DeckSynchronizer,
    private settings: DecksSettings,
    private directory: DirectoryService,
    private logger: Logger,
    private templateSync?: { syncFile(file: TFile): Promise<void> },
    private saveSettings?: () => Promise<void>
  ) {}

  /** The package's name, as the folder offered by default. */
  async defaultFolder(packageId: string): Promise<string> {
    return (await this.record(packageId))?.title ?? "";
  }

  async copy(packageId: string, folderInput: string): Promise<LibraryCopyResult> {
    const t = I18n.t.directory;
    const folder = normalizePath(folderInput.trim());
    if (!folderInput.trim() || folder === "/") return { ok: false, error: t.copyNoFolder, written: false };
    const record = await this.record(packageId);
    if (!record || !isOwnDirectoryPackage(record)) {
      return { ok: false, error: I18n.format(t.copyFailed, { error: packageId }), written: false };
    }

    let written = false;
    this.deckSynchronizer.isMigrating = true;
    try {
      const plan = planLibraryCopy(await this.decks(record), await this.db.getDirectoryTemplates(packageId), {
        folder,
        deckTag: this.settings.parsing.deckTag,
        headerLevel: await this.headerLevel(),
      });
      await this.copyMedia(plan.media.map((ref) => `${ref.sha256}.${ref.ext}`), plan.mediaFolder);
      await this.writeTemplates(plan.templates, folder);
      for (const note of plan.notes) {
        await this.createNote(note.path, note.content);
        written = true;
      }
      await this.waitForIndexed(plan.notes.map((note) => note.path));
      await this.deckSynchronizer.sync({ showProgress: false });

      const missing = await this.missingCards(plan.links.map((link) => link.to));
      if (missing > 0) {
        const error = I18n.format(t.copyIncomplete, { count: missing, title: record.title, folder });
        return { ok: false, error, written };
      }
      await this.db.finishLibraryCopy(packageId, plan.links);
      return { ok: true, folder };
    } catch (error) {
      if (error instanceof LibraryCopyError && error.code === "unsupported") {
        return { ok: false, error: t.copyUnsupported, written };
      }
      this.logger.error("Copy to notes failed", error);
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: I18n.format(t.copyFailed, { error: message }), written };
    } finally {
      this.deckSynchronizer.isMigrating = false;
    }
  }

  // Deck discovery reads tags from the metadata cache, which trails a write.
  private async waitForIndexed(paths: string[]): Promise<void> {
    const tag = `#${this.settings.parsing.deckTag.replace(/^#/, "")}`;
    const indexed = (path: string): boolean => {
      const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (!(file instanceof TFile)) return false;
      return (getAllTags(this.app.metadataCache.getFileCache(file) ?? {}) ?? []).some((t) => t.startsWith(tag));
    };
    let pending = paths;
    let progressAt = Date.now();
    while (pending.length > 0 && Date.now() - progressAt <= INDEX_STALL_MS) {
      const left = pending.filter((path) => !indexed(path));
      if (left.length < pending.length) progressAt = Date.now();
      pending = left;
      if (pending.length > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, INDEX_POLL_MS));
    }
  }

  private async record(packageId: string): Promise<DirectoryDeckRecord | null> {
    return (await this.db.listDirectoryDecks()).find((candidate) => candidate.id === packageId) ?? null;
  }

  private async decks(record: DirectoryDeckRecord): Promise<LibraryCopyDeck[]> {
    const out: LibraryCopyDeck[] = [];
    for (const deck of parseDpkgManifest(record.manifestJson).decks) {
      const rows = await this.db.querySql<SqlRecord>(
        "SELECT * FROM directory_cards WHERE directory_deck_id = ? AND deck_key = ? ORDER BY position",
        [record.id, deck.key],
        { asObject: true }
      );
      out.push({ title: deck.key === "" ? record.title : deck.title, cards: rows.map((row, index) => cardContentFromRow(row, index)) });
    }
    return out;
  }

  // The level the notes' profile reads cards at, as their deck tag maps it.
  private async headerLevel(): Promise<number> {
    const mapped = pickProfileMapping(await this.db.getAllTagMappings(), [this.settings.parsing.deckTag]);
    const profile = (await this.db.getProfileById(mapped ?? DEFAULT_PROFILE_ID)) ?? (await this.db.getDefaultProfile());
    return parseHeaderLevels(profile).find((level) => level > 0) ?? 2;
  }

  private async copyMedia(names: string[], target: string): Promise<void> {
    if (names.length === 0) return;
    const adapter = this.app.vault.adapter;
    await this.ensureFolder(target);
    for (const name of names) {
      const from = `${this.directory.mediaFolder}/${name}`;
      const to = normalizePath(`${target}/${name}`);
      try {
        if ((await adapter.exists(to)) || !(await adapter.exists(from))) continue;
        await adapter.writeBinary(to, await adapter.readBinary(from));
      } catch (error) {
        this.logger.debug("Could not copy library media", name, error);
      }
    }
  }

  // Templates go where the vault keeps them; one already there under the name is left alone.
  private async writeTemplates(files: Array<{ name: string; content: string }>, folder: string): Promise<void> {
    if (files.length === 0) return;
    let templateFolder = this.settings.templates?.templateFolder?.trim();
    if (!templateFolder) {
      templateFolder = normalizePath(`${folder}/_templates`);
      this.settings.templates.templateFolder = templateFolder;
      await this.saveSettings?.();
    }
    await this.ensureFolder(templateFolder);
    for (const file of files) {
      const path = normalizePath(`${templateFolder}/${file.name}`);
      if (this.app.vault.getAbstractFileByPath(path)) continue;
      const created = await this.app.vault.create(path, file.content);
      await this.templateSync?.syncFile(created);
    }
  }

  // A note already at the path keeps it; the copy takes the next free name.
  private async createNote(path: string, content: string): Promise<void> {
    const stem = path.replace(/\.md$/i, "");
    let target = normalizePath(path);
    for (let n = 2; this.app.vault.getAbstractFileByPath(target); n++) target = normalizePath(`${stem} ${n}.md`);
    await this.ensureFolder(target.slice(0, Math.max(0, target.lastIndexOf("/"))));
    await this.app.vault.create(target, content);
  }

  private async missingCards(ids: string[]): Promise<number> {
    const wanted = [...new Set(ids)];
    let found = 0;
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const chunk = wanted.slice(i, i + CHUNK);
      const rows = await this.db.querySql<{ n: number }>(
        `SELECT COUNT(*) AS n FROM flashcards WHERE id IN (${chunk.map(() => "?").join(",")})`,
        chunk,
        { asObject: true }
      );
      found += rows[0]?.n ?? 0;
    }
    return wanted.length - found;
  }

  private async ensureFolder(folder: string): Promise<void> {
    let current = "";
    for (const segment of folder.split("/").filter((part) => part.length > 0)) {
      current = current ? `${current}/${segment}` : segment;
      if (!(await this.app.vault.adapter.exists(current))) await this.app.vault.createFolder(current);
    }
  }
}
