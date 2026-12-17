import { Component, type App } from "obsidian";
import { mount, unmount } from "svelte";
import {
  decksWithChangedParsing,
  inlineDelimitersFrom,
  type DeckWithProfile,
  type HttpClient,
  type TagScopeOptions,
} from "@decks/core";
import type { AnkiExportConfig, Deck } from "../database/types";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DirectoryService } from "../services/DirectoryService";
import type { SrMigrationController } from "../services/SrMigrationController";
import type { AnkiImportController } from "../services/AnkiImportController";
import type { ExportEventDetail } from "../types/svelte-components";
import { inlineTurnOnCounts } from "../services/inline-counts";
import { parsingSettings } from "../utils/parsing-settings";
import { confirmInlineCardsOn } from "../components/config/InlineCardsModals";
import ProfilesManagerUI from "../components/config/ProfilesManagerUI.svelte";
import SrMigrationUI from "../components/migration/SrMigrationUI.svelte";
import AnkiImportUI from "../components/migration/AnkiImportUI.svelte";
import AnkiExportUI from "../components/export/AnkiExportUI.svelte";
import DirectoryBrowser from "../components/directory/DirectoryBrowser.svelte";
import AiSetup from "./AiSetup.svelte";
import { notebookHomeScreen, notebookScreen, type NotebookScreenOptions } from "../ai-notebook/mount";
import type { AiSetupOptions } from "./types";
import { exportDeckToAnki } from "../components/export/anki-export";
import type { AiWorkbenchOptions } from "../components/ai-workbench-types";

/** A screen of the Decks tab that is not about studying: drawn into the tab, taken down when left. */
export interface ToolScreen {
  close(): void;
  /** Re-reads what the screen shows, when the tab comes back to the front. */
  refresh?(): void;
}

type Mounted = ReturnType<typeof mount>;

function unmountQuietly(component: Mounted | null): void {
  if (!component) return;
  try {
    void unmount(component);
  } catch (error) {
    console.warn("Error unmounting a Decks screen:", error);
  }
}

export interface ProfilesScreenOptions {
  app: App;
  db: IDatabaseService;
  trainedWeightsAvailable: () => Promise<boolean>;
  tagScope: TagScopeOptions;
  initialTab?: "settings" | "assignments";
  initialProfileId?: string;
  meaningAvailable: boolean;
  /** Re-reads one deck from its note, for profiles that now parse it differently. */
  reparseDeck: (deckId: string) => Promise<unknown>;
  onChanged: () => Promise<void>;
  onDone: () => void;
}

/** Profiles: a deck's notes are parsed again on leaving when its profile now reads them differently. */
export function profilesScreen(target: HTMLElement, o: ProfilesScreenOptions): ToolScreen {
  let component: Mounted | null = null;
  let closed = false;
  let decksAtOpen: DeckWithProfile[] = [];
  target.addClass("decks-profiles-manager-container");
  void (async () => {
    const profiles = await o.db.getAllProfiles();
    const allDecks = await o.db.getAllDecks();
    decksAtOpen = await o.db.getAllDecksWithProfiles();
    const trainedWeightsAvailable = await o.trainedWeightsAvailable();
    if (closed) return;
    component = mount(ProfilesManagerUI, {
      target,
      props: {
        db: o.db,
        initialProfiles: profiles,
        trainedWeightsAvailable,
        initialTab: o.initialTab ?? "settings",
        initialProfileId: o.initialProfileId,
        allDecks,
        tagScope: o.tagScope,
        meaningAvailable: o.meaningAvailable,
        inlineDelimiters: inlineDelimitersFrom(parsingSettings()),
        confirmInlineCards: async (profileId: string, profile: Parameters<typeof inlineTurnOnCounts>[2]) => {
          const decks = (await o.db.getAllDecksWithProfiles()).filter((deck) => deck.profileId === profileId);
          const counts = await inlineTurnOnCounts(o.app, decks, profile);
          if (counts.length === 0) return true;
          return await confirmInlineCardsOn(o.app, counts, inlineDelimitersFrom(parsingSettings()).oneWay);
        },
        onclose: o.onDone,
      },
    });
  })().catch(console.error);
  return {
    close() {
      closed = true;
      unmountQuietly(component);
      component = null;
      target.removeClass("decks-profiles-manager-container");
      void (async () => {
        const changed = decksWithChangedParsing(decksAtOpen, await o.db.getAllDecksWithProfiles());
        for (const deck of changed) await o.reparseDeck(deck.id);
        await o.onChanged();
      })().catch(console.error);
    },
  };
}

/** Spaced Repetition migration or Anki import: both are a controller-driven wizard. */
export type ImportSource = { kind: "sr"; controller: SrMigrationController } | { kind: "anki"; controller: AnkiImportController };

export function importScreen(
  target: HTMLElement,
  source: ImportSource,
  o: { db: IDatabaseService; onComplete: () => Promise<void>; onDone: () => void }
): ToolScreen {
  target.addClass("decks-sr-migration-container");
  const props = {
    db: o.db,
    onComplete: () => void o.onComplete(),
    oncancel: o.onDone,
  };
  const component =
    source.kind === "sr"
      ? mount(SrMigrationUI, { target, props: { ...props, controller: source.controller } })
      : mount(AnkiImportUI, { target, props: { ...props, controller: source.controller } });
  return {
    close() {
      unmountQuietly(component);
      target.removeClass("decks-sr-migration-container");
    },
  };
}

/** Anki export of a deck, or of a group's decks when `deckIds` is given. */
export function ankiExportScreen(
  target: HTMLElement,
  o: { db: IDatabaseService; deck: Deck; deckIds?: string[]; onDone: () => void }
): ToolScreen {
  target.addClass("decks-anki-export-container");
  const component = mount(AnkiExportUI, {
    target,
    props: {
      deck: o.deck,
      onexport: async (detail: ExportEventDetail) => {
        const config: AnkiExportConfig = {
          noteType: detail.noteType,
          tags: detail.tags,
          ankiDeckName: detail.ankiDeckName,
          separator: detail.separator,
        };
        if (await exportDeckToAnki(o.db, o.deck, o.deckIds, config)) o.onDone();
      },
      oncancel: o.onDone,
    },
  });
  return {
    close() {
      unmountQuietly(component);
      target.removeClass("decks-anki-export-container");
    },
  };
}

export interface DirectoryScreenOptions {
  app: App;
  http: HttpClient;
  db: IDatabaseService;
  directory: DirectoryService;
  onChanged: () => Promise<void>;
}

/** The deck directory's free decks. */
export function directoryScreen(target: HTMLElement, o: DirectoryScreenOptions): ToolScreen {
  const renderer = new Component();
  renderer.load();
  target.addClass("decks-directory-screen");
  const component = mount(DirectoryBrowser, {
    target,
    props: { app: o.app, renderer, http: o.http, db: o.db, directory: o.directory, onChanged: o.onChanged },
  });
  return {
    close() {
      unmountQuietly(component);
      renderer.unload();
      target.removeClass("decks-directory-screen");
    },
  };
}

export function aiScreen(
  target: HTMLElement,
  setup: AiSetupOptions,
  hub: () => AiWorkbenchOptions,
  notebook: NotebookScreenOptions | null = null
): ToolScreen {
  let inner: ToolScreen | null = null;
  let shown: "setup" | "hub" | "notebook" | null = null;
  let closed = false;
  let token = 0;
  const show = async (): Promise<void> => {
    const mine = ++token;
    const want = (await setup.isReady()) ? (notebook ? "notebook" : "hub") : "setup";
    if (closed || mine !== token) return;
    if (want === shown) {
      inner?.refresh?.();
      return;
    }
    inner?.close();
    target.empty();
    shown = want;
    if (want === "notebook" && notebook) {
      inner = notebookScreen(target, notebook);
      return;
    }
    if (want === "hub") {
      inner = notebookHomeScreen(target, hub());
      return;
    }
    const component = mount(AiSetup, { target, props: { options: setup } });
    inner = { close: () => unmountQuietly(component) };
  };
  show().catch(console.error);
  return {
    refresh: () => void show().catch(console.error),
    close() {
      closed = true;
      inner?.close();
      inner = null;
    },
  };
}
