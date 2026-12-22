import { type App, TFile, arrayBufferToBase64 } from "obsidian";
import {
  ESTIMATED_PAGE_CHARS,
  hashImage,
  noteUnits,
  sourceKeyFor,
  sourceTitle,
  textSourceKey,
  type AiNotebookSource,
  type ChunkUnit,
  type DeckSource,
  type OcrRunner,
  type PdfParseMode,
  type ReadingUnit,
  type RefactorImage,
  type SourceUnit,
} from "@decks/core";
import {
  buildSectionContent,
  buildSectionPages,
  extractOutline,
  hashPdf,
  loadPdf,
  pagesForSelection,
  sectionsForSelection,
  type ChapterNode,
  type PdfDoc,
} from "../utils/pdf";
import { readImageAsBase64 } from "../utils/attachments";

export type SourceStatus = "loading" | "ready" | "missing" | "failed";

/** What this device has of a source right now. */
export interface LoadedSource {
  status: SourceStatus;
  chapters: ChapterNode[];
  numPages: number;
  text: string;
  /** Photos: the vault paths that were found. */
  images: number;
}

const EMPTY: LoadedSource = {
  status: "loading",
  chapters: [],
  numPages: 0,
  text: "",
  images: 0,
};

export interface SourceStoreDeps {
  app: App;
  /** A scope's cards as they are now, or null once it is gone. */
  readDeck: (scope: string) => Promise<DeckSource | null>;
  /** A copy of a PDF from outside the vault, by hash. */
  keepSourcePdf?: (hash: string, bytes: ArrayBuffer) => Promise<void>;
  readSourcePdf?: (hash: string) => Promise<ArrayBuffer | null>;
  /** A copy of a photo from outside the vault, by hash. */
  keepSourceImage?: (hash: string, bytes: ArrayBuffer) => Promise<void>;
  readSourceImage?: (hash: string) => Promise<RefactorImage | null>;
  ownerDocument?: () => Document | undefined;
}

/** Longest edge kept for a photo from outside the vault, as the app keeps them. */
const PHOTO_MAX_EDGE_PX = 1600;

/** A photo id is a vault path, or the `hashImage` of a kept copy (`<hash>.jpg`). */
function isKeptPhotoId(id: string): boolean {
  return /^img_[0-9a-z]+_[0-9a-z]+$/.test(id);
}

/** Decode a photo, shrink it to the cap and re-encode it as JPEG, like the app's photos. */
async function photoAsJpeg(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, PHOTO_MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale))
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return await blob.arrayBuffer();
  } finally {
    bitmap.close();
  }
}

/** The sources of the open notebook as this vault has them; parsed PDFs and photo bytes stay outside the reactive state. */
export class SourceStore {
  loaded = $state<Record<string, LoadedSource>>({});
  /** Decks by source key. Raw: a deck is replaced whole and may hold thousands of cards. */
  private decks = $state.raw<Record<string, DeckSource>>({});
  private docs = new Map<string, PdfDoc>();
  private images = new Map<string, RefactorImage[]>();
  /** Page texts read for chat, by source, reading mode and the pages in use. */
  private pageTexts = new Map<string, Array<{ page: number; text: string }>>();

  constructor(private readonly deps: SourceStoreDeps) {}

  /** A deck source's cards as last read. */
  deck(key: string): DeckSource | null {
    return this.decks[key] ?? null;
  }

  /** Read a deck's cards again; null when its scope no longer exists. */
  async loadDeck(key: string): Promise<DeckSource | null> {
    const deck = await this.deps.readDeck(key);
    if (deck) this.decks = { ...this.decks, [key]: deck };
    else this.dropDeck(key);
    this.set(key, { status: deck ? "ready" : "missing" });
    return deck;
  }

  private dropDeck(key: string): void {
    if (this.decks[key]) this.decks = Object.fromEntries(Object.entries(this.decks).filter(([k]) => k !== key));
  }

  get(key: string): LoadedSource {
    return this.loaded[key] ?? EMPTY;
  }

  doc(key: string): PdfDoc | null {
    return this.docs.get(key) ?? null;
  }

  private set(key: string, patch: Partial<LoadedSource>): void {
    this.loaded = {
      ...this.loaded,
      [key]: { ...(this.loaded[key] ?? EMPTY), ...patch },
    };
  }

  /** A PDF from its bytes: a vault file keeps its path, one from outside is kept by hash. */
  async addPdf(
    bytes: ArrayBuffer,
    label: string,
    vaultPath: string | null,
    now: string
  ): Promise<AiNotebookSource> {
    const hash = hashPdf(bytes);
    const source: AiNotebookSource = {
      key: sourceKeyFor("pdf", label, hash),
      kind: "pdf",
      ref: vaultPath ?? label,
      hash,
      selectedIds: [],
      ticked: true,
      added: now,
    };
    if (!vaultPath && this.deps.keepSourcePdf) {
      void this.deps
        .keepSourcePdf(hash, bytes.slice(0))
        .catch((e) =>
          console.debug("Decks: could not keep a copy of the PDF", e)
        );
    }
    await this.openPdf(source.key, bytes);
    return source;
  }

  /** Vault images and photos from this computer as one source: vault paths and kept copies' hashes in `selectedIds`. */
  async addImages(
    paths: string[],
    label: string,
    now: string,
    files: File[] = []
  ): Promise<AiNotebookSource> {
    const kept: string[] = [];
    for (const file of files) {
      const bytes = await photoAsJpeg(file);
      const hash = hashImage({
        mimeType: "image/jpeg",
        dataBase64: arrayBufferToBase64(bytes),
      });
      await this.deps.keepSourceImage?.(hash, bytes);
      kept.push(hash);
    }
    paths = [...paths, ...kept];
    const source: AiNotebookSource = {
      key: sourceKeyFor(
        "photos",
        label,
        `${Date.now().toString(36)}${paths.length}`
      ),
      kind: "photos",
      ref: label,
      hash: null,
      selectedIds: paths,
      ticked: true,
      added: now,
    };
    await this.ensure(source);
    return source;
  }

  note(path: string, now: string): AiNotebookSource {
    return {
      key: sourceKeyFor("note", path, null),
      kind: "note",
      ref: path,
      hash: null,
      selectedIds: [],
      ticked: true,
      added: now,
    };
  }

  async ensure(source: AiNotebookSource): Promise<void> {
    const current = this.loaded[source.key];
    if (current && current.status !== "failed") return;
    this.set(source.key, { status: "loading" });
    const { app } = this.deps;
    try {
      if (source.kind === "pdf" && source.hash) {
        const bytes = await this.pdfBytes(source);
        if (!bytes) {
          this.set(source.key, { status: "missing" });
          return;
        }
        await this.openPdf(source.key, bytes);
      } else if (source.kind === "photos") {
        const found: RefactorImage[] = [];
        for (const id of source.selectedIds) {
          const image =
            app.vault.getAbstractFileByPath(id) instanceof TFile || !isKeptPhotoId(id)
              ? await readImageAsBase64(app, id)
              : ((await this.deps.readSourceImage?.(id)) ?? null);
          if (image) found.push(image);
        }
        this.images.set(source.key, found);
        this.set(source.key, {
          status: found.length > 0 ? "ready" : "missing",
          images: found.length,
        });
      } else if (source.kind === "deck") {
        await this.loadDeck(source.key);
      } else {
        const file = app.vault.getAbstractFileByPath(source.ref);
        if (!(file instanceof TFile)) {
          this.set(source.key, { status: "missing" });
          return;
        }
        this.set(source.key, {
          status: "ready",
          text: await app.vault.cachedRead(file),
        });
      }
    } catch (e) {
      console.warn("Decks: could not load a notebook source", e);
      this.set(source.key, { status: "failed" });
    }
  }

  /** The vault file when it is still the same document, else the kept copy. */
  private async pdfBytes(
    source: AiNotebookSource
  ): Promise<ArrayBuffer | null> {
    const file = this.deps.app.vault.getAbstractFileByPath(source.ref);
    if (file instanceof TFile) {
      const bytes = await this.deps.app.vault
        .readBinary(file)
        .catch(() => null);
      if (bytes && hashPdf(bytes) === source.hash) return bytes;
    }
    return source.hash && this.deps.readSourcePdf
      ? this.deps.readSourcePdf(source.hash).catch(() => null)
      : null;
  }

  private async openPdf(key: string, bytes: ArrayBuffer): Promise<void> {
    const doc = await loadPdf(bytes, this.deps.ownerDocument?.());
    const chapters = await extractOutline(doc);
    this.docs.set(key, doc);
    this.set(key, { status: "ready", chapters, numPages: doc.numPages });
  }

  forget(key: string): void {
    this.docs.delete(key);
    this.images.delete(key);
    this.dropDeck(key);
    const next = { ...this.loaded };
    delete next[key];
    this.loaded = next;
  }

  release(): void {
    this.docs.clear();
    this.images.clear();
    this.decks = {};
    this.loaded = {};
  }

  pagesInUse(source: AiNotebookSource, only?: ReadonlySet<string>): number[] {
    const loaded = this.get(source.key);
    if (source.kind !== "pdf" || loaded.numPages === 0) return [];
    const chosen = pagesForSelection(
      loaded.chapters,
      new Set(only ?? source.selectedIds)
    );
    return chosen.length > 0
      ? chosen
      : Array.from({ length: loaded.numPages }, (_, i) => i + 1);
  }

  units(source: AiNotebookSource, only?: ReadonlySet<string>): ChunkUnit[] {
    const loaded = this.get(source.key);
    if (source.kind !== "pdf" || loaded.numPages === 0) return [];
    const sections = sectionsForSelection(
      loaded.chapters,
      new Set(only ?? source.selectedIds)
    );
    if (sections.length > 0) {
      return sections.flatMap((section) =>
        section.pages.map((page) => ({
          page,
          chars: ESTIMATED_PAGE_CHARS,
          section: section.title,
        }))
      );
    }
    const titles = new Map<number, string>();
    for (const chapter of loaded.chapters) {
      for (let page = chapter.startPage; page <= chapter.endPage; page++) {
        if (!titles.has(page)) titles.set(page, chapter.title);
      }
    }
    return Array.from({ length: loaded.numPages }, (_, i) => ({
      page: i + 1,
      chars: ESTIMATED_PAGE_CHARS,
      section: titles.get(i + 1),
    }));
  }

  noteUnits(source: AiNotebookSource): SourceUnit[] {
    const text = this.get(source.key).text;
    return source.kind === "note" && text.trim() ? noteUnits(text) : [];
  }

  conceptKey(source: AiNotebookSource): string | null {
    if (source.kind === "pdf") return source.hash;
    const text = this.get(source.key).text;
    return source.kind === "note" && text.trim() ? textSourceKey(text) : null;
  }

  /** A source's text as the model reads it; PDF pages are read in the given mode. */
  async text(
    source: AiNotebookSource,
    read: { mode: PdfParseMode; ocr: OcrRunner },
    pages?: readonly number[],
    onProgress?: (done: number, total: number) => void
  ): Promise<string> {
    if (source.kind === "note") return this.get(source.key).text;
    const doc = this.docs.get(source.key);
    if (source.kind !== "pdf" || !doc) return "";
    const chosen =
      pages && pages.length > 0 ? [...pages] : this.pagesInUse(source);
    return buildSectionContent(doc, chosen, read.mode, read.ocr, onProgress);
  }

  /** A source as the parts chat can read: PDF pages in use under their chapter, or a note's sections. */
  async readingUnits(
    source: AiNotebookSource,
    read: { mode: PdfParseMode; ocr: OcrRunner }
  ): Promise<ReadingUnit[]> {
    const base = { sourceKey: source.key, sourceTitle: sourceTitle(source) };
    if (source.kind === "note") {
      return this.noteUnits(source).map((u) => ({
        ...base,
        n: u.n,
        pdf: false,
        heading: u.heading,
        text: u.text,
      }));
    }
    const doc = this.docs.get(source.key);
    if (source.kind !== "pdf" || !doc) return [];
    const chosen = this.pagesInUse(source);
    const cacheKey = `${source.key}|${read.mode}|${chosen.join(",")}`;
    let pages = this.pageTexts.get(cacheKey);
    if (!pages) {
      pages = await buildSectionPages(doc, chosen, read.mode, read.ocr);
      this.pageTexts.set(cacheKey, pages);
    }
    const chapterOf = new Map(this.units(source).map((u) => [u.page, u.section]));
    return pages.map((p) => ({
      ...base,
      n: p.page,
      pdf: true,
      heading: chapterOf.get(p.page),
      text: p.text,
    }));
  }

  imagesOf(source: AiNotebookSource): RefactorImage[] {
    return this.images.get(source.key) ?? [];
  }
}
