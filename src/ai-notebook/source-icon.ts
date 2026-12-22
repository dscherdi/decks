import type { AiNotebookSource } from "@decks/core";

/** The icon a source shows wherever it is listed. */
export function sourceIcon(source: Pick<AiNotebookSource, "kind">): string {
  if (source.kind === "pdf") return "file-text";
  if (source.kind === "photos") return "image";
  return source.kind === "deck" ? "layers" : "file";
}
