import { Modal, Notice, Setting, type App, type ButtonComponent } from "obsidian";
import { I18n } from "@decks/core";
import type { LibraryCopyService } from "../../services/LibraryCopyService";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";

/** Asks for a folder, then copies an own library package there as notes. */
export class LibraryCopyModal extends Modal {
  private folder: string;
  private responsive: ResponsiveModalHandle | null = null;

  constructor(
    app: App,
    private service: LibraryCopyService,
    private packageId: string,
    private title: string,
    private onDone: () => Promise<void>
  ) {
    super(app);
    this.folder = title;
  }

  onOpen(): void {
    this.responsive = makeModalResponsive(this);
    const t = I18n.t.directory;
    const { contentEl } = this;
    contentEl.empty();
    new Setting(contentEl).setName(I18n.format(t.copyTitle, { title: this.title })).setHeading();
    contentEl.createEl("p", { cls: "decks-library-copy-desc", text: t.copyDesc });
    new Setting(contentEl)
      .setName(t.copyFolderName)
      .setDesc(t.copyFolderDesc)
      .addText((text) => {
        text.setValue(this.folder).onChange((value) => {
          this.folder = value;
        });
      });
    new Setting(contentEl)
      .addButton((button) => {
        button.setButtonText(t.copyCancel).onClick(() => this.close());
      })
      .addButton((button) => {
        button
          .setButtonText(t.copyButton)
          .setCta()
          .onClick(() => {
            this.copy(button).catch(console.error);
          });
      });
  }

  private async copy(button: ButtonComponent): Promise<void> {
    const t = I18n.t.directory;
    button.setDisabled(true).setButtonText(t.copying);
    const result = await this.service.copy(this.packageId, this.folder);
    if (!result.ok) {
      new Notice(result.error);
      if (!result.written) {
        button.setDisabled(false).setButtonText(t.copyButton);
        return;
      }
      this.close();
      await this.onDone();
      return;
    }
    new Notice(I18n.format(t.copied, { title: this.title, folder: result.folder }));
    this.close();
    await this.onDone();
  }

  onClose(): void {
    this.responsive?.dispose();
    this.responsive = null;
    this.contentEl.empty();
  }
}
