import {
  App,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  DropdownComponent,
  ButtonComponent,
  normalizePath,
  getLanguage,
} from "obsidian";
import type { DecksSettings } from "../../settings";
import {
  type ReviewShortcuts,
  DEFAULT_REVIEW_SHORTCUTS,
  displayShortcutKey,
  normalizeShortcutKey,
  matchesShortcut,
} from "../../utils/shortcuts";
import { BackupService } from "../../services/BackupService";
import DecksPlugin from "@/main";
import type { IDatabaseService } from "@/database/DatabaseFactory";
import type { FsrsWeightSet } from "@/database/types";
import { Logger } from "@/utils/logging";
import { OptimizeFsrsModal } from "./OptimizeFsrsModal";
import { OWN_KEY_PROVIDERS, providerLabel, resolveModelId } from "@/utils/ai-model-options";
import { creditNumber, type ProCredits } from "../../ai-notebook/credits.svelte";
import type { ProSubscription } from "../../services/DecksProAuth";
import { docUrl } from "../../utils/docs";
import { addExternalIcon } from "../../utils/external-icon";
import { createAppBanner } from "../store-badges";
import { richText, setCodeText } from "../../utils/rich-text";
import { delimiterChangeCounts } from "../../services/inline-counts";
import { confirmDelimiterChange } from "../config/InlineCardsModals";
import {
  type AiProviderId,
  DEFAULT_AI_SOURCES_FOLDER,
  DEFAULT_DIRECTORY_MEDIA_FOLDER,
  DEFAULT_PDF_OCR_FOLDER,
  DECKS_PRO_DEFAULT_BASE_URL,
  DECKS_PRO_SITE_URL,
  I18n,
  type LanguagePreference,
  PROVIDER_MODELS,
  SUPPORTED_LANGUAGES,
  lectureCredits,
  parseIgnoredTags,
  questionCredits,
  INLINE_DELIMITER_CHARS,
  DEFAULT_REVERSE_TAG,
  inlineDelimitersFrom,
  isValidReverseTag,
  validateInlineDelimiters,
  type InlineDelimiterReason,
  type InlineDelimiters,
  currentModel,
  FSRS7_SET_VERSION,
} from "@decks/core";

/** Exam questions the price example is given for. */
const PRICED_QUESTIONS = 20;

export class DecksSettingTab extends PluginSettingTab {
  private settings: DecksSettings;
  private saveSettings: () => Promise<void>;
  private performSync: (force?: boolean) => Promise<void>;
  private refreshViewStats: () => Promise<void>;
  private restartBackgroundRefresh: () => void;
  private startBackgroundRefresh: () => void;
  private stopBackgroundRefresh: () => void;
  private purgeDatabase: () => Promise<void>;
  private backupService: BackupService;
  private plugin: DecksPlugin;
  private db: IDatabaseService;
  private logger: Logger;
  // Cancels an in-progress review-shortcut key capture (only one at a time).
  private cancelShortcutCapture?: () => void;
  // Tracks when the user explicitly chose "Custom…" in the model picker so the
  // free-text field stays open even while the typed id matches no preset.
  private aiModelCustom = false;
  private fsrsSection: HTMLElement | null = null;
  private resyncTemplates: () => Promise<void>;

  constructor(
    app: App,
    plugin: DecksPlugin,
    settings: DecksSettings,
    db: IDatabaseService,
    saveSettings: () => Promise<void>,
    logger: Logger,
    performSync: (force?: boolean) => Promise<void>,
    refreshViewStats: () => Promise<void>,
    restartBackgroundRefresh: () => void,
    startBackgroundRefresh: () => void,
    stopBackgroundRefresh: () => void,
    purgeDatabase: () => Promise<void>,
    backupService: BackupService,
    resyncTemplates: () => Promise<void>
  ) {
    super(app, plugin);
    this.plugin = plugin;
    this.resyncTemplates = resyncTemplates;
    this.settings = settings;
    this.db = db;
    this.logger = logger;
    this.saveSettings = saveSettings;
    this.performSync = performSync;
    this.refreshViewStats = refreshViewStats;
    this.restartBackgroundRefresh = restartBackgroundRefresh;
    this.startBackgroundRefresh = startBackgroundRefresh;
    this.stopBackgroundRefresh = stopBackgroundRefresh;
    this.purgeDatabase = purgeDatabase;
    this.backupService = backupService;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    createAppBanner(containerEl);
    this.addProBanner(containerEl);

    // Language
    this.addLanguageSettings(containerEl);

    // Review Session Settings
    this.addReviewSettings(containerEl);

    // Keyboard shortcuts (standalone section)
    this.addKeyboardShortcutSettings(containerEl);

    // Parsing Settings
    this.addParsingSettings(containerEl);

    // Card templates (folder → deck_templates cache)
    this.addTemplateSettings(containerEl);

    // Canvas Decks Settings
    this.addCanvasDecksSettings(containerEl);

    // UI Settings
    this.addUISettings(containerEl);

    // AI features
    this.addAiSettings(containerEl);

    // Backup Settings
    this.addBackupSettings(containerEl);

    // FSRS optimization (async: reads the active trained weight set from the DB)
    this.fsrsSection = containerEl.createDiv();
    this.addFsrsOptimizationSettings(this.fsrsSection).catch((e) =>
      this.logger?.error?.("Failed to render FSRS settings", e)
    );

    // Debug Settings
    this.addDebugSettings(containerEl);

    // File locations (DB path, backups, sync logs)
    this.addPathsSettings(containerEl);

    // Database Management Settings
    this.addDatabaseSettings(containerEl);
  }

  // Template folder picker. Changing it rebuilds the template cache so cards
  // bind without a reload. The live preview of template faces lives in the
  // template file itself (a markdown codeblock postprocessor).
  private addTemplateSettings(containerEl: HTMLElement): void {
    const t = I18n.t.settings.templates;
    new Setting(containerEl)
      .setName(t.heading)
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon("info")
          .setTooltip(I18n.t.help.docs)
          .onClick(() => window.open(docUrl("cards/templates"), "_blank"))
      );

    if (!this.settings.templates) this.settings.templates = { templateFolder: "" };

    const folderOptions: Record<string, string> = { "": t.folderDefault };
    this.app.vault.getAllFolders().forEach((folder) => {
      folderOptions[folder.path] = folder.path;
    });

    new Setting(containerEl)
      .setName(t.folder)
      .setDesc(t.folderDesc)
      .addDropdown((dropdown) => {
        Object.entries(folderOptions).forEach(([value, display]) => {
          dropdown.addOption(value, display);
        });
        dropdown
          .setValue(normalizePath(this.settings.templates?.templateFolder || ""))
          .onChange(async (value) => {
            if (!this.settings.templates) {
              this.settings.templates = { templateFolder: "" };
            }
            this.settings.templates.templateFolder = value
              ? normalizePath(value)
              : "";
            await this.saveSettings();
            await this.resyncTemplates();
          });
      });
  }

  private addAiSettings(containerEl: HTMLElement): void {
    const s = I18n.t.settings.ai;
    new Setting(containerEl)
      .setName(s.heading)
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon("info")
          .setTooltip(I18n.t.help.docs)
          .onClick(() => window.open(docUrl("ai"), "_blank"))
      );

    // The provider/model/key fields render into their own container so toggling
    // "enabled" (or switching provider) rebuilds ONLY that container instead of
    // the whole settings tab. The enable toggle leads the block; the container
    // is appended after it so the provider fields render below.
    new Setting(containerEl)
      .setName(s.enabled)
      .setDesc(s.enabledDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.settings.ai.enabled).onChange(async (value) => {
          if (value === this.settings.ai.enabled) return;
          this.settings.ai.enabled = value;
          await this.saveSettings();
          void this.plugin.eachDecksView((view) => view.applyAiEnabledUpdate(value));
          this.renderAiProviderSettings(subContainer);
        })
      );

    const subContainer = containerEl.createDiv();
    this.renderAiProviderSettings(subContainer);
  }

  private renderAiProviderSettings(containerEl: HTMLElement): void {
    containerEl.empty();
    if (!this.settings.ai.enabled) return;

    const s = I18n.t.settings.ai;
    const provider = this.settings.ai.provider;
    const isPro = provider === "decks-pro";

    new Setting(containerEl).setName(s.providerDecksPro).setHeading();
    this.renderDecksProAccount(containerEl);
    if (isPro) {
      new Setting(containerEl)
        .setName(s.pdfReading)
        .setDesc(s.pdfReadingDesc)
        .addDropdown((dd) =>
          dd
            .addOption("auto", s.pdfReadingAuto)
            .addOption("transcribe", s.pdfReadingTranscribe)
            .setValue(this.settings.ai.pdfReading)
            .onChange(async (value) => {
              this.settings.ai.pdfReading = value === "transcribe" ? "transcribe" : "auto";
              await this.saveSettings();
            })
        );
    }

    new Setting(containerEl).setName(I18n.t.dashboard.aiOwnKey).setHeading();
    new Setting(containerEl)
      .setName(s.provider)
      .setDesc(I18n.t.credits.ownKeyFree)
      .addDropdown((dd) => {
        dd.addOption("decks-pro", s.providerNone);
        for (const id of OWN_KEY_PROVIDERS) dd.addOption(id, providerLabel(id));
        dd.setValue(provider).onChange(async (value) => {
          if (value === this.settings.ai.provider) return;
          this.settings.ai.provider = value as AiProviderId;
          await this.saveSettings();
          // Rebuild only this sub-container (shows/hides the local URL field).
          this.renderAiProviderSettings(containerEl);
        });
      });
    if (isPro) return;

    this.renderModelSetting(containerEl, provider);

    if (provider === "openai-compatible") {
      new Setting(containerEl)
        .setName(s.localBaseUrl)
        .setDesc(s.localBaseUrlDesc)
        .addText((text) =>
          text
            .setValue(this.settings.ai.localBaseUrl)
            .onChange(async (value) => {
              this.settings.ai.localBaseUrl = value.trim();
              await this.saveSettings();
            })
        );
    }

    // Credential lives in the non-synced AiKeyStore, never in data.json.
    new Setting(containerEl)
      .setName(s.apiKey)
      .setDesc(s.apiKeyDesc)
      .addText((text) => {
        text
          .setPlaceholder(s.apiKeyPlaceholder)
          .onChange(async (value) => {
            await this.plugin.aiKeyStore.set(provider, value);
          });
        text.inputEl.type = "password";
        // Block body is required: TextComponent.setValue() returns `this`, and
        // Obsidian components are thenables (BaseComponent.then). Returning the
        // component from a .then callback makes the Promise adopt it and recurse
        // through .then forever (hard freeze). The block returns undefined.
        void this.plugin.aiKeyStore.get(provider).then((k) => {
          text.setValue(k);
        });
      });
  }

  /** The hosted provider's account: signing in, or the credits and what they pay for. */
  private renderDecksProAccount(containerEl: HTMLElement): void {
    const s = I18n.t.settings.ai;

    const panel = containerEl.createDiv();
    const render = () => {
      panel.empty();
      // Its own element, so a slower earlier render cannot write into this one.
      void this.renderProAccountInto(panel.createDiv(), render);
    };
    render();

    // Development overrides: point the plugin at a locally running site and
    // worker so the sign-in hand-off can be exercised before deploying. Guarded
    // by the build-time flag, so these are stripped from release builds.
    if (__DECKS_DEV__) {
      new Setting(containerEl)
        .setName(s.serverUrl)
        .setDesc(s.serverUrlDesc)
        .addText((text) =>
          text
            .setPlaceholder(DECKS_PRO_DEFAULT_BASE_URL)
            .setValue(this.settings.ai.proBaseUrl ?? "")
            .onChange(async (value) => {
              this.settings.ai.proBaseUrl = value.trim();
              await this.saveSettings();
            }),
        );

      new Setting(containerEl)
        .setName(s.siteUrl)
        .setDesc(s.siteUrlDesc)
        .addText((text) =>
          text
            .setPlaceholder(DECKS_PRO_SITE_URL)
            .setValue(this.settings.ai.proSiteUrl ?? "")
            .onChange(async (value) => {
              this.settings.ai.proSiteUrl = value.trim();
              await this.saveSettings();
            }),
        );
    }
  }

  private async renderProAccountInto(
    panel: HTMLElement,
    rerender: () => void,
  ): Promise<void> {
    const s = I18n.t.settings.ai;
    const auth = this.plugin.decksProAuth;
    const credits = this.plugin.proCredits;
    const signedIn = await auth.isSignedIn();

    if (!signedIn) {
      new Setting(panel)
        .setName(s.account)
        .setDesc(`${s.accountSignedOut} ${I18n.t.credits.startFree}`)
        .addButton((button) =>
          button
            .setButtonText(s.signIn)
            .setCta()
            .onClick(() => {
              auth.startSignIn(this.plugin.app.vault.getName());
              new Notice(s.signInPending);
            }),
        )
        .addButton((button) =>
          button
            .setButtonText(I18n.t.credits.seePacks)
            .onClick(() => credits.buy()),
        );
      return;
    }

    const account = new Setting(panel).setName(s.account).setDesc(s.accountLoading);
    account.addButton((button) =>
      button.setButtonText(s.signOut).onClick(async () => {
        await auth.signOut();
        await credits.reload();
        new Notice(s.signOutDone);
        rerender();
      }),
    );

    await credits.refresh();
    const data = credits.account;
    if (!data) {
      account.setDesc(s.accountError);
      account.addButton((button) => button.setButtonText(I18n.t.credits.checkNow).onClick(rerender));
      return;
    }
    account.setDesc(
      data.user.email
        ? I18n.format(s.accountSignedInAs, { email: data.user.email })
        : s.accountSignedIn,
    );

    if (credits.metered) this.renderCredits(panel, credits, rerender);
    else if (data.subscription) this.renderSubscription(panel, data.subscription);
    if (!data.subscription) {
      new Setting(panel)
        .setName(s.manageAccount)
        .setDesc(I18n.t.credits.manageDesc)
        .addButton((button) => {
          button.setButtonText(s.open).onClick(() => window.open(auth.accountUrl(), "_blank"));
          addExternalIcon(button.buttonEl);
        });
    }
  }

  private renderCredits(panel: HTMLElement, credits: ProCredits, rerender: () => void): void {
    const c = I18n.t.credits;
    const lectures = credits.lectures;
    const balance = new Setting(panel)
      .setName(c.title)
      .setDesc(
        [
          lectures > 0 ? I18n.format(c.lectureDecks, { count: creditNumber(lectures) }) : "",
          c.worksInApp,
        ]
          .filter(Boolean)
          .join(" · "),
      )
      .addButton((button) => button.setButtonText(c.history).onClick(() => credits.showHistory()))
      .addButton((button) => {
        button.setButtonText(c.buy).setCta().onClick(() => credits.buy());
        addExternalIcon(button.buttonEl);
      });
    balance.nameEl.createSpan({
      cls: "decks-credits-num decks-credits-setting-num",
      text: creditNumber(credits.balance),
    });

    new Setting(panel)
      .setDesc(c.buyOpensSite)
      .addButton((button) => button.setButtonText(c.checkNow).onClick(rerender));

    const estimates = credits.estimates;
    if (!estimates) return;
    const about = (count: number): string => I18n.format(c.paysAbout, { count: creditNumber(count) });
    const pays = new Setting(panel).setName(c.paysFor);
    pays.descEl.createDiv({
      text: [
        `${c.paysCards}: ${about(lectureCredits(estimates))}`,
        `${c.paysQuestions}: ${about(questionCredits(estimates, PRICED_QUESTIONS))}`,
        `${c.paysChat}: ${c.paysUnder}`,
      ].join(" · "),
    });
    pays.descEl.createDiv({ text: c.estimateFirst });
  }

  private renderSubscription(panel: HTMLElement, subscription: ProSubscription): void {
    const s = I18n.t.settings.ai;
    const statusLabels: Record<string, string> = {
      active: s.subscriptionActive,
      on_trial: s.subscriptionTrial,
      past_due: s.subscriptionPastDue,
      cancelled: s.subscriptionCancelled,
      expired: s.subscriptionExpired,
      paused: s.subscriptionPaused,
    };
    new Setting(panel)
      .setName(s.subscriptionStatus)
      .setDesc(statusLabels[subscription.status] ?? subscription.status)
      .addButton((button) =>
        button
          .setButtonText(s.manageSubscription)
          .onClick(() =>
            window.open(
              subscription.customer_portal_url ?? this.plugin.decksProAuth.accountUrl(),
              "_blank",
            ),
          ),
      );
  }

  // The local (openai-compatible) provider keeps a free-text model field since
  // its ids depend on the running server; hosted providers get a curated
  // dropdown plus a "Custom…" option that reveals a free-text field.
  private renderModelSetting(
    containerEl: HTMLElement,
    provider: AiProviderId,
  ): void {
    const s = I18n.t.settings.ai;
    const current = this.settings.ai.models[provider] ?? "";

    if (provider === "openai-compatible") {
      new Setting(containerEl)
        .setName(s.model)
        .setDesc(s.modelDesc)
        .addText((text) =>
          text.setValue(current).onChange(async (value) => {
            this.settings.ai.models[provider] = value.trim();
            await this.saveSettings();
          }),
        );
      return;
    }

    const CUSTOM = "__custom__";
    const presets = PROVIDER_MODELS[provider];
    this.settings.ai.customModel ??= {};
    const isCustom = this.settings.ai.customModel[provider] ?? false;

    // Retirement: a non-custom stored id that is no longer offered (a model we
    // removed in an update) falls back to the first preset; persist so saved
    // state matches the dropdown.
    const selectedId = resolveModelId(provider, current, isCustom);
    if (selectedId !== current) {
      this.settings.ai.models[provider] = selectedId;
      this.settings.ai.customModel[provider] = false;
      void this.saveSettings();
    }

    new Setting(containerEl)
      .setName(s.model)
      .setDesc(s.modelDesc)
      .addDropdown((dd) => {
        for (const m of presets) dd.addOption(m.id, m.name);
        dd.addOption(CUSTOM, s.modelCustom);
        dd.setValue(isCustom ? CUSTOM : selectedId);
        dd.onChange(async (value) => {
          this.settings.ai.customModel ??= {};
          if (value === CUSTOM) {
            this.settings.ai.customModel[provider] = true;
            await this.saveSettings();
            this.renderAiProviderSettings(containerEl);
            return;
          }
          this.settings.ai.customModel[provider] = false;
          this.settings.ai.models[provider] = value;
          await this.saveSettings();
          this.renderAiProviderSettings(containerEl);
        });
      });

    if (isCustom) {
      new Setting(containerEl)
        .setName(s.modelCustomLabel)
        .addText((text) =>
          text.setValue(current).onChange(async (value) => {
            this.settings.ai.models[provider] = value.trim();
            await this.saveSettings();
          }),
        );
    }
  }

  private addProBanner(containerEl: HTMLElement): void {
    const banner = containerEl.createDiv({ cls: "decks-pro-banner" });
    const text = banner.createDiv({ cls: "decks-pro-banner-text" });
    text.createDiv({ cls: "decks-pro-banner-title", text: I18n.t.pro.heading });
    text.createDiv({ cls: "decks-pro-banner-body", text: I18n.t.pro.body });
    banner.createEl("a", {
      cls: "decks-pro-banner-cta",
      text: I18n.t.pro.cta,
      attr: { href: `${DECKS_PRO_SITE_URL}/pricing/` },
    });
  }

  private addLanguageSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.language.heading).setHeading();

    new Setting(containerEl)
      .setName(I18n.t.settings.language.name)
      .setDesc(I18n.t.settings.language.desc)
      .addDropdown((dropdown) => {
        dropdown.addOption("auto", I18n.t.settings.language.auto);
        for (const lang of SUPPORTED_LANGUAGES) {
          dropdown.addOption(lang.code, lang.label);
        }
        dropdown
          .setValue(this.settings.i18n?.language ?? "auto")
          .onChange(async (value) => {
            this.settings.i18n = { language: value as LanguagePreference };
            await this.saveSettings();
            // Re-resolve language and re-render this settings tab immediately,
            // so the user sees the change confirmed in the new language.
            // Other already-mounted views (deck list, review modal, commands)
            // still need a plugin reload to pick it up.
            I18n.init(this.settings, getLanguage());
            new Notice(I18n.t.notices.languageChanged);
            this.display();
          });
      });
  }

  private addPathsSettings(containerEl: HTMLElement): void {
    const configDir = this.plugin.app.vault.configDir;
    const pluginFolder = `${configDir}/plugins/${this.plugin.manifest.id}`;

    new Setting(containerEl).setName(I18n.t.settings.paths.heading).setHeading();
    containerEl.createEl("p", {
      text: I18n.format(I18n.t.settings.paths.paragraph, { configDir }),
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.dbFolder)
      .setDesc(I18n.format(I18n.t.settings.paths.dbFolderDesc, { pluginFolder }))
      .addText((text) =>
        text
          .setPlaceholder(pluginFolder)
          .setValue(this.settings.paths.dbFolder)
          .onChange(async (value) => {
            this.settings.paths.dbFolder = value.trim();
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.backupFolder)
      .setDesc(I18n.format(I18n.t.settings.paths.backupFolderDesc, { pluginFolder }))
      .addText((text) =>
        text
          .setPlaceholder(
            I18n.format(I18n.t.settings.paths.backupFolderPlaceholder, { pluginFolder })
          )
          .setValue(this.settings.paths.backupFolder)
          .onChange(async (value) => {
            this.settings.paths.backupFolder = value.trim();
            await this.saveSettings();
            // BackupService reads the folder on demand; nudge it now so
            // "available backups" picks up the new location immediately.
            const newFolder = this.settings.paths.backupFolder.trim();
            this.plugin.refreshBackupFolder?.(newFolder);
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.syncLogFolder)
      .setDesc(I18n.t.settings.paths.syncLogFolderDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.paths.syncLogFolderPlaceholder)
          .setValue(this.settings.paths.syncLogFolder)
          .onChange(async (value) => {
            this.settings.paths.syncLogFolder = value.trim();
            await this.saveSettings();
          })
      );

    const identity = new Setting(containerEl).setName(I18n.t.settings.cardIdentity);
    void this.plugin
      .cardIdentityPending()
      // A block body: returning the Setting, which has its own `then`, would hang the promise chain.
      .then((pending) => {
        identity.setDesc(
          pending === 0
            ? I18n.t.settings.cardIdentityUpToDate
            : I18n.format(I18n.t.settings.cardIdentityPending, { count: pending })
        );
      })
      .catch((error: unknown) => console.debug("Card identity status unavailable", error));

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.pdfCacheFolder)
      .setDesc(I18n.format(I18n.t.settings.paths.pdfCacheFolderDesc, { folder: DEFAULT_PDF_OCR_FOLDER }))
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_PDF_OCR_FOLDER)
          .setValue(this.settings.paths.pdfCacheFolder)
          .onChange(async (value) => {
            this.settings.paths.pdfCacheFolder = value.trim();
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.directoryMediaFolder)
      .setDesc(I18n.format(I18n.t.settings.paths.directoryMediaFolderDesc, { folder: DEFAULT_DIRECTORY_MEDIA_FOLDER }))
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_DIRECTORY_MEDIA_FOLDER)
          .setValue(this.settings.paths.directoryMediaFolder)
          .onChange(async (value) => {
            this.settings.paths.directoryMediaFolder = value.trim();
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.paths.aiSourcesFolder)
      .setDesc(I18n.format(I18n.t.settings.paths.aiSourcesFolderDesc, { folder: DEFAULT_AI_SOURCES_FOLDER }))
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_AI_SOURCES_FOLDER)
          .setValue(this.settings.paths.aiSourcesFolder)
          .onChange(async (value) => {
            this.settings.paths.aiSourcesFolder = value.trim();
            await this.saveSettings();
          })
      );
  }

  // Built off the page and swapped in whole, so the tab keeps its scroll position.
  private refreshFsrsSection(): void {
    const old = this.fsrsSection;
    if (!old) return;
    const fresh = activeDocument.createElement("div");
    this.fsrsSection = fresh;
    this.addFsrsOptimizationSettings(fresh)
      .then(() => old.replaceWith(fresh))
      .catch((e) => this.logger?.error?.("Failed to render FSRS settings", e));
  }

  private async addFsrsOptimizationSettings(containerEl: HTMLElement): Promise<void> {
    new Setting(containerEl)
      .setName(I18n.t.settings.fsrs.heading)
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon("info")
          .setTooltip(I18n.t.help.docs)
          .onClick(() => window.open(docUrl("reviewing/optimizer"), "_blank"))
      );

    const model = await currentModel(this.db);
    const active = model.setId
      ? await this.db.getActiveTrainedWeightSet(model.model === "fsrs-7" ? FSRS7_SET_VERSION : undefined)
      : null;
    const desc = this.formatFsrsDescription(active, model.model === "fsrs-6");

    const setting = new Setting(containerEl)
      .setName(I18n.t.settings.fsrs.optimize)
      .setDesc(desc);

    setting.addButton((b) =>
      b
        .setButtonText(I18n.t.settings.fsrs.optimizeButton)
        .setCta()
        .onClick(() => {
          new OptimizeFsrsModal(
            this.app,
            this.db,
            this.settings.review.nextDayStartsAt,
            this.logger,
            () => this.refreshFsrsSection(),
            () => this.plugin.devicesWithoutFsrs7()
          ).open();
        })
    );

    if (active) {
      setting.addButton((b) =>
        b
          .setButtonText(I18n.t.settings.fsrs.resetButton)
          .setWarning()
          .onClick(async () => {
            await this.db.clearTrainedWeights();
            await this.db.clearTrainedWeights(FSRS7_SET_VERSION);
            new Notice(I18n.t.notices.trainedParamsCleared);
            this.refreshFsrsSection();
          })
      );
    }
  }

  private formatFsrsDescription(active: FsrsWeightSet | null, legacy: boolean): string {
    if (!active) {
      return I18n.t.settings.fsrs.descUntrained;
    }
    const when = active.trainedAt
      ? new Date(active.trainedAt).toLocaleString()
      : I18n.t.settings.fsrs.descTrainedUnknownWhen;
    if (legacy) return I18n.format(I18n.t.settings.fsrs.descLegacy, { when });
    const before =
      active.beforeLogLoss?.toFixed(4) ?? I18n.t.settings.fsrs.descTrainedMissingMetric;
    const after =
      active.afterLogLoss?.toFixed(4) ?? I18n.t.settings.fsrs.descTrainedMissingMetric;
    return I18n.format(I18n.t.settings.fsrs.descTrained, {
      when,
      count: active.reviewsTrained.toLocaleString(),
      before,
      after,
    });
  }

  // Five capturable review keys (four ratings + reveal/advance).
  // Standalone "Keyboard shortcuts" section: the master toggle plus the nested,
  // customizable review keys (shown only while enabled).
  private addKeyboardShortcutSettings(containerEl: HTMLElement): void {
    const s = I18n.t.settings.review;
    new Setting(containerEl).setName(s.keyboardShortcuts).setHeading();

    new Setting(containerEl)
      .setName(s.enableShortcuts)
      .setDesc(s.keyboardShortcutsDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.review.enableKeyboardShortcuts)
          .onChange(async (value) => {
            this.settings.review.enableKeyboardShortcuts = value;
            await this.saveSettings();
            this.renderReviewShortcutRows(shortcutsEl);
          })
      );

    const shortcutsEl = containerEl.createDiv({ cls: "decks-nested-settings" });
    this.renderReviewShortcutRows(shortcutsEl);
  }

  // Renders the customizable review keys into the (indented) sub-container.
  // Hidden when keyboard shortcuts are disabled.
  private renderReviewShortcutRows(containerEl: HTMLElement): void {
    this.cancelShortcutCapture?.();
    containerEl.empty();
    if (!this.settings.review.enableKeyboardShortcuts) return;

    const s = I18n.t.settings.review;
    const rl = I18n.t.review; // reuse the already-translated rating labels
    const actions: Array<{ key: keyof ReviewShortcuts; name: string }> = [
      { key: "again", name: rl.again },
      { key: "hard", name: rl.hard },
      { key: "good", name: rl.good },
      { key: "easy", name: rl.easy },
      { key: "reveal", name: s.shortcutReveal },
    ];
    const buttons = new Map<keyof ReviewShortcuts, ButtonComponent>();
    const refresh = (): void => {
      for (const { key } of actions) {
        buttons
          .get(key)
          ?.setButtonText(displayShortcutKey(this.settings.review.shortcuts[key]));
      }
    };

    new Setting(containerEl)
      .setName(s.shortcutsHeading)
      .setDesc(s.shortcutsHeadingDesc);

    for (const { key, name } of actions) {
      new Setting(containerEl).setName(name).addButton((btn) => {
        buttons.set(key, btn);
        btn
          .setButtonText(displayShortcutKey(this.settings.review.shortcuts[key]))
          .onClick(() => this.captureShortcut(key, btn, refresh));
      });
    }

    new Setting(containerEl).addButton((btn) =>
      btn.setButtonText(s.shortcutResetDefaults).onClick(async () => {
        this.cancelShortcutCapture?.();
        this.settings.review.shortcuts = { ...DEFAULT_REVIEW_SHORTCUTS };
        await this.saveSettings();
        refresh();
      })
    );
  }

  private captureShortcut(
    action: keyof ReviewShortcuts,
    btn: ButtonComponent,
    refresh: () => void
  ): void {
    const s = I18n.t.settings.review;
    // Only one capture at a time.
    this.cancelShortcutCapture?.();
    btn.setButtonText(s.shortcutPressKey);

    const onKey = (evt: KeyboardEvent): void => {
      // Ignore a bare modifier press — wait for the real key.
      if (["Shift", "Control", "Alt", "Meta"].includes(evt.key)) return;
      evt.preventDefault();
      evt.stopPropagation();
      this.cancelShortcutCapture?.();
      if (evt.key === "Escape") return; // cancel, keep current binding

      const nextKey = normalizeShortcutKey(evt.key);
      const shortcuts = this.settings.review.shortcuts;
      const clashes = (
        Object.keys(shortcuts) as Array<keyof ReviewShortcuts>
      ).some((k) => k !== action && matchesShortcut(shortcuts[k], nextKey));
      if (clashes) {
        new Notice(s.shortcutDuplicate);
        return;
      }
      shortcuts[action] = nextKey;
      void this.saveSettings().then(refresh);
    };

    activeDocument.addEventListener("keydown", onKey, true);
    this.cancelShortcutCapture = (): void => {
      activeDocument.removeEventListener("keydown", onKey, true);
      this.cancelShortcutCapture = undefined;
      refresh();
    };
  }

  private addReviewSettings(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName(I18n.t.settings.review.heading)
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon("info")
          .setTooltip(I18n.t.help.docs)
          .onClick(() => window.open(docUrl("organizing/settings"), "_blank"))
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.showProgress)
      .setDesc(I18n.t.settings.review.showProgressDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.review.showProgress)
          .onChange(async (value) => {
            this.settings.review.showProgress = value;
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.showBreadcrumbs)
      .setDesc(I18n.t.settings.review.showBreadcrumbsDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.review.showBreadcrumbs)
          .onChange(async (value) => {
            this.settings.review.showBreadcrumbs = value;
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.sessionDuration)
      .setDesc(I18n.t.settings.review.sessionDurationDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.review.sessionDurationPlaceholder)
          .setValue(this.settings.review.sessionDuration.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num >= 1 && num <= 60) {
              this.settings.review.sessionDuration = num;
              await this.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.studyDayStartsAt)
      .setDesc(I18n.t.settings.review.studyDayStartsAtDesc)
      .addSlider((slider) =>
        slider
          .setLimits(0, 23, 1)
          .setValue(this.settings.review.nextDayStartsAt)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.settings.review.nextDayStartsAt = value;
            await this.saveSettings();
          })
      );

    // Global daily review cap across all decks (dependent amount + toggle).
    const globalReviewCapSetting = new Setting(containerEl)
      .setName(I18n.t.settings.review.globalReviewCap)
      .setDesc(I18n.t.settings.review.globalReviewCapDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.review.globalReviewCapPlaceholder)
          .setValue(this.settings.review.globalReviewCapAmount.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num >= 1 && num <= 99999) {
              this.settings.review.globalReviewCapAmount = num;
              await this.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.enableGlobalReviewCap)
      .setDesc(I18n.t.settings.review.enableGlobalReviewCapDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.review.hasGlobalReviewCap)
          .onChange(async (value) => {
            this.settings.review.hasGlobalReviewCap = value;
            await this.saveSettings();
            globalReviewCapSetting.setDisabled(!value);
          })
      );
    globalReviewCapSetting.setDisabled(!this.settings.review.hasGlobalReviewCap);

    new Setting(containerEl)
      .setName(I18n.t.settings.review.leechThreshold)
      .setDesc(I18n.t.settings.review.leechThresholdDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.review.leechThresholdPlaceholder)
          .setValue(this.settings.review.leechThreshold.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num >= 1 && num <= 100) {
              this.settings.review.leechThreshold = num;
              await this.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.review.denseCardCharThreshold)
      .setDesc(I18n.t.settings.review.denseCardCharThresholdDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.review.denseCardCharThresholdPlaceholder)
          .setValue(this.settings.review.denseCardCharThreshold.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num >= 50 && num <= 5000) {
              this.settings.review.denseCardCharThreshold = num;
              await this.saveSettings();
            }
          })
      );
  }

  private isValidDeckTag(tag: string): boolean {
    return /^#[a-z0-9][a-z0-9_-]*$/.test(tag);
  }

  private async migrateTagMappings(oldTag: string, newTag: string): Promise<void> {
    const mappings = await this.db.getAllTagMappings();
    for (const mapping of mappings) {
      if (mapping.tag === oldTag || mapping.tag.startsWith(oldTag + "/")) {
        const migratedTag = newTag + mapping.tag.slice(oldTag.length);
        await this.db.deleteTagMapping(mapping.id);
        await this.db.createTagMapping(mapping.profileId, migratedTag);
      }
    }
    await this.db.save();
  }

  private addParsingSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.parsing.heading).setHeading();

    let previousTag = this.settings.parsing.deckTag;

    new Setting(containerEl)
      .setName(I18n.t.settings.parsing.deckTag)
      .setDesc(
        I18n.format(I18n.t.settings.parsing.deckTagDesc, {
          tag: this.settings.parsing.deckTag,
        })
      )
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.parsing.deckTagPlaceholder)
          .setValue(this.settings.parsing.deckTag)
          .onChange(async (value) => {
            const trimmed = value.trim().toLowerCase();
            if (this.isValidDeckTag(trimmed) && trimmed !== previousTag) {
              const oldTag = previousTag;
              this.settings.parsing.deckTag = trimmed;
              previousTag = trimmed;
              await this.saveSettings();
              await this.migrateTagMappings(oldTag, trimmed);
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.parsing.ignoredTags)
      .setDesc(I18n.t.settings.parsing.ignoredTagsDesc)
      .addTextArea((text) =>
        text
          .setPlaceholder(I18n.t.settings.parsing.ignoredTagsPlaceholder)
          .setValue(this.settings.parsing.ignoredTags.join(", "))
          .onChange(async (value) => {
            this.settings.parsing.ignoredTags = parseIgnoredTags(value);
            await this.saveSettings();
          })
      );

    // Get all folders for dropdown options
    const folderOptions: Record<string, string> = {
      "": I18n.t.settings.parsing.folderSearchPathDefault,
    };

    this.app.vault.getAllFolders().forEach((folder) => {
      folderOptions[folder.path] = folder.path;
    });

    new Setting(containerEl)
      .setName(I18n.t.settings.parsing.folderSearchPath)
      .setDesc(I18n.t.settings.parsing.folderSearchPathDesc)
      .addDropdown((dropdown) => {
        // Add options to dropdown
        Object.entries(folderOptions).forEach(([value, display]) => {
          dropdown.addOption(value, display);
        });

        dropdown
          .setValue(normalizePath(this.settings.parsing.folderSearchPath))
          .onChange(async (value) => {
            this.settings.parsing.folderSearchPath = normalizePath(value);
            await this.saveSettings();
          });
      });

    this.addReverseTagSetting(containerEl);
    this.addInlineDelimiterSettings(containerEl);
  }

  // Applied when the field is left, not while typing: each change reads the tagged notes again.
  private addReverseTagSetting(containerEl: HTMLElement): void {
    const t = I18n.t.reverseTag;
    const { parsing } = this.settings;
    const setting = new Setting(containerEl).setName(t.name);
    setCodeText(setting.descEl, t.desc, { example: `## Vocabulary ${parsing.reverseTag || DEFAULT_REVERSE_TAG}` });
    const error = containerEl.createDiv({ cls: "decks-inline-delimiter-error", attr: { role: "alert" }, text: t.invalid });
    error.hide();
    setting.addText((text) => {
      const typed = (): string => {
        const bare = text.getValue().trim().replace(/^#+/, "");
        return bare === "" ? "" : `#${bare}`;
      };
      const usable = (): boolean => typed() === "" || isValidReverseTag(typed(), parsing.deckTag);
      text.setPlaceholder(DEFAULT_REVERSE_TAG).setValue(parsing.reverseTag).onChange(() => {
        text.inputEl.toggleClass("decks-is-invalid", !usable());
        error.toggle(!usable());
      });
      text.inputEl.setAttr("spellcheck", "false");
      const apply = async (): Promise<void> => {
        const before = parsing.reverseTag;
        const after = typed();
        if (!usable() || after === before) return;
        parsing.reverseTag = after;
        text.setValue(after);
        await this.saveSettings();
        const result = await this.plugin.rereadReverseTagDecks(before, after);
        if (result.added + result.removed > 0) new Notice(I18n.format(t.rereadNotice, result));
      };
      text.inputEl.addEventListener("change", () => void apply().catch(console.error));
    });
  }

  // Nothing changes while typing: only "Change delimiter" applies a new pair, after counts.
  private addInlineDelimiterSettings(containerEl: HTMLElement): void {
    const t = I18n.t.inlineCards;
    new Setting(containerEl).setName(t.settingsHeading).setHeading();
    let current = inlineDelimitersFrom(this.settings.parsing);
    const draft = { ...current };
    const example = (delimiter: string) => `${t.exampleFront}${delimiter}${t.exampleBack}`;
    const inputs: Partial<Record<keyof InlineDelimiters, HTMLInputElement>> = {};
    const errors: Partial<Record<keyof InlineDelimiters, HTMLElement>> = {};
    let button: ButtonComponent | null = null;

    const field = (key: keyof InlineDelimiters, name: string, desc: string): void => {
      const setting = new Setting(containerEl).setName(name);
      const describe = () => setCodeText(setting.descEl, desc, { example: example(draft[key]) });
      describe();
      setting.addText((text) => {
        inputs[key] = text.inputEl;
        text.inputEl.addClass("decks-inline-delimiter-input");
        text.inputEl.setAttr("spellcheck", "false");
        text.setValue(draft[key]).onChange((value) => {
          draft[key] = value.trim();
          describe();
          refresh();
        });
      });
      errors[key] = containerEl.createDiv({ cls: "decks-inline-delimiter-error", attr: { role: "alert" } });
      errors[key]?.hide();
    };

    const refresh = (): void => {
      const issue = validateInlineDelimiters(draft.oneWay, draft.twoWay);
      for (const key of ["oneWay", "twoWay"] as const) {
        const own = issue?.field === key;
        inputs[key]?.toggleClass("decks-is-invalid", own);
        const el = errors[key];
        if (!el) continue;
        el.empty();
        if (own && issue) {
          this.renderDelimiterIssue(el, issue.reason);
          el.show();
        } else {
          el.hide();
        }
      }
      const unchanged = draft.oneWay === current.oneWay && draft.twoWay === current.twoWay;
      button?.setDisabled(issue !== null || unchanged);
    };

    field("oneWay", t.oneWayName, t.oneWayDesc);
    field("twoWay", t.twoWayName, t.twoWayDesc);
    new Setting(containerEl).setDesc(t.changeDesc).addButton((b) => {
      button = b;
      b.setButtonText(t.changeButton)
        .setClass("decks-confirm-danger")
        .onClick(async () => {
          const before = { ...current };
          const after = { ...draft };
          const decks = await this.db.getAllDecksWithProfiles();
          const counts = await delimiterChangeCounts(this.app, decks, before, after);
          if (!(await confirmDelimiterChange(this.app, before, after, counts))) return;
          this.settings.parsing.inlineDelimiter = after.oneWay;
          this.settings.parsing.inlineReverseDelimiter = after.twoWay;
          await this.saveSettings();
          current = after;
          refresh();
          const result = await this.plugin.rereadInlineCardDecks();
          new Notice(I18n.format(t.rereadNotice, result));
        });
    });
    refresh();
  }

  private renderDelimiterIssue(el: HTMLElement, reason: InlineDelimiterReason): void {
    const t = I18n.t.inlineCards;
    const chars = INLINE_DELIMITER_CHARS.split("").join(" ");
    if (reason === "characters") richText(el, t.errorCharacters, { characters: chars }, { code: ["characters"] });
    else if (reason === "url") richText(el, t.errorUrl, { examples: "// :/" }, { code: ["examples"] });
    else if (reason === "same") el.setText(t.errorSame);
    else richText(el, t.errorOverlap, { example: ":: :::" }, { code: ["example"] });
  }

  private isValidCanvasTag(tag: string): boolean {
    return /^#[a-z0-9][a-z0-9_/-]*$/.test(tag);
  }

  private addCanvasDecksSettings(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName(I18n.t.settings.canvasDecks.heading)
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon("info")
          .setTooltip(I18n.t.help.docs)
          .onClick(() => window.open(docUrl("cards/canvas"), "_blank"))
      );

    // Folder picker dropdown reusing the same getAllFolders() pattern.
    const folderOptions: Record<string, string> = {
      "": I18n.t.settings.canvasDecks.folderPathDefault,
    };
    this.app.vault.getAllFolders().forEach((folder) => {
      folderOptions[folder.path] = folder.path;
    });

    new Setting(containerEl)
      .setName(I18n.t.settings.canvasDecks.folderPath)
      .setDesc(I18n.t.settings.canvasDecks.folderPathDesc)
      .addDropdown((dropdown) => {
        Object.entries(folderOptions).forEach(([value, display]) => {
          dropdown.addOption(value, display);
        });
        dropdown
          .setValue(normalizePath(this.settings.canvasDecks.folderPath))
          .onChange(async (value) => {
            this.settings.canvasDecks.folderPath = normalizePath(value);
            await this.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(I18n.t.settings.canvasDecks.tagName)
      .setDesc(I18n.t.settings.canvasDecks.tagNameDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.canvasDecks.tagNamePlaceholder)
          .setValue(this.settings.canvasDecks.tagName)
          .onChange(async (value) => {
            const trimmed = value.trim().toLowerCase();
            if (this.isValidCanvasTag(trimmed)) {
              this.settings.canvasDecks.tagName = trimmed;
              await this.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.canvasDecks.spatialCards)
      .setDesc(I18n.t.settings.canvasDecks.spatialCardsDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.canvasDecks.spatialCards !== false)
          .onChange(async (value) => {
            this.settings.canvasDecks.spatialCards = value;
            await this.saveSettings();
            await this.plugin.resyncCanvasDecks();
          })
      );
  }

  private addUISettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.ui.heading).setHeading();

    const intervalSetting = new Setting(containerEl)
      .setName(I18n.t.settings.ui.backgroundRefreshInterval)
      .setDesc(I18n.t.settings.ui.backgroundRefreshIntervalDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.ui.backgroundRefreshIntervalPlaceholder)
          .setValue(this.settings.ui.backgroundRefreshInterval.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num >= 1 && num <= 60) {
              this.settings.ui.backgroundRefreshInterval = num;
              await this.saveSettings();
              // Restart background refresh with new interval
              this.restartBackgroundRefresh();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.ui.enableBackgroundRefresh)
      .setDesc(I18n.t.settings.ui.enableBackgroundRefreshDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.ui.enableBackgroundRefresh)
          .onChange(async (value) => {
            this.settings.ui.enableBackgroundRefresh = value;
            await this.saveSettings();

            // Enable/disable interval setting based on toggle
            intervalSetting.setDisabled(!value);

            // Start or stop background refresh based on setting
            if (value) {
              this.startBackgroundRefresh();
            } else {
              this.stopBackgroundRefresh();
            }
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.ui.enableNotices)
      .setDesc(I18n.t.settings.ui.enableNoticesDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.ui.enableNotices)
          .onChange(async (value) => {
            this.settings.ui.enableNotices = value;
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.ui.hideAnchorTokens)
      .setDesc(I18n.t.settings.ui.hideAnchorTokensDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.ui.hideAnchorTokensInEditor)
          .onChange(async (value) => {
            this.settings.ui.hideAnchorTokensInEditor = value;
            await this.saveSettings();
            this.plugin.applyEditorExtensions();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.ui.minDeckCardCount)
      .setDesc(I18n.t.settings.ui.minDeckCardCountDesc)
      .addText((text) =>
        text
          .setPlaceholder(I18n.t.settings.ui.minDeckCardCountPlaceholder)
          .setValue(String(this.settings.ui.minDeckCardCount))
          .onChange(async (value) => {
            const n = Number.parseInt(value, 10);
            const next = Number.isFinite(n) && n >= 0 ? n : 0;
            this.settings.ui.minDeckCardCount = next;
            await this.saveSettings();
            // Push the new threshold into the sidepanel if it's mounted
            // so the user sees the filter apply without reopening.
            void this.plugin.eachDecksView((view) => view.applyMinDeckCardCountUpdate(next));
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.ui.showReleaseNotesOnUpdate)
      .setDesc(I18n.t.settings.ui.showReleaseNotesOnUpdateDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.ui.showReleaseNotesOnUpdate)
          .onChange(async (value) => {
            this.settings.ui.showReleaseNotesOnUpdate = value;
            await this.saveSettings();
          })
      );

    // Set initial state of interval setting
    intervalSetting.setDisabled(!this.settings.ui.enableBackgroundRefresh);
  }

  private addDebugSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.debug.heading).setHeading();
    containerEl.createEl("p", {
      text: I18n.t.settings.debug.paragraph,
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName(I18n.t.settings.debug.enableLogging)
      .setDesc(I18n.t.settings.debug.enableLoggingDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.debug?.enableLogging || false)
          .onChange(async (value) => {
            if (!this.settings.debug) {
              this.settings.debug = {
                enableLogging: false,
                performanceLogs: false,
              };
            }
            this.settings.debug.enableLogging = value;
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.debug.performanceLogs)
      .setDesc(I18n.t.settings.debug.performanceLogsDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.debug?.performanceLogs || false)
          .onChange(async (value) => {
            if (!this.settings.debug) {
              this.settings.debug = {
                enableLogging: false,
                performanceLogs: false,
              };
            }
            this.settings.debug.performanceLogs = value;
            await this.saveSettings();
          })
      );
  }

  private addDatabaseSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.database.heading).setHeading();
    containerEl.createEl("p", {
      text: I18n.t.settings.database.paragraph,
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName(I18n.t.settings.database.purgeDatabase)
      .setDesc(I18n.t.settings.database.purgeDatabaseDesc)
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.database.purgeDatabaseButton)
          .setWarning()
          .onClick(() => {
            new DatabasePurgeModal(
              this.app,
              this.purgeDatabase,
              this.performSync,
              this.refreshViewStats,
              this.logger
            ).open();
          })
      );
  }

  private addBackupSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName(I18n.t.settings.backup.heading).setHeading();

    new Setting(containerEl)
      .setName(I18n.t.settings.backup.enableAutoBackup)
      .setDesc(I18n.t.settings.backup.enableAutoBackupDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.backup.enableAutoBackup)
          .onChange(async (value) => {
            this.settings.backup.enableAutoBackup = value;
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.backup.maxBackups)
      .setDesc(I18n.t.settings.backup.maxBackupsDesc)
      .addSlider((slider) =>
        slider
          .setLimits(3, 10, 1)
          .setValue(this.settings.backup.maxBackups)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.settings.backup.maxBackups = value;
            this.backupService.setMaxBackups(value);
            await this.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.backup.createBackupNow)
      .setDesc(I18n.t.settings.backup.createBackupNowDesc)
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.backup.createBackupButton)
          .setCta()
          .onClick(async () => {
            const notice = new Notice(I18n.t.notices.creatingBackup, 0);
            try {
              const filename = await this.backupService.createBackup(
                this.db,
                { timed: true }
              );
              notice.hide();
              new Notice(I18n.format(I18n.t.notices.backupCreated, { filename }), 5000);
            } catch (error) {
              notice.hide();
              new Notice(
                I18n.format(I18n.t.notices.backupFailed, {
                  message: (error as Error).message,
                }),
                8000
              );
              this.logger.debug("Backup creation failed:", error);
            }
          })
      );

    // Backup restoration section
    new Setting(containerEl).setName(I18n.t.settings.backup.restoreHeading).setHeading();

    let selectedBackup = "";
    const backupSetting = new Setting(containerEl)
      .setClass("decks-backup-restore-setting")
      .setName(I18n.t.settings.backup.availableBackups)
      .setDesc(I18n.t.settings.backup.availableBackupsDesc)
      .addDropdown((dropdown) => {
        dropdown.addOption("", I18n.t.settings.backup.selectBackupOption);
        dropdown.onChange((value) => {
          selectedBackup = value;
        });
      })
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.backup.refreshButton)
          .setTooltip(I18n.t.settings.backup.refreshTooltip)
          .onClick(async () => {
            await this.refreshBackupList(backupSetting);
          })
      )
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.backup.restoreButton)
          .setCta()
          .onClick(async () => {
            if (!selectedBackup) {
              new Notice(I18n.t.notices.selectBackupPrompt);
              return;
            }

            await this.restoreBackup(selectedBackup);
          })
      )
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.backup.restoreFromFile)
          .setTooltip(I18n.t.settings.backup.restoreFromFileTooltip)
          .onClick(() => {
            this.pickAndRestoreFromFile();
          })
      );

    new Setting(containerEl)
      .setName(I18n.t.settings.backup.rebuildState)
      .setDesc(I18n.t.settings.backup.rebuildStateDesc)
      .addButton((button) =>
        button
          .setButtonText(I18n.t.settings.backup.rebuildStateButton)
          .onClick(async () => {
            await this.rebuildCardStateFromReviewLogs();
          })
      );

    // Initial load of backup list
    this.refreshBackupList(backupSetting).catch((error) => {
      this.logger.debug("Failed to load initial backup list:", error);
    });
  }

  /** Re-attaches stranded review history and rebuilds scheduling from it, after a safety backup. */
  private async rebuildCardStateFromReviewLogs(): Promise<void> {
    const notice = new Notice(I18n.t.notices.creatingBackup, 0);
    try {
      await this.backupService.createBackup(this.db, { timed: true });
      const { reattached, restored } = await this.db.recoverReviewHistory();
      await this.db.save();
      notice.hide();
      new Notice(I18n.format(I18n.t.notices.historyRecovered, { reattached, restored }), 6000);
    } catch (error) {
      notice.hide();
      new Notice(
        I18n.format(I18n.t.notices.restoreFailed, {
          message: (error as Error).message,
        }),
        8000
      );
      this.logger.debug("Rebuild from review history failed:", error);
    }
  }

  /**
   * Open a native file picker for a .db file anywhere on disk, then restore
   * the database from its raw bytes. Uses HTML <input type="file"> rather
   * than Electron's remote.dialog so the same code works on iOS/Android
   * Obsidian (the WebView's native picker is available everywhere). The
   * raw bytes are validated against the SQLite header + schema version
   * before being applied.
   */
  private pickAndRestoreFromFile(): void {
    const input = activeDocument.createElement("input");
    input.type = "file";
    input.accept = ".db,application/octet-stream";
    // Hidden from the activeDocument — we only need it as a programmatic file
    // picker trigger. The setCssProps helper avoids ESLint's no-inline-
    // style rule while keeping the element invisible.
    input.setCssProps({ display: "none" });
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return;
      this.restoreFromFileBytes(file).catch((error: Error) => {
        this.logger.debug("Restore from file failed", error);
        new Notice(
          I18n.format(I18n.t.notices.restoreFailed, { message: error.message }),
          8000
        );
      });
    });
    activeDocument.body.appendChild(input);
    input.click();
    // Detach after the picker fires; some browsers leak the element otherwise.
    window.setTimeout(() => input.remove(), 60_000);
  }

  private async restoreFromFileBytes(file: File): Promise<void> {
    if (!this.db) throw new Error("Database not available");
    const progressNotice = new Notice(
      I18n.format(I18n.t.notices.restoringFromFile, { filename: file.name }),
      0
    );
    try {
      const buffer = await file.arrayBuffer();
      await this.backupService.restoreFromFile(
        buffer,
        this.db,
        (current, total) => {
          const progress = Math.round((current / total) * 100);
          progressNotice.setMessage(
            I18n.format(I18n.t.notices.restoringFromFileProgress, {
              filename: file.name,
              progress,
            })
          );
        }
      );
      progressNotice.hide();
      await this.plugin.eachDecksView((view) => view.refresh({ skipSync: true }));
    } catch (error) {
      progressNotice.hide();
      throw error;
    }
  }

  private async refreshBackupList(setting: Setting): Promise<void> {
    try {
      this.logger.debug("Refreshing backup list...");
      const backups = await this.backupService.getAvailableBackups();
      this.logger.debug("Found backups:", backups);

      // Get the dropdown component
      const dropdown = setting.components.find(
        (comp) => comp instanceof DropdownComponent
      );

      if (dropdown === undefined) {
        this.logger.debug("Dropdown component not found");
        new Notice(I18n.t.notices.dropdownNotFound, 3000);
        return;
      }

      // Clear existing options by removing all children
      while (dropdown.selectEl.firstChild) {
        dropdown.selectEl.removeChild(dropdown.selectEl.firstChild);
      }

      // Add default option
      const defaultOption = dropdown.selectEl.createEl("option");
      defaultOption.value = "";
      defaultOption.textContent = I18n.t.settings.backup.selectBackupOption;

      if (backups.length === 0) {
        const noBackupsOption = dropdown.selectEl.createEl("option");
        noBackupsOption.value = "";
        noBackupsOption.textContent = I18n.t.settings.backup.noBackupsOption;
        dropdown.setDisabled(true);
        new Notice(I18n.t.notices.noBackupsFound, 3000);
      } else {
        dropdown.setDisabled(false);
        for (const backup of backups) {
          const option = dropdown.selectEl.createEl("option");
          option.value = backup.filename;
          option.textContent = `${backup.timestamp.toLocaleString()}`;
        }
        new Notice(
          I18n.format(I18n.t.notices.backupsFound, { count: backups.length }),
          3000
        );
      }
    } catch (error) {
      this.logger.debug("Failed to load backup list:", error);
      new Notice(
        I18n.format(I18n.t.notices.backupListFailed, {
          message: (error as Error).message,
        }),
        5000
      );
    }
  }

  private async restoreBackup(filename: string): Promise<void> {
    const progressNotice = new Notice(I18n.t.notices.restoringBackup, 0);

    try {
      // Get database service from plugin
      if (!this.db) {
        throw new Error("Database not available");
      }

      let current = 0;
      let total = 0;

      await this.backupService.restoreFromBackup(
        filename,
        this.db,
        (currentCount: number, totalCount: number) => {
          current = currentCount;
          total = totalCount;
          const progress = Math.round((current / total) * 100);
          progressNotice.setMessage(
            I18n.format(I18n.t.notices.restoreProgress, {
              progress,
              current,
              total,
            })
          );
        }
      );

      progressNotice.hide();

      await this.plugin.eachDecksView((view) => view.refresh({ skipSync: true }));
    } catch (error) {
      progressNotice.hide();
      this.logger.debug("Backup restoration failed:", error);
      new Notice(
        I18n.format(I18n.t.notices.backupRestoreFailed, {
          message: (error as Error).message,
        }),
        8000
      );
    }
  }
}

class DatabasePurgeModal extends Modal {
  private purgeDatabase: () => Promise<void>;
  private performSync: (force?: boolean) => Promise<void>;
  private refreshViewStats: () => Promise<void>;
  private logger: Logger;

  constructor(
    app: App,
    purgeDatabase: () => Promise<void>,
    performSync: (force?: boolean) => Promise<void>,
    refreshViewStats: () => Promise<void>,
    logger: Logger
  ) {
    super(app);
    this.purgeDatabase = purgeDatabase;
    this.performSync = performSync;
    this.refreshViewStats = refreshViewStats;
    this.logger = logger;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl("h2", { text: I18n.t.modals.purgeDatabase.title });

    const warning = contentEl.createEl("div", {
      cls: "setting-item-description",
    });

    const p1 = warning.createEl("p");
    p1.createEl("strong", {
      text: I18n.t.modals.purgeDatabase.warningStrong,
    });

    const ul = warning.createEl("ul");
    ul.createEl("li", { text: I18n.t.modals.purgeDatabase.listFlashcards });
    ul.createEl("li", { text: I18n.t.modals.purgeDatabase.listReviews });
    ul.createEl("li", { text: I18n.t.modals.purgeDatabase.listDecks });
    ul.createEl("li", { text: I18n.t.modals.purgeDatabase.listStatistics });

    const p2 = warning.createEl("p");
    p2.createEl("strong", { text: I18n.t.modals.purgeDatabase.cannotUndo });

    warning.createEl("p", {
      text: I18n.t.modals.purgeDatabase.rebuildNote,
    });

    contentEl.createEl("p", {
      text: I18n.t.modals.purgeDatabase.confirmPrompt,
      cls: "setting-item-description",
    });

    const input = contentEl.createEl("input", {
      type: "text",
      placeholder: I18n.t.modals.purgeDatabase.confirmPlaceholder,
      cls: "decks-dialog-width decks-dialog-margin-bottom",
    });

    const buttonContainer = contentEl.createEl("div", {
      cls: "decks-flex-container decks-flex-gap decks-flex-justify-end",
    });

    const cancelButton = buttonContainer.createEl("button", {
      text: I18n.t.modals.purgeDatabase.cancel,
    });
    cancelButton.onclick = () => this.close();

    const confirmButton = buttonContainer.createEl("button", {
      text: I18n.t.modals.purgeDatabase.purgeButton,
      cls: "mod-warning",
    });

    confirmButton.onclick = async () => {
      if (input.value === I18n.t.modals.purgeDatabase.confirmPlaceholder) {
        try {
          this.close();

          // Show progress notice
          const notice = new Notice(I18n.t.notices.purgingDatabase, 0);

          // Purge the database
          await this.purgeDatabase();

          // Trigger a full sync to rebuild from vault
          await this.performSync(true);

          // Update the notice
          notice.setMessage(I18n.t.notices.databasePurged);
          window.setTimeout(() => notice.hide(), 3000);

          // Refresh the view
          await this.refreshViewStats();
        } catch (error) {
          this.logger.debug("Failed to purge database:", error);
          new Notice(I18n.t.notices.purgeFailed, 5000);
        }
      } else {
        new Notice(I18n.t.notices.purgeConfirmMismatch, 3000);
      }
    };

    // Focus the input
    input.focus();

    // Allow Enter key to confirm
    input.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        confirmButton.click();
      }
    });
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
  }
}
