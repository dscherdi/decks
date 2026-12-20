import { I18n } from "@decks/core";
import type { App, TFile } from "obsidian";
import { FilePickerModal } from "../utils/file-picker";
import { IMAGE_EXTENSIONS, PDF_MAX_BYTES } from "../utils/attachments";

/** The size limit's message when a PDF is too large to add, else null. */
export function pdfTooLarge(bytes: ArrayBuffer): string | null {
  if (bytes.byteLength <= PDF_MAX_BYTES) return null;
  return I18n.format(I18n.t.modals.aiGenerator.pdfTooLarge, {
    max: Math.round(PDF_MAX_BYTES / (1024 * 1024)),
  });
}

/** Vault PDFs in a picker; the chosen one is read and handed on. */
export function pickVaultPdf(
  app: App,
  onPick: (bytes: ArrayBuffer, file: TFile) => void
): void {
  const files = app.vault
    .getFiles()
    .filter((f) => f.extension.toLowerCase() === "pdf");
  new FilePickerModal(
    app,
    files,
    (file) =>
      void app.vault
        .readBinary(file)
        .then((bytes) => onPick(bytes, file))
        .catch(console.error),
    I18n.t.modals.aiGenerator.deckSearchPlaceholder
  ).open();
}

/** Vault images in a picker, leaving out the paths in `skip`. */
export function pickVaultImage(
  app: App,
  skip: readonly string[],
  onPick: (file: TFile) => void
): void {
  const files = app.vault
    .getFiles()
    .filter(
      (f) =>
        IMAGE_EXTENSIONS.includes(f.extension.toLowerCase()) &&
        !skip.includes(f.path)
    );
  new FilePickerModal(
    app,
    files,
    onPick,
    I18n.t.modals.aiGenerator.deckSearchPlaceholder
  ).open();
}

/** The name a photos source gets, with today's date. */
export function photosLabel(): string {
  const date = new Date().toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  return I18n.format(I18n.t.modals.aiGenerator.notebook.photosLabel, { date });
}
