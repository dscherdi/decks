import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type { App } from "obsidian";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { CustomDeckService } from "@decks/core";
import type { FilterDefinition, Flashcard } from "../database/types";
import type { DecksSettings } from "../settings";
import { tagScopeFromSettings } from "@decks/core";
import FlashcardManagerPanel from "./FlashcardManagerPanel.svelte";
import type {
  EditTarget,
  EditCommitPayload,
} from "./FlashcardManagerEditTypes";
import { mount, unmount } from "svelte";
import {
  FlashcardManagerModal,
  type FlashcardManagerComponent,
  type FlashcardManagerThresholds,
} from "./FlashcardManagerModal";
import { I18n } from "@decks/core";

export const VIEW_TYPE_FLASHCARD_MANAGER = "flashcard-manager-view";

export class FlashcardManagerView extends ItemView {
  private db: IDatabaseService;
  private customDeckService: CustomDeckService;
  private settings: DecksSettings;

  private editingCustomDeck: EditTarget | null = null;
  private thresholds: FlashcardManagerThresholds;
  private onDeckListChanged?: () => void | Promise<void>;
  private onCleanupOrphans?: () => Promise<void>;
  private initialColumnWidths: Record<string, number> = {};
  private onColumnWidthsChange?: (widths: Record<string, number>) => void;
  private onEditCard?: (card: Flashcard) => Promise<void>;
  private onBatchRefactor?: (cards: Flashcard[]) => Promise<void>;
  private initialFilter: FilterDefinition | null = null;

  private component: FlashcardManagerComponent | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    db: IDatabaseService,
    customDeckService: CustomDeckService,
    settings: DecksSettings,
  ) {
    super(leaf);
    this.db = db;
    this.customDeckService = customDeckService;
    this.settings = settings;
    this.thresholds = {
      leechThreshold: settings.review.leechThreshold,
      denseCardCharThreshold: settings.review.denseCardCharThreshold,
    };
  }

  getViewType(): string {
    return VIEW_TYPE_FLASHCARD_MANAGER;
  }

  getDisplayText(): string {
    if (this.editingCustomDeck) {
      return I18n.format(I18n.t.views.managerOf, {
        deckName: this.editingCustomDeck.name,
      });
    }
    return I18n.t.views.manager;
  }

  getIcon(): string {
    return "layers";
  }

  setManagerData(
    thresholds: FlashcardManagerThresholds,
    editingCustomDeck: EditTarget | null,
    onDeckListChanged?: () => void | Promise<void>,
    onCleanupOrphans?: () => Promise<void>,
    initialColumnWidths: Record<string, number> = {},
    onColumnWidthsChange?: (widths: Record<string, number>) => void,
    onEditCard?: (card: Flashcard) => Promise<void>,
    onBatchRefactor?: (cards: Flashcard[]) => Promise<void>,
    initialFilter?: FilterDefinition,
  ): void {
    this.thresholds = thresholds;
    this.initialFilter = initialFilter ?? null;
    this.editingCustomDeck = editingCustomDeck;
    this.onDeckListChanged = onDeckListChanged;
    this.onCleanupOrphans = onCleanupOrphans;
    this.initialColumnWidths = initialColumnWidths;
    this.onColumnWidthsChange = onColumnWidthsChange;
    this.onEditCard = onEditCard;
    this.onBatchRefactor = onBatchRefactor;
    // updateHeader() exists at runtime but isn't in the obsidian typings.
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    this.mountComponent();
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- Obsidian's ItemView onOpen/onClose are async by contract; this override has no await
  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("decks-flashcard-manager-tab-container");
    this.mountComponent();
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- Obsidian's ItemView onOpen/onClose are async by contract; this override has no await
  async onClose(): Promise<void> {
    this.unmountComponent();
    this.contentEl.empty();
  }

  private mountComponent(): void {
    this.unmountComponent();

    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("decks-flashcard-manager-tab-container");

    this.component = mountManagerPanel(contentEl, {
      app: this.app,
      db: this.db,
      customDeckService: this.customDeckService,
      settings: this.settings,
      thresholds: this.thresholds,
      editTarget: this.editingCustomDeck,
      initialFilter: this.initialFilter,
      initialColumnWidths: this.initialColumnWidths,
      onDeckListChanged: this.onDeckListChanged,
      onCleanupOrphans: this.onCleanupOrphans,
      onColumnWidthsChange: this.onColumnWidthsChange,
      onEditCard: this.onEditCard,
      onBatchRefactor: this.onBatchRefactor,
      onEditSaved: () => this.leaf.detach(),
    });
  }

  private unmountComponent(): void {
    if (this.component) {
      try {
        void unmount(this.component);
      } catch (e) {
        console.warn("Error unmounting flashcard manager component:", e);
      }
      this.component = null;
    }
  }
}

export interface ManagerPanelOptions {
  app: App;
  db: IDatabaseService;
  customDeckService: CustomDeckService;
  settings: DecksSettings;
  thresholds: FlashcardManagerThresholds;
  editTarget: EditTarget | null;
  initialFilter: FilterDefinition | null;
  initialColumnWidths: Record<string, number>;
  onDeckListChanged?: () => void | Promise<void>;
  onCleanupOrphans?: () => Promise<void>;
  onColumnWidthsChange?: (widths: Record<string, number>) => void;
  onEditCard?: (card: Flashcard) => Promise<void>;
  onBatchRefactor?: (cards: Flashcard[]) => Promise<void>;
  /** Runs once a custom deck's edit is saved. */
  onEditSaved: () => void;
}

/** Mounts the card manager into `target`, for its own tab or a screen of the Decks tab. */
export function mountManagerPanel(target: HTMLElement, o: ManagerPanelOptions): FlashcardManagerComponent {
  return mount(FlashcardManagerPanel, {
    target,
    props: {
      app: o.app,
      db: o.db,
      customDeckService: o.customDeckService,
      leechThreshold: o.thresholds.leechThreshold,
      denseCardCharThreshold: o.thresholds.denseCardCharThreshold,
      nextDayStartsAt: o.settings.review.nextDayStartsAt,
      showNotices: o.settings.ui?.enableNotices !== false,
      tagScope: tagScopeFromSettings(o.settings.parsing),
      initialEditTarget: o.editTarget,
      initialFilter: o.initialFilter,
      onCleanupOrphans: o.onCleanupOrphans ?? null,
      initialColumnWidths: o.initialColumnWidths,
      onColumnWidthsChange: o.onColumnWidthsChange ?? null,
      onEditCard: o.onEditCard ?? null,
      aiEnabled: o.settings.ai.enabled,
      onBatchRefactor: o.onBatchRefactor ?? null,
      onCommitEdit: async (
        target: EditTarget,
        payload: EditCommitPayload,
      ) => {
        try {
          if (payload.kind === "filter") {
            await o.customDeckService.updateFilter(target.id, payload.definition);
            new Notice(I18n.format(I18n.t.notices.filterDeckUpdated, { name: target.name }));
          } else {
            if (payload.toAdd.length > 0) {
              await o.customDeckService.addFlashcards(target.id, payload.toAdd);
            }
            if (payload.toRemove.length > 0) {
              await o.customDeckService.removeFlashcards(target.id, payload.toRemove);
            }
            new Notice(
              I18n.format(I18n.t.notices.customDeckUpdatedCounts, {
                name: target.name,
                added: payload.toAdd.length,
                removed: payload.toRemove.length,
              }),
            );
          }
          await o.onDeckListChanged?.();
          o.onEditSaved();
        } catch (error) {
          new Notice(
            I18n.format(I18n.t.notices.failedToSave, {
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      },
      onCreateCustomDeck: async (name: string, flashcardIds: string[]) => {
        try {
          const deck = await o.customDeckService.createCustomDeck(name);
          if (flashcardIds.length > 0) {
            await o.customDeckService.addFlashcards(deck.id, flashcardIds);
          }
          new Notice(
            I18n.format(I18n.t.notices.customDeckCreated, {
              name,
              count: flashcardIds.length,
            }),
          );
          await o.onDeckListChanged?.();
        } catch (error) {
          new Notice(
            I18n.format(I18n.t.notices.failedToCreateDeck, {
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      },
      onCreateFilterDeck: async (name: string, definition: FilterDefinition) => {
        try {
          await o.customDeckService.createFilterDeck(name, definition);
          new Notice(I18n.format(I18n.t.notices.filterDeckCreated, { name }));
          await o.onDeckListChanged?.();
        } catch (error) {
          new Notice(
            I18n.format(I18n.t.notices.failedToCreateFilterDeck, {
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      },
      onAddToCustomDeck: async (customDeckId: string, flashcardIds: string[]) => {
        try {
          await o.customDeckService.addFlashcards(customDeckId, flashcardIds);
          new Notice(
            I18n.format(I18n.t.notices.cardsAddedToCustomDeck, {
              count: flashcardIds.length,
            }),
          );
          await o.onDeckListChanged?.();
        } catch (error) {
          new Notice(
            I18n.format(I18n.t.notices.failedToAddCards, {
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      },
    },
}) as FlashcardManagerComponent;
}

/**
 * Branches on `ui.flashcardManagerDisplayMode` to either pop the modal or
 * route into a workspace tab. Centralized so the five callers don't have to
 * each repeat the same dispatch.
 */
export function openFlashcardManager(
  app: App,
  db: IDatabaseService,
  customDeckService: CustomDeckService,
  settings: DecksSettings,
  editingCustomDeck?: EditTarget,
  onDeckListChanged?: () => void | Promise<void>,
  onCleanupOrphans?: () => Promise<void>,
  onColumnWidthsChange?: (widths: Record<string, number>) => void,
  onEditCard?: (card: Flashcard) => Promise<void>,
  onBatchRefactor?: (cards: Flashcard[]) => Promise<void>,
  initialFilter?: FilterDefinition,
): void {
  const thresholds: FlashcardManagerThresholds = {
    leechThreshold: settings.review.leechThreshold,
    denseCardCharThreshold: settings.review.denseCardCharThreshold,
  };
  const initialColumnWidths = settings.ui.managerColumnWidths ?? {};

  if (settings.ui.flashcardManagerDisplayMode === "tab") {
    const { workspace } = app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_FLASHCARD_MANAGER);
    const leaf = existing.length > 0 ? existing[0] : workspace.getLeaf("tab");

    void leaf
      .setViewState({ type: VIEW_TYPE_FLASHCARD_MANAGER, active: true })
      .then(() => {
        const view = leaf.view;
        if (view instanceof FlashcardManagerView) {
          view.setManagerData(
            thresholds,
            editingCustomDeck ?? null,
            onDeckListChanged,
            onCleanupOrphans,
            initialColumnWidths,
            onColumnWidthsChange,
            onEditCard,
            onBatchRefactor,
            initialFilter,
          );
        }
        void workspace.revealLeaf(leaf);
      })
      .catch(console.error);
    return;
  }

  new FlashcardManagerModal(
    app,
    db,
    customDeckService,
    thresholds,
    editingCustomDeck,
    onDeckListChanged,
    onCleanupOrphans,
    initialColumnWidths,
    onColumnWidthsChange,
    onEditCard,
    settings,
    onBatchRefactor,
    initialFilter,
  ).open();
}
