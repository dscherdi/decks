import { ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import { I18n } from "@decks/core";
import { createStoreBadges } from "./store-badges";

/** Stands in for the Decks panel when the database is too large to open on this device. */
export class DatabaseTooLargeView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly viewType: string,
    private readonly size: string,
    private readonly openAnyway: () => void
  ) {
    super(leaf);
  }

  getViewType(): string {
    return this.viewType;
  }

  getDisplayText(): string {
    return I18n.t.views.decks;
  }

  getIcon(): string {
    return "brain";
  }

  onOpen(): Promise<void> {
    const t = I18n.t.largeDatabase;
    const { contentEl } = this;
    contentEl.empty();
    const box = contentEl.createDiv({ cls: "decks-large-db" });
    setIcon(box.createDiv({ cls: "decks-large-db-icon" }), "database");
    box.createDiv({ cls: "decks-large-db-title", text: t.title });
    box.createEl("p", { cls: "decks-large-db-text", text: I18n.format(t.body, { size: this.size }) });
    box.createEl("p", { cls: "decks-large-db-text", text: t.appBody });
    createStoreBadges(box).addClass("decks-large-db-badges");
    const anyway = box.createDiv({ cls: "decks-large-db-anyway" });
    anyway.createEl("button", { text: t.openAnyway }).addEventListener("click", () => this.openAnyway());
    anyway.createEl("p", { cls: "decks-large-db-note", text: t.openAnywayNote });
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.contentEl.empty();
    return Promise.resolve();
  }
}
