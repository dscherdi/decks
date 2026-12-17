import { type App, TFile } from "obsidian";
import {
  ESTIMATED_PAGE_CHARS,
  noteUnits,
  sourceKeyFor,
  textSourceKey,
  type AiNotebookSource,
  type ChunkUnit,
  type OcrRunner,
  type PdfParseMode,
  type RefactorImage,
  type SourceUnit,
} from "@decks/core";
import {
  buildSectionContent,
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
  /** A copy of a PDF from outside the vault, by hash. */
  keepSourcePdf?: (hash: string, bytes: ArrayBuffer) => Promise<void>;
  readSourcePdf?: (hash: string) => Promise<ArrayBuffer | null>;
  ownerDocument?: () => Document | undefined;
}

/** The sources of the open notebook as this vault has them; parsed PDFs and photo bytes stay outside the reactive state. */
export class SourceStore {
  loaded = $state<Record<string, LoadedSource>>({});
  private docs = new Map<string, PdfDoc>();
  private images = new Map<string, RefactorImage[]>();

  constructor(private readonly deps: SourceStoreDeps) {}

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

  /** Vault images as one source; their paths are kept in `selectedIds`. */
  async addImages(
    paths: string[],
    label: string,
    now: string
  ): Promise<AiNotebookSource> {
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
        for (const path of source.selectedIds) {
          const image = await readImageAsBase64(app, path);
          if (image) found.push(image);
        }
        this.images.set(source.key, found);
        this.set(source.key, {
          status: found.length > 0 ? "ready" : "missing",
          images: found.length,
        });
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
    const next = { ...this.loaded };
    delete next[key];
    this.loaded = next;
  }

  release(): void {
    this.docs.clear();
    this.images.clear();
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

  imagesOf(source: AiNotebookSource): RefactorImage[] {
    return this.images.get(source.key) ?? [];
  }
}
