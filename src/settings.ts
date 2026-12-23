import {
  type AiProviderId,
  type DpkgManifestDraft,
  type DpkgPublisher,
  type ExamSettings,
  type LanguagePreference,
  DECKS_PRO_MODEL,
  DEFAULT_EXAM_SETTINGS,
} from "@decks/core";
import {
  type ReviewShortcuts,
  DEFAULT_REVIEW_SHORTCUTS,
} from "./utils/shortcuts";

export type DeckListSortMode =
  | "name-asc"
  | "name-desc"
  | "new-asc"
  | "new-desc"
  | "due-asc"
  | "due-desc";

export type DeckListSortColumn = "name" | "new" | "due";

// Deck list layout: the nested folder tree or a flat list (sections kept).
export type DeckListView = "tree" | "flat";

/** How the hosted provider reads an attached PDF. */
export type PdfReading = "auto" | "transcribe";

/** What the author fills in when exporting a deck, or a folder of decks, as a .dpkg package. */
export type DirectoryExportDetails = Pick<
  DpkgManifestDraft,
  "slug" | "title" | "description" | "language" | "subject" | "topic" | "level" | "version" | "license"
> & {
  /** Each note's deck key, by note path; kept once given, as installed progress follows it. */
  deckKeys?: Record<string, string>;
  /** Note paths in the order the package lists its decks. */
  deckOrder?: string[];
  /** Who the package is from; its handle is part of the package's identity. */
  publisher?: DpkgPublisher;
};

export interface DecksSettings {
  // Review Session Settings
  review: {
    showProgress: boolean;
    showBreadcrumbs: boolean; // The headings a card sits under, above it in review and cram
    enableKeyboardShortcuts: boolean;
    shortcuts: ReviewShortcuts; // Customizable review keys (4 ratings + reveal)
    sessionDuration: number; // Session duration in minutes (1-60, default 25)
    nextDayStartsAt: number; // Hour (0-23) when study day rolls over (default 4 AM)
    leechThreshold: number; // Lapses count at/above which a card is flagged as a leech (default 8)
    denseCardCharThreshold: number; // back text length (chars) at/above which a card is flagged as dense (default 500)
    hasGlobalReviewCap: boolean; // When true, cap total review cards per day across ALL decks combined
    globalReviewCapAmount: number; // Max review cards per day across all decks (when hasGlobalReviewCap)
  };

  // Parsing Settings
  parsing: {
    folderSearchPath: string; // Folder path to scan for flashcard files, empty means scan entire vault
    deckTag: string; // Base tag used to identify flashcard decks (e.g., "#decks", "#flashcards")
    // Tags kept out of the tag tree. A deck note's other frontmatter tags group
    // it alongside its deck tag; these are the ones that shouldn't.
    ignoredTags: string[];
    // Inline card delimiters for every profile; a change stops cards written with the old ones.
    inlineDelimiter: string;
    inlineReverseDelimiter: string;
    // Heading tag whose section's cards also get a reverse; empty turns it off.
    reverseTag: string;
  };

  // Canvas decks: any Obsidian .canvas file inside `folderPath` becomes a
  // deck tagged with `tagName`. Empty folderPath disables canvas scanning.
  canvasDecks: {
    folderPath: string;
    tagName: string;
    // Cards from edges between text nodes (spatial cards); absent means on.
    spatialCards?: boolean;
  };

  // UI Settings
  ui: {
    enableBackgroundRefresh: boolean;
    backgroundRefreshInterval: number; // seconds
    enableNotices: boolean;
    // Hide the %%dk:…%% card identity markers in the Live Preview editor. The
    // line under the cursor still shows them; the file is never changed.
    hideAnchorTokensInEditor: boolean;
    // Deck / group / custom-deck ids the user has pinned to the top of
    // the deck list. Synced across devices via data.json.
    pinnedDeckIds: string[];
    // Active sort key + direction for the deck list column headers.
    deckListSort: DeckListSortMode;
    // Deck list layout: nested folder tree or flat list.
    deckListView: DeckListView;
    // Decks with totalCount strictly less than this number are hidden
    // from the list. Pinned decks are exempt. 0 disables the filter.
    minDeckCardCount: number;
    // Branch (section / folder / tag-folder) node ids the user has collapsed
    // in the unified deck tree. Synced across devices via data.json.
    collapsedDeckNodeIds: string[];
    // Latest statistics scopes picked, newest first.
    statisticsRecentScopes: string[];
    // Per-column widths (in pixels) for the flashcard manager table.
    // Empty object means use defaults from the grid template.
    managerColumnWidths: Record<string, number>;
    // Optional card browser columns that are shown.
    managerColumns: string[];
    // Width (px) of the AI generator's PDF pane; unset uses the default.
    aiPdfPaneWidth?: number;
    // Plugin version whose release notes have been shown. Empty means they
    // never have been, which is also true of a fresh install.
    lastSeenVersion: string;
    // Open the release notes tab after an update.
    showReleaseNotesOnUpdate: boolean;
  };

  // Backup Settings
  backup: {
    enableAutoBackup: boolean;
    maxBackups: number;
  };

  // Debug Settings
  debug: {
    enableLogging: boolean;
    performanceLogs: boolean;
  };

  // File location settings. All paths are vault-relative — empty/unset uses
  // the per-field default so existing installs are unaffected. The intended
  // use case is moving these files out of the hidden .obsidian/ folder so
  // iCloud syncs them at first-class priority instead of the deprioritized
  // hidden-directory tier.
  paths: {
    // Folder holding the SQLite DB. Default: plugin folder (".obsidian/plugins/decks").
    // Changes require a restart to take effect.
    dbFolder: string;
    // Folder for periodic backups. Default: plugin folder + "/backups".
    // Read on demand by BackupService, so changes take effect immediately
    // without restart.
    backupFolder: string;
    // Folder for the per-device .deckssynclog files. Default: vault root.
    // Changes require a restart to take effect.
    syncLogFolder: string;
    // Folder holding cached per-page PDF OCR text (reused across runs so the
    // same PDF is never OCR'd twice). Default: "Decks OCR" at the vault root.
    pdfCacheFolder: string;
    // Media of deck directory packages, shared with the DecksMD app. Default: "Decks media".
    directoryMediaFolder: string;
    // Copies of the PDFs attached to AI sessions. Default: "Decks AI sources".
    aiSourcesFolder: string;
  };

  // Internationalization
  i18n: {
    language: LanguagePreference; // "auto" follows Obsidian's getLanguage()
  };

  // AI features (global). Refactor prompts are per-DeckProfile; this section is
  // the global toggle + active provider/model. API keys are NOT stored here —
  // they live in a separate non-synced file (see AiKeyStore) so secrets never
  // land in data.json.
  ai: {
    enabled: boolean;
    provider: AiProviderId;
    models: Record<AiProviderId, string>;
    // True when the stored model for a provider is an intentional free-text
    // custom value (vs a curated preset). Lets us reset retired presets to the
    // default while preserving genuine custom entries.
    customModel: Partial<Record<AiProviderId, boolean>>;
    localBaseUrl: string; // for the openai-compatible provider
    // "auto" reads a PDF page's text layer where it is clean and transcribes the rest.
    pdfReading: PdfReading;
    // Development overrides for the hosted provider. Blank uses the defaults
    // baked into core; set them to run against a local site/worker.
    proBaseUrl: string;
    proSiteUrl: string;
    // Stable id for this install, minted on first sign-in. Survives signing out,
    // so re-linking replaces this device's entry instead of adding another.
    deviceId: string;
  };

  // Table template engine. Templates are authored as markdown files inside
  // `templateFolder` and synced to the deck_templates DB cache; empty disables.
  templates: {
    templateFolder: string;
  };

  // Exam session defaults used for selections without a profile of their own
  // (custom decks). Profile-mapped decks use their profile's exam settings.
  exam: ExamSettings;

  // Last package details used per deck note, so the next export starts from them.
  directoryExports: Record<string, DirectoryExportDetails>;
  // Who new packages are from, until an export says otherwise; the handle is made on first use.
  directoryPublisher: DpkgPublisher;

  // Internal tracking
  hasCreatedTestDeck: boolean;
  hasCreatedCanvasTestDeck: boolean;
  hasCreatedExamDeck: boolean;
  // One-time cleanup of orphaned cards left by deck deletions that ran without
  // FK cascade enforcement (pre-2.5.7 behaviour).
  orphanPruneV1Done?: boolean;
  // One-time pass writing anchor tokens for all reviewed cards (per device;
  // idempotent, so every device running it converges on the same bindings).
  anchorMigrationV1Done?: boolean;
  // One-time pass pointing cards at their deck's current path (renames left it stale).
  cardSourcePathRepairV1Done?: boolean;
  // One-time creation of the `<deckTag>/exams` tag mapping for the Exams
  // preset profile. Guarded so a user who deletes the mapping keeps it gone.
  examsPresetMappingDone?: boolean;
  // One-time re-read of notes whose deck tag sits on a heading, now limited to that section.
  sectionDecksRereadV1Done?: boolean;
}

export const DEFAULT_SETTINGS: DecksSettings = {
  review: {
    showProgress: true,
    showBreadcrumbs: true,
    enableKeyboardShortcuts: true,
    shortcuts: { ...DEFAULT_REVIEW_SHORTCUTS },
    sessionDuration: 25,
    nextDayStartsAt: 4,
    leechThreshold: 8,
    denseCardCharThreshold: 500,
    hasGlobalReviewCap: false,
    globalReviewCapAmount: 100,
  },

  parsing: {
    folderSearchPath: "", // Default: scan entire vault
    deckTag: "#decks",
    ignoredTags: [],
    inlineDelimiter: "::",
    inlineReverseDelimiter: ":::",
    reverseTag: "#reverse",
  },

  canvasDecks: {
    folderPath: "", // Default: canvas scanning disabled
    tagName: "#decks/canvas",
    spatialCards: true,
  },

  ui: {
    enableBackgroundRefresh: true,
    backgroundRefreshInterval: 120,
    enableNotices: false,
    hideAnchorTokensInEditor: true,
    pinnedDeckIds: [],
    deckListSort: "name-asc",
    deckListView: "tree",
    minDeckCardCount: 0,
    collapsedDeckNodeIds: [],
    statisticsRecentScopes: [],
    managerColumnWidths: {},
    managerColumns: [],
    lastSeenVersion: "",
    showReleaseNotesOnUpdate: true,
  },

  backup: {
    enableAutoBackup: true,
    maxBackups: 5,
  },

  debug: {
    enableLogging: false,
    performanceLogs: false,
  },

  paths: {
    dbFolder: "",
    backupFolder: "",
    syncLogFolder: "",
    pdfCacheFolder: "",
    directoryMediaFolder: "",
    aiSourcesFolder: "",
  },

  i18n: {
    language: "auto",
  },

  ai: {
    enabled: false,
    provider: "openai",
    models: {
      gemini: "gemini-3.5-flash",
      openai: "gpt-5.4-mini",
      claude: "claude-haiku-4-5-20251001",
      "openai-compatible": "gemma3",
      "decks-pro": DECKS_PRO_MODEL,
    },
    customModel: {},
    localBaseUrl: "http://localhost:11434/v1",
    pdfReading: "auto",
    proBaseUrl: "",
    proSiteUrl: "",
    deviceId: "",
  },

  templates: {
    templateFolder: "",
  },

  exam: { ...DEFAULT_EXAM_SETTINGS },

  directoryExports: {},
  directoryPublisher: { id: "", name: "" },

  hasCreatedTestDeck: false,
  hasCreatedCanvasTestDeck: false,
  hasCreatedExamDeck: false,
  orphanPruneV1Done: false,
  anchorMigrationV1Done: false,
  cardSourcePathRepairV1Done: false,
  examsPresetMappingDone: false,
  sectionDecksRereadV1Done: false,
};
