import { setIcon } from "obsidian";

/** Marks a button that opens a page in the browser. Call after its text is set. */
export function addExternalIcon(button: HTMLElement): void {
  setIcon(button.createSpan({ cls: "decks-external-icon" }), "arrow-up-right");
}
