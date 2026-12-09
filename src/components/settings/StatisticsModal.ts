import { Modal, App, Scope } from "obsidian";
import type { FilterDefinition, StatisticsService } from "@decks/core";
import type { DecksSettings } from "../../settings";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import StatisticsUI from "../statistics/StatisticsUI.svelte";
import { StatisticsDatesModal } from "../statistics/StatisticsDatesModal";
import { mount, unmount } from "svelte";
import { Logger } from "@/utils/logging";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";

export class StatisticsModal extends Modal {
  private component: ReturnType<typeof mount> | null = null;
  private responsiveHandle?: ResponsiveModalHandle;

  constructor(
    app: App,
    private readonly statisticsService: StatisticsService,
    private readonly db: IDatabaseService,
    private readonly settings: DecksSettings,
    private readonly logger: Logger,
    private readonly saveSettings: () => Promise<void>,
    private readonly deckFilter?: string,
    private readonly onOpenCards?: (filter: FilterDefinition) => void
  ) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    this.responsiveHandle = makeModalResponsive(this, ["decks-statistics-modal"]);

    contentEl.addClass("decks-statistics-modal-content");

    const openCards = this.onOpenCards;
    this.component = mount(StatisticsUI, {
      target: contentEl,
      props: {
        statisticsService: this.statisticsService,
        db: this.db,
        settings: this.settings,
        logger: this.logger,
        deckFilter: this.deckFilter,
        recentScopes: this.settings.ui.statisticsRecentScopes,
        onRememberScopes: (recent: string[]) => {
          this.settings.ui.statisticsRecentScopes = recent;
          this.saveSettings().catch(console.error);
        },
        holdEscape: (onEscape: () => void) => this.holdEscape(onEscape),
        onClose: () => this.close(),
        // A card browser in a tab would open behind this modal.
        onOpenCards: openCards
          ? (filter: FilterDefinition) => {
              if (this.settings.ui.flashcardManagerDisplayMode === "tab") this.close();
              openCards(filter);
            }
          : undefined,
        onPickDates: (initial, pick) => new StatisticsDatesModal(this.app, initial, pick).open(),
      },
    });
  }

  /** Escape goes to `onEscape` instead of closing the dialog, until the returned release is called. */
  private holdEscape(onEscape: () => void): () => void {
    const scope = new Scope(this.scope);
    scope.register([], "Escape", () => {
      onEscape();
      return false;
    });
    this.app.keymap.pushScope(scope);
    return () => this.app.keymap.popScope(scope);
  }

  onClose() {
    const { contentEl } = this;

    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;

    if (this.component) {
      try {
        void unmount(this.component);
      } catch (e) {
        console.warn("Error unmounting statistics component:", e);
      }
      this.component = null;
    }

    contentEl.empty();
  }
}
