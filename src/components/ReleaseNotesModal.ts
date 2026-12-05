import { Modal, App, MarkdownRenderer, Component } from "obsidian";
import RELEASE_NOTES_DATA from "../assets/ReleaseNotesData";
import { I18n } from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../utils/responsive-modal";
import { createAppBanner } from "./store-badges";

export class ReleaseNotesModal extends Modal {
  private markdownComponents: Component[] = [];
  private responsiveHandle?: ResponsiveModalHandle;

  constructor(app: App) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    this.setTitle(I18n.t.modals.releaseNotes.title);

    this.responsiveHandle = makeModalResponsive(this, ["decks-release-notes-modal"]);

    contentEl.addClass("decks-release-notes-content");
    createAppBanner(contentEl);

    for (const note of RELEASE_NOTES_DATA) {
      const markdown = `## v${note.version}\n\n${note.content}`;
      const section = contentEl.createDiv({ cls: "decks-release-notes-section" });
      const component = new Component();
      component.load();
      this.markdownComponents.push(component);
      MarkdownRenderer.render(this.app, markdown, section, "", component).catch(
        console.error
      );
    }
  }

  onClose() {
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    this.markdownComponents.forEach((c) => c.unload());
    this.markdownComponents = [];
    this.contentEl.empty();
  }
}
