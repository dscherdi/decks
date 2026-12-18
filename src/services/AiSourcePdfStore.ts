import { arrayBufferToBase64, type DataAdapter } from "obsidian";
import { vectorFileIdOf, type ReadingVectorStore, type RefactorImage } from "@decks/core";
import { hashPdf } from "../utils/pdf";
import { imageMime } from "../utils/attachments";

/** The folder syncs with the vault, so a session can arrive after its copy; only old strays go. */
export const PRUNE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Copies of PDFs attached to AI sessions from outside the vault, by hash, so a
 * resumed session gets its source back. They live in a vault folder shared with the DecksMD app.
 */
export class AiSourcePdfStore {
  constructor(
    private readonly adapter: Pick<
      DataAdapter,
      "exists" | "stat" | "mkdir" | "writeBinary" | "readBinary" | "list" | "remove" | "read" | "write"
    >,
    private readonly dir: string,
  ) {}

  /** Hashes kept during this run: their sessions may not be stored yet. */
  private readonly keptThisRun = new Set<string>();

  private pathFor(hash: string): string {
    return `${this.dir}/${hash}.pdf`;
  }

  /** Keep a copy; a complete one already kept under that hash is left as it is. */
  async keep(hash: string, bytes: ArrayBuffer): Promise<void> {
    this.keptThisRun.add(hash);
    const path = this.pathFor(hash);
    const existing = await this.adapter.stat(path);
    if (existing?.size === bytes.byteLength) return;
    if (!(await this.adapter.exists(this.dir))) await this.adapter.mkdir(this.dir);
    await this.adapter.writeBinary(path, bytes);
  }

  /** Keep a photo of a notebook's photo source as `<hash>.jpg`, the name the app uses too. */
  async keepImage(hash: string, bytes: ArrayBuffer): Promise<void> {
    this.keptThisRun.add(hash);
    const path = `${this.dir}/${hash}.jpg`;
    if ((await this.adapter.stat(path))?.size === bytes.byteLength) return;
    if (!(await this.adapter.exists(this.dir))) await this.adapter.mkdir(this.dir);
    await this.adapter.writeBinary(path, bytes);
  }

  /** A kept photo, or null when it is gone. */
  async readImage(hash: string): Promise<RefactorImage | null> {
    const path = `${this.dir}/${hash}.jpg`;
    try {
      if (!(await this.adapter.exists(path))) return null;
      return { mimeType: "image/jpeg", dataBase64: arrayBufferToBase64(await this.adapter.readBinary(path)) };
    } catch {
      return null;
    }
  }

  /** The kept copy, or null when there is none or it is no longer that document. */
  async read(hash: string): Promise<ArrayBuffer | null> {
    const path = this.pathFor(hash);
    try {
      if (!(await this.adapter.exists(path))) return null;
      const bytes = await this.adapter.readBinary(path);
      return hashPdf(bytes) === hash ? bytes : null;
    } catch {
      return null;
    }
  }

  /** Delete old copies whose hash is not in `keep`. Returns how many went. */
  async prune(keep: ReadonlySet<string>, now = Date.now()): Promise<number> {
    let files: string[];
    try {
      if (!(await this.adapter.exists(this.dir))) return 0;
      files = (await this.adapter.list(this.dir)).files;
    } catch {
      return 0;
    }
    let removed = 0;
    for (const path of files) {
      const name = path.slice(path.lastIndexOf("/") + 1);
      const dot = name.lastIndexOf(".");
      const extension = name.slice(dot + 1).toLowerCase();
      const vectorsOf = vectorFileIdOf(name);
      const hash = vectorsOf ?? name.slice(0, dot);
      if (vectorsOf === null && extension !== "pdf" && !imageMime(extension)) continue;
      if (dot <= 0 || keep.has(hash) || this.keptThisRun.has(hash)) continue;
      try {
        const stat = await this.adapter.stat(path);
        if (!stat || now - stat.mtime < PRUNE_AFTER_MS) continue;
        await this.adapter.remove(path);
        removed++;
      } catch {
        // A copy that cannot be removed now is tried again on the next start.
      }
    }
    return removed;
  }

  /** Chat's vectors files (`<id>.<space>.vectors.json`), beside the kept PDFs. */
  readonly vectors: ReadingVectorStore = {
    list: async (prefix) => {
      if (!(await this.adapter.exists(this.dir))) return [];
      const { files } = await this.adapter.list(this.dir);
      return files.map((path) => path.slice(path.lastIndexOf("/") + 1)).filter((name) => name.startsWith(prefix));
    },
    read: async (name) => {
      const path = `${this.dir}/${name}`;
      return (await this.adapter.exists(path)) ? this.adapter.read(path) : null;
    },
    write: async (name, text) => {
      if (!(await this.adapter.exists(this.dir))) await this.adapter.mkdir(this.dir);
      await this.adapter.write(`${this.dir}/${name}`, text);
    },
    remove: async (name) => {
      await this.adapter.remove(`${this.dir}/${name}`);
    },
  };
}
