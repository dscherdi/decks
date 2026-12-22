import { Notice, type App } from "obsidian";
import { mount } from "svelte";
import { I18n, tagScopeFromSettings, type CustomDeckService } from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { FilterDefinition, Flashcard } from "../database/types";
import type { DecksSettings } from "../settings";
import type { Svelte5MountedComponent } from "../types/svelte-components";
import FlashcardManagerPanel from "./FlashcardManagerPanel.svelte";
import type { OpenCardEditor } from "./cards/card-editor-types";
import type { EditCommitPayload, EditTarget } from "./FlashcardManagerEditTypes";

export type FlashcardManagerComponent = Svelte5MountedComponent & {
  setSearch: (text: string) => void;
  refresh: () => Promise<void>;
};

export interface FlashcardManagerThresholds {
  leechThreshold: number;
  denseCardCharThreshold: number;
}

export interface ManagerPanelOptions {
  app: App;
  db: IDatabaseService;
  customDeckService: CustomDeckService;
  settings: DecksSettings;
  thresholds: FlashcardManagerThresholds;
  editTarget: EditTarget | null;
  initialFilter: FilterDefinition | null;
  /** The custom deck whose cards the browser opens with. */
  initialCustomDeckId: string | null;
  /** The card the browser opens with. */
  initialCardId: string | null;
  initialColumns: string[];
  onColumnsChange: (columns: string[]) => void;
  initialColumnWidths: Record<string, number>;
  onDeckListChanged?: () => void | Promise<void>;
  onCleanupOrphans?: () => Promise<void>;
  onColumnWidthsChange?: (widths: Record<string, number>) => void;
  onOpenEditor?: OpenCardEditor;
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
      onOpenEditor: o.onOpenEditor ?? null,
      initialCustomDeckId: o.initialCustomDeckId,
      initialCardId: o.initialCardId,
      initialColumns: o.initialColumns,
      onColumnsChange: o.onColumnsChange,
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
