import type { Deck, DeckWithProfile, DeckStats, DeckGroup, Flashcard, DeckOrGroup, CustomDeckGroup, FilterDefinition } from "@/database/types";
import { meaningGradingAvailable } from "../services/AiGradingController";
import { VIEW_TYPE_DECKS } from "@/main";
import { DeckSynchronizer } from "@/services/DeckSynchronizer";
import { DeckManager } from "@/services/DeckManager";
import type { DecksSettings } from "@/settings";
import { I18n, valuesRule, yieldToUI } from "@decks/core";
import { Logger } from "@/utils/logging";
import { ItemView, MarkdownRenderer, Menu, WorkspaceLeaf, Notice, Scope, type App, type ViewStateResult } from "obsidian";
import { Scheduler } from "@decks/core";
import { ExamAttempt, type DeckProfile } from "@decks/core";
import { launchExamForSelection } from "./exam/launchExam";
import { launchCramForSelection } from "./review/launchCram";
import type { ExamMissHooks } from "./exam/exam-miss-props";
import type { ReviewRepairHooks } from "./review/review-repair-props";
import { SrMigrationController } from "@/services/SrMigrationController";
import { StatisticsService } from "@decks/core";
import { TagGroupService, tagScopeFromSettings } from "@decks/core";
import { CustomDeckService } from "@decks/core";
import { mountManagerPanel, type FlashcardManagerComponent } from "./manager-panel";
import type { OpenCardEditor } from "./cards/card-editor-types";
import type { EditTarget } from "./FlashcardManagerEditTypes";
import StatisticsUI from "./statistics/StatisticsUI.svelte";
import { StatisticsDatesModal } from "./statistics/StatisticsDatesModal";
import type { DaySpan } from "./statistics/period";
import DashboardHeader from "../dashboard/DashboardHeader.svelte";
import WhatsNext from "../dashboard/WhatsNext.svelte";
import DeckDetailPane from "../dashboard/DeckDetailPane.svelte";
import { DashboardGoals, goalGroup, goalsFold } from "../dashboard/goals";
import { ExamScreen, ReviewScreen, type StudyHost, type StudySession } from "../dashboard/study-screens";
import { ankiExportScreen, aiScreen, directoryScreen, importScreen, profilesScreen, type ToolScreen } from "../dashboard/tool-screens";
import type { HostScreens } from "../dashboard/types";
import { NOTEBOOK_LAYERS } from "../ai-notebook/ui";
import {
  DASHBOARD_SCREENS,
  HOME_ROUTE,
  parseRoute,
  savedRouteOf,
  sameRoute,
  saveRoute,
  type DashboardRoute,
  type DashboardScope,
  type DashboardScreen,
} from "../dashboard/route";
import {
  minutesFor,
  type DashboardHeaderExports,
  type DashboardTab,
  type DeckDetail,
  type DeckDetailExports,
  type WhatsNextExports,
} from "../dashboard/types";
import {
  forecastBounds,
  generateDeckGroupId,
  goalDeckIds,
  goalScopeOf,
  goalSession,
  isDeckGroup,
  levelTotal,
  loadDeckLateCounts,
  splitDue,
  type SessionOptions,
  loadSessionReport,
  loadDeckForecasts,
  loadDeckLevels,
  loadNodeNumbers,
  masteryPercent,
  readinessTotal,
  scopeOfTreeNode,
  studyDayKey,
  type ExamNumbers,
  type GoalEntry,
  type TreeNode,
} from "@decks/core";

import DeckListPanel from "./DeckListPanel.svelte";
import { SessionOptionsModal, type SessionChoiceInfo } from "./review/SessionOptionsModal";
import { LibraryCopyModal } from "./directory/LibraryCopyModal";
import { mount, unmount } from "svelte";
import { ProgressTracker } from "@/utils/progress";
import { openDeckSourceFile } from "@/utils/deck-source";
import type { DeckListPanelComponent } from "../types/svelte-components";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DeckListSortColumn, DeckListSortMode, DeckListView } from "@/settings";

export class DecksView extends ItemView {
  private db: IDatabaseService;
  private deckSynchronizer: DeckSynchronizer;
  private deckManager: DeckManager;
  private scheduler: Scheduler;
  private statisticsService: StatisticsService;
  private tagGroupService: TagGroupService;
  private customDeckService: CustomDeckService;
  private settings: DecksSettings;
  private deckListPanelComponent: DeckListPanelComponent | null = null;
  private backgroundRefreshInterval: number | null = null;
  private progressTracker: ProgressTracker;
  private logger: Logger;
  private saveSettings: () => Promise<void>;
  private openCardEditor?: OpenCardEditor;
  private openBatchRefactor?: (cards: Flashcard[]) => Promise<void>;

  private route: DashboardRoute = HOME_ROUTE;
  private restored = false;
  private placedInSidebar = false;
  private wide = false;
  private shell: { decks: HTMLElement; screen: HTMLElement } | null = null;
  private header: DashboardHeaderExports | null = null;
  private whatsNext: WhatsNextExports | null = null;
  private goals: DashboardGoals | null = null;
  private detailPane: DeckDetailExports | null = null;
  private screenComponent: ReturnType<typeof mount> | null = null;
  private screenShown: DashboardScreen | null = null;
  /** The notebook the AI screen shows, or null for its home. */
  private aiKeyShown: string | null = null;
  private pendingCardsFilter: FilterDefinition | null = null;
  private pendingCardsCustomDeck: string | null = null;
  private pendingCardsCard: string | null = null;
  private cards: FlashcardManagerComponent | null = null;
  private pendingCardsEdit: EditTarget | null = null;
  private pendingProfiles: { tab: "settings" | "assignments"; profileId?: string } | null = null;
  private selected: { node: TreeNode; exam: ExamNumbers | null } | null = null;
  private decksKey: string | undefined;
  private study: ReviewScreen | ExamScreen | null = null;
  private pendingStudy: StudySession | null = null;
  private pendingExam: { attempt: ExamAttempt; deckName: string; onRetake: () => void } | null = null;
  private studiesOpened = 0;
  private tool: ToolScreen | null = null;
  private pendingExport: { deck: Deck; deckIds?: string[] } | null = null;
  private restoring = false;
  private painted: Promise<void>;
  private markPainted: () => void = () => {};
  private detailToken = 0;
  private nextToken = 0;
  private masteryToken = 0;
  private latestDecks: DeckWithProfile[] = [];
  private latestStats = new Map<string, DeckStats>();
  /** Each deck's cards due before today's study day began, and all its due cards. */
  private lateById: ReadonlyMap<string, number> = new Map();
  private rawDueById: ReadonlyMap<string, number> = new Map();
  private globalCap: { done: number; cap: number } | null = null;
  private pace = 0;
  private paceReadAt = 0;

  constructor(
    leaf: WorkspaceLeaf,
    database: IDatabaseService,
    deckSynchronizer: DeckSynchronizer,
    deckManager: DeckManager,
    scheduler: Scheduler,
    statisticsService: StatisticsService,
    customDeckService: CustomDeckService,
    settings: DecksSettings,
    progressTracker: ProgressTracker,
    logger: Logger,
    saveSettings: () => Promise<void>,
    openCardEditor?: OpenCardEditor,
    openBatchRefactor?: (cards: Flashcard[]) => Promise<void>,
    private hostScreens?: HostScreens,
    private examMissHooks?: ExamMissHooks,
    private reviewRepairHooks?: ReviewRepairHooks,
  ) {
    super(leaf);
    this.db = database;
    this.deckSynchronizer = deckSynchronizer;
    this.deckManager = deckManager;
    this.scheduler = scheduler;
    this.statisticsService = statisticsService;
    this.tagGroupService = new TagGroupService(database, () =>
      tagScopeFromSettings(this.settings.parsing)
    );
    this.customDeckService = customDeckService;
    this.settings = settings;
    this.logger = logger;
    this.saveSettings = saveSettings;
    this.openCardEditor = openCardEditor;
    this.openBatchRefactor = openBatchRefactor;

    this.progressTracker = progressTracker;
    this.painted = new Promise((resolve) => (this.markPainted = resolve));
  }

  private openLibraryCopy(packageId: string, title: string): void {
    const service = this.hostScreens?.libraryCopy?.();
    if (!service) return;
    new LibraryCopyModal(this.app, service, packageId, title, () => this.refresh()).open();
  }

  private async togglePin(id: string): Promise<void> {
    const set = new Set(this.settings.ui.pinnedDeckIds);
    if (!set.delete(id)) set.add(id);
    this.settings.ui.pinnedDeckIds = [...set];
    await this.saveSettings();
    this.deckListPanelComponent?.updatePinnedIds?.(
      this.settings.ui.pinnedDeckIds,
    );
    for (const sibling of this.siblings()) sibling.applyPinnedIdsUpdate(this.settings.ui.pinnedDeckIds);
  }

  /**
   * Push fresh pinned ids into this view's panel from outside (the modal
   * calls this after a toggle so both views stay in sync without each
   * persisting independently).
   */
  applyPinnedIdsUpdate(ids: string[]): void {
    this.settings.ui.pinnedDeckIds = ids;
    this.deckListPanelComponent?.updatePinnedIds?.(ids);
  }

  private async setCollapsedIds(ids: string[]): Promise<void> {
    this.settings.ui.collapsedDeckNodeIds = ids;
    await this.saveSettings();
    this.deckListPanelComponent?.updateCollapsedIds?.(ids);
    for (const sibling of this.siblings()) sibling.applyCollapsedIdsUpdate(ids);
  }

  applyCollapsedIdsUpdate(ids: string[]): void {
    this.settings.ui.collapsedDeckNodeIds = ids;
    this.deckListPanelComponent?.updateCollapsedIds?.(ids);
  }

  private async changeSortMode(mode: DeckListSortMode): Promise<void> {
    this.settings.ui.deckListSort = mode;
    await this.saveSettings();
    this.deckListPanelComponent?.updateSortMode?.(mode);
    for (const sibling of this.siblings()) sibling.applySortModeUpdate(mode);
  }

  applySortModeUpdate(mode: DeckListSortMode): void {
    this.settings.ui.deckListSort = mode;
    this.deckListPanelComponent?.updateSortMode?.(mode);
  }

  private async changeDeckListView(view: DeckListView): Promise<void> {
    this.settings.ui.deckListView = view;
    await this.saveSettings();
    this.deckListPanelComponent?.updateDeckListView?.(view);
    for (const sibling of this.siblings()) sibling.applyDeckListViewUpdate(view);
  }

  applyDeckListViewUpdate(view: DeckListView): void {
    this.settings.ui.deckListView = view;
    this.deckListPanelComponent?.updateDeckListView?.(view);
  }

  applyMinDeckCardCountUpdate(value: number): void {
    this.settings.ui.minDeckCardCount = value;
    this.deckListPanelComponent?.updateMinDeckCardCount?.(value);
  }

  applyAiEnabledUpdate(enabled: boolean): void {
    this.settings.ai.enabled = enabled;
    if (this.route.screen === "ai") this.tool?.refresh?.();
  }

  getViewType(): string {
    return VIEW_TYPE_DECKS;
  }

  getDisplayText(): string {
    return I18n.t.views.decks;
  }

  getIcon(): string {
    return "brain";
  }

  getState(): Record<string, unknown> {
    return { ...super.getState(), ...saveRoute(this.route) };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const next = parseRoute(savedRouteOf(state));
    if (this.restored && !sameRoute(next, this.route) && next.screen !== this.route.screen) result.history = true;
    this.restored = true;
    this.route = next;
    this.applyRoute();
    await super.setState(state, result);
  }

  get inSidebar(): boolean {
    return this.placedInSidebar;
  }

  onResize(): void {
    this.updateWidth();
  }

  /** Opens a screen; from the sidebar, other screens open in the Decks tab in the main area. */
  navigate(route: DashboardRoute): void {
    if (this.placedInSidebar && route.screen !== "decks") {
      void openDashboard(this.app, route);
      return;
    }
    if (sameRoute(route, this.route)) return;
    void this.leaf.setViewState({ type: VIEW_TYPE_DECKS, state: { ...saveRoute(route) }, active: true });
  }

  private updatePlacement(): void {
    const { workspace } = this.app;
    const root = this.leaf.getRoot();
    const sidebar = root === workspace.leftSplit || root === workspace.rightSplit;
    // Back and forward step through the tab's screens only in a view Obsidian treats as navigable.
    this.navigation = !sidebar;
    if (sidebar !== this.placedInSidebar || !this.restored) {
      this.placedInSidebar = sidebar;
      this.contentEl.toggleClass("decks-dash-sidebar", sidebar);
      this.header?.setPlacement(sidebar);
    }
    this.updateWidth();
  }

  private updateWidth(): void {
    const wide = !this.placedInSidebar && this.contentEl.clientWidth >= WIDE_FROM;
    if (wide === this.wide && this.restored) return;
    this.wide = wide;
    this.contentEl.toggleClass("decks-dash-wide", wide);
    this.deckListPanelComponent?.setSelection?.(wide, this.route.key ?? null);
  }

  private applyRoute(): void {
    if (!this.shell) return;
    if (!DRAWN_SCREENS.has(this.route.screen)) this.route = HOME_ROUTE;
    const onDecks = this.route.screen === "decks";
    this.shell.decks.toggleClass("decks-dash-hidden", !onDecks);
    this.shell.screen.toggleClass("decks-dash-hidden", onDecks);
    this.header?.setTab(tabOf(this.route.screen));
    const inNotebook = this.route.screen === "ai" && Boolean(this.route.key);
    this.contentEl.toggleClass("decks-dash-study", STUDY_SCREENS.has(this.route.screen) || inNotebook);
    if (onDecks) {
      this.decksKey = this.route.key ?? this.decksKey;
      this.unmountScreen();
      this.deckListPanelComponent?.setSelection?.(this.wide, this.route.key ?? null);
    } else if (this.screenShown !== this.route.screen || (this.route.screen === "ai" && this.aiKeyShown !== (this.route.key ?? null))) {
      this.mountScreen(this.shell.screen);
    }
    this.app.workspace.requestSaveLayout();
  }

  private mountScreen(target: HTMLElement): void {
    this.unmountScreen();
    target.empty();
    target.removeClass("decks-review-tab-container", "decks-exam-tab-container");
    const screen = this.route.screen;
    this.screenShown = screen;
    if (screen === "review" || screen === "browse" || screen === "cram") {
      const review = new ReviewScreen(this.studyHost(), this.reviewRepairHooks, (sessionId) =>
        this.setRouteKey(sessionId ?? undefined)
      );
      this.study = review;
      const session = this.pendingStudy;
      this.pendingStudy = null;
      if (session) void review.open(target, session);
      else void this.restoreStudy(review, target);
      return;
    }
    if (screen === "exam") {
      const pending = this.pendingExam;
      this.pendingExam = null;
      if (!pending) {
        this.leaveForDecks(this.route.scope);
        return;
      }
      const exam = new ExamScreen(this.studyHost(), this.examMissHooks);
      this.study = exam;
      exam.open(target, pending.attempt, pending.deckName, pending.onRetake);
      return;
    }
    const tool = this.toolScreen(screen, target);
    if (tool !== undefined) {
      if (tool) this.tool = tool;
      else this.leaveForDecks(this.route.scope);
      return;
    }
    if (screen === "statistics") {
      this.screenComponent = mount(StatisticsUI, {
        target,
        props: {
          statisticsService: this.statisticsService,
          db: this.db,
          settings: this.settings,
          logger: this.logger,
          deckFilter: this.route.key,
          recentScopes: this.settings.ui.statisticsRecentScopes,
          onRememberScopes: (recent: string[]) => {
            this.settings.ui.statisticsRecentScopes = recent;
            this.saveSettings().catch(console.error);
            if (recent[0]) this.setRouteKey(recent[0]);
          },
          holdEscape: (onEscape: () => void) => this.holdEscape(onEscape),
          onOpenCards: (filter: FilterDefinition) => {
            this.pendingCardsFilter = filter;
            this.navigate({ screen: "cards" });
          },
          onPickDates: (initial: DaySpan, pick: (span: DaySpan) => void) =>
            new StatisticsDatesModal(this.app, initial, pick).open(),
          renderTitle: (source: string, el: HTMLElement) => {
            MarkdownRenderer.render(this.app, source, el, "", this).catch(console.error);
          },
        },
      });
      return;
    }
    const filter = this.pendingCardsFilter;
    const editTarget = this.pendingCardsEdit;
    const customDeckId = this.pendingCardsCustomDeck;
    const cardId = this.pendingCardsCard;
    this.pendingCardsCustomDeck = null;
    this.pendingCardsCard = null;
    this.header?.clearCardSearch();
    this.pendingCardsFilter = null;
    this.pendingCardsEdit = null;
    this.cards = mountManagerPanel(target, {
      app: this.app,
      db: this.db,
      customDeckService: this.customDeckService,
      settings: this.settings,
      thresholds: {
        leechThreshold: this.settings.review.leechThreshold,
        denseCardCharThreshold: this.settings.review.denseCardCharThreshold,
      },
      editTarget,
      initialFilter: filter,
      initialCustomDeckId: customDeckId,
      initialCardId: cardId,
      initialColumns: this.settings.ui.managerColumns ?? [],
      onColumnsChange: (columns) => {
        this.settings.ui.managerColumns = columns;
        this.saveSettings().catch(console.error);
      },
      initialColumnWidths: this.settings.ui.managerColumnWidths ?? {},
      onDeckListChanged: () => this.refresh(),
      onCleanupOrphans: async () => {
        await this.deckManager.cleanupOrphanedDecks();
      },
      onColumnWidthsChange: (widths) => {
        this.settings.ui.managerColumnWidths = widths;
        void this.saveSettings();
      },
      onOpenEditor: this.openCardEditor,
      onBatchRefactor: this.openBatchRefactor,
      onEditSaved: () => this.navigate(this.home()),
    });
    this.screenComponent = this.cards;
  }

  private unmountScreen(): void {
    if (this.screenComponent) void unmount(this.screenComponent);
    this.screenComponent = null;
    this.cards = null;
    this.study?.close();
    this.study = null;
    this.tool?.close();
    this.tool = null;
    this.screenShown = null;
  }

  /** The screen for a tool route; null when it cannot be drawn, undefined when it is no tool. */
  private toolScreen(screen: DashboardScreen, target: HTMLElement): ToolScreen | null | undefined {
    const done = () => this.navigate(this.home());
    const refresh = () => this.refresh();
    switch (screen) {
      case "profiles": {
        const pending = this.pendingProfiles;
        this.pendingProfiles = null;
        return profilesScreen(target, {
          initialTab: pending?.tab,
          initialProfileId: pending?.profileId,
          app: this.app,
          db: this.db,
          trainedWeightsAvailable: () => this.db.getActiveTrainedWeightSet().then((active) => active !== null),
          tagScope: tagScopeFromSettings(this.settings.parsing),
          meaningAvailable: meaningGradingAvailable(this.settings),
          reparseDeck: (deckId) => this.deckSynchronizer.syncDeck(deckId, { force: true }),
          onChanged: refresh,
          onDone: done,
        });
      }
      case "migrate":
        return importScreen(
          target,
          { kind: "sr", controller: new SrMigrationController(this.app, this.db, this.deckSynchronizer, this.settings, this.logger) },
          { db: this.db, onComplete: refresh, onDone: done }
        );
      case "import": {
        const controller = this.hostScreens?.ankiImport();
        return controller ? importScreen(target, { kind: "anki", controller }, { db: this.db, onComplete: refresh, onDone: done }) : null;
      }
      case "directory": {
        const options = this.hostScreens?.directory();
        return options ? directoryScreen(target, options) : null;
      }
      case "ai": {
        const host = this.hostScreens;
        if (!host) return null;
        const key = this.route.key ?? null;
        this.aiKeyShown = key;
        const notebook = key
          ? host.aiNotebook(key, {
              back: () => this.navigate({ screen: "ai" }),
              stored: (id) => {
                this.aiKeyShown = id;
                this.setRouteKey(id);
              },
              showCard: (card) => this.showDeckCards([card.deckId], card.id),
            })
          : null;
        return aiScreen(target, host.aiSetup(), host.aiHub, notebook);
      }
      case "export": {
        const pending = this.pendingExport;
        this.pendingExport = null;
        return pending ? ankiExportScreen(target, { db: this.db, deck: pending.deck, deckIds: pending.deckIds, onDone: done }) : null;
      }
      default:
        return undefined;
    }
  }

  private studyHost(): StudyHost {
    return {
      app: this.app,
      scheduler: this.scheduler,
      settings: this.settings,
      db: this.db,
      deckSynchronizer: this.deckSynchronizer,
      isActive: () => this.app.workspace.getActiveViewOfType(DecksView) === this && !this.contentEl.doc.querySelector(".modal-container"),
      onDone: () => this.navigate(this.home()),
      refreshStats: () => this.refreshDecksAndStats(),
    };
  }

  private noticesOn(): boolean {
    return !this.restoring && this.settings?.ui?.enableNotices !== false;
  }

  /** Opens a study session in this tab, or in the main-area tab when this one is in the sidebar. */
  async openStudy(session: StudySession): Promise<void> {
    if (this.placedInSidebar) {
      (await mainDashboard(this.app))?.openStudy(session).catch(console.error);
      return;
    }
    this.studiesOpened += 1;
    this.pendingStudy = session;
    this.showRoute({ screen: session.mode, scope: scopeOfSelection(session.selection) });
  }

  async openExam(attempt: ExamAttempt, deckName: string, onRetake: () => void, selection: DeckOrGroup): Promise<void> {
    if (this.placedInSidebar) {
      (await mainDashboard(this.app))?.openExam(attempt, deckName, onRetake, selection).catch(console.error);
      return;
    }
    this.pendingExam = { attempt, deckName, onRetake };
    this.showRoute({ screen: "exam", scope: scopeOfSelection(selection) });
  }

  /** Navigates, or opens the screen afresh when the tab is already on that route. */
  private showRoute(route: DashboardRoute): void {
    if (sameRoute(route, this.route)) {
      this.screenShown = null;
      this.applyRoute();
      return;
    }
    this.navigate(route);
  }

  /** After a restart: a finished review shows its report again; otherwise the same cards are studied again. */
  private async restoreStudy(review: ReviewScreen, target: HTMLElement): Promise<void> {
    const route = this.route;
    await this.painted;
    if (this.study !== review) return;
    const selection = route.scope ? this.deckListPanelComponent?.selectionOf?.(route.scope) ?? null : null;
    if (!selection) {
      this.leaveForDecks(route.scope);
      return;
    }
    if (route.screen === "review" && route.key) {
      const loaded = await loadSessionReport(this.db, route.key).catch(() => null);
      if (this.study !== review) return;
      if (loaded) {
        review.showReport(target, loaded.report, loaded.cards, {
          onAnotherRound: () => void this.startStudyFor(selection, "review"),
          onCram: (cards) => void this.openStudy({ mode: "cram", selection, cards }),
        });
        return;
      }
    }
    const opened = this.studiesOpened;
    this.restoring = true;
    try {
      await this.startStudyFor(selection, route.screen === "browse" ? "browse" : route.screen === "cram" ? "cram" : "review");
    } finally {
      this.restoring = false;
    }
    if (this.studiesOpened === opened && this.study === review) this.leaveForDecks(route.scope);
  }

  private async startStudyFor(selection: DeckOrGroup, mode: StudySession["mode"]): Promise<void> {
    if (mode === "cram") return this.startCramForSelection(selection);
    if (selection.type === "file") return mode === "browse" ? this.startBrowse(selection) : this.startReview(selection);
    if (selection.type === "custom")
      return mode === "browse" ? this.startBrowseForCustomDeck(selection) : this.startReviewForCustomDeck(selection);
    return mode === "browse" ? this.startBrowseForDeckGroup(selection) : this.startReviewForDeckGroup(selection);
  }

  /** Back to Decks with the scope's row selected, when nothing could be opened for it. */
  private leaveForDecks(scope: DashboardScope | undefined): void {
    const key = scope ? this.deckListPanelComponent?.nodeIdOf?.(scope) ?? this.decksKey : this.decksKey;
    this.decksKey = key;
    this.route = key ? { screen: "decks", key } : HOME_ROUTE;
    this.screenShown = null;
    this.applyRoute();
  }

  /** Escape goes to `onEscape` instead of leaving the screen, until the returned release is called. */
  private holdEscape(onEscape: () => void): () => void {
    const scope = new Scope(this.scope ?? this.app.scope);
    scope.register([], "Escape", () => {
      onEscape();
      return false;
    });
    this.app.keymap.pushScope(scope);
    return () => this.app.keymap.popScope(scope);
  }

  /** Decks, with the row that was selected when it was left. */
  private home(): DashboardRoute {
    return this.decksKey ? { screen: "decks", key: this.decksKey } : HOME_ROUTE;
  }

  /** A change of place within a screen: saved with the layout, not a step in its history. */
  private setRouteKey(key: string | undefined): void {
    if (this.route.key === key) return;
    this.route = { ...this.route, key };
    this.app.workspace.requestSaveLayout();
  }

  private onSelectNode(node: TreeNode | null, exam: ExamNumbers | null): void {
    this.selected = node ? { node, exam } : null;
    if (node && this.route.screen === "decks") {
      this.decksKey = node.id;
      this.setRouteKey(node.id);
    }
    void this.showDetail();
  }

  private async showDetail(): Promise<void> {
    const token = ++this.detailToken;
    const selected = this.selected;
    if (!selected || !this.wide) {
      this.detailPane?.show(null);
      return;
    }
    const { node, exam } = selected;
    const examDeckIds = new Set(this.latestDecks.filter((deck) => deck.profile.examEnabled === true).map((deck) => deck.id));
    // Exam decks and exam groups are taken as exams, never crammed.
    const examGroup = node.group?.profile.examEnabled === true;
    const bounds = forecastBounds(new Date(), this.settings.review.nextDayStartsAt);
    let numbers: Awaited<ReturnType<typeof loadNodeNumbers>> | null = null;
    if (!exam) {
      try {
        numbers = await loadNodeNumbers(this.db, node, bounds, examDeckIds);
      } catch (error) {
        this.logger.debug("Could not read the deck's numbers", error);
      }
    }
    if (token !== this.detailToken) return;
    const levels = numbers?.levels;
    const own = node.customDeck ? { late: 0, rawDue: 0 } : this.lateAndDue(node.deckIds, examDeckIds);
    const split = splitDue(node.dueCount, own.rawDue, own.late);
    const goal = this.goals?.of(goalScopeOf(node)) ?? null;
    const detail: DeckDetail = {
      node,
      crumbs: crumbsOf(node),
      cardCount: levels ? levelTotal(levels) : exam ? readinessTotal(exam.readiness) : null,
      profileName: node.fileDeck?.profile.name ?? node.group?.profile.name ?? null,
      due: split.today,
      late: node.dueCount > 0 ? own.late : 0,
      fresh: node.newCount,
      minutes: minutesFor(node.dueCount + node.newCount, this.pace),
      mastery: levels
        ? {
            levels,
            percent: masteryPercent(levels),
            mature: levels.count.mature,
            strong: levels.count.strong,
            mastered: levels.count.mastered,
          }
        : null,
      forecast: numbers?.forecast ?? null,
      exam,
      goal,
      canGoal: goalScopeOf(node) !== null && goalDeckIds(node.deckIds, this.latestDecks).length > 0,
      today: studyDayKey(new Date(), this.settings.review.nextDayStartsAt),
      canCram: node.kind !== "section" && !examGroup && node.deckIds.some((id) => !examDeckIds.has(id)),
      canOpenNote: node.fileDeck !== undefined,
    };
    this.detailPane?.show(detail);
    this.goals?.want("detail", goal ? [goal.goal.scope] : []);
  }

  /** Today's work across every study deck, under the global daily cap. */
  private async refreshWhatsNext(): Promise<void> {
    if (!this.whatsNext) return;
    const token = ++this.nextToken;
    const study = this.latestDecks.filter((deck) => deck.profile.examEnabled !== true && !deck.archivedAt);
    let due = 0;
    let fresh = 0;
    let decks = 0;
    for (const deck of study) {
      const stats = this.latestStats.get(deck.id);
      if (!stats) continue;
      due += stats.dueCount;
      fresh += stats.newCount;
      if (stats.dueCount + stats.newCount > 0) decks += 1;
    }
    const ids = study.map((deck) => deck.id);
    // Counted as Start reviewing serves them: decks on a whole-group profile share one allowance.
    const pooled = this.deckManager.countDecks(ids);
    if (pooled) {
      due = pooled.dueCount;
      fresh = pooled.newCount;
    } else if (this.globalCap) {
      const left = Math.max(0, this.globalCap.cap - this.globalCap.done);
      due = Math.min(due, left);
      fresh = Math.min(fresh, left - due);
    }
    const { late, rawDue } = this.lateAndDue(ids, new Set());
    const split = splitDue(due, rawDue, late);
    let week = new Array<number>(WEEK_DAYS).fill(0);
    try {
      if (Date.now() - this.paceReadAt > PACE_REFRESH_MS && ids.length > 0) {
        this.paceReadAt = Date.now();
        this.pace = (await this.statisticsService.getPaceAndForecast(ids)).averagePace;
      }
      const forecasts = await loadDeckForecasts(this.db, forecastBounds(new Date(), this.settings.review.nextDayStartsAt, WEEK_DAYS));
      for (const id of ids) forecasts.get(id)?.forEach((count, day) => (week[day] += count));
    } catch (error) {
      this.logger.debug("Could not read the week ahead", error);
      week = new Array<number>(WEEK_DAYS).fill(0);
    }
    if (token !== this.nextToken) return;
    // Today's bar is today's own cards; the late ones have their own bar.
    week[0] = split.today + fresh;
    this.whatsNext?.setNumbers({
      due: split.today,
      late: due > 0 ? late : 0,
      fresh,
      decks: Math.min(decks, due + fresh),
      minutes: minutesFor(due + fresh, this.pace),
      week,
    });
    void this.showDetail();
  }

  /** Every deck's levels in one query, for the rings in the list. */
  private async refreshMastery(): Promise<void> {
    const token = ++this.masteryToken;
    const levels = await loadDeckLevels(this.db);
    if (token === this.masteryToken) this.deckListPanelComponent?.setDeckLevels?.(levels);
  }

  /** The list's menu: sorting, view options and the screens the old panel toolbar opened. */
  private showListMenu(event: MouseEvent): void {
    const t = I18n.t;
    const panel = this.deckListPanelComponent;
    const view = this.settings.ui.deckListView;
    const sort = this.settings.ui.deckListSort;
    const menu = new Menu();
    const sorts: [DeckListSortColumn, string][] = [
      ["name", t.deckList.sortByName],
      ["new", t.deckList.sortByNewCardCount],
      ["due", t.deckList.sortByDueCardCount],
    ];
    for (const [column, title] of sorts) {
      const arrow = sort === `${column}-asc` ? " ↑" : sort === `${column}-desc` ? " ↓" : "";
      menu.addItem((item) =>
        item
          .setTitle(title + arrow)
          .setIcon("arrow-up-down")
          .setChecked(arrow !== "")
          .onClick(() => void panel?.sortBy?.(column))
      );
    }
    menu.addSeparator();
    menu.addItem((item) => item.setTitle(t.deckList.treeView).setIcon("list-tree").setChecked(view === "tree").onClick(() => panel?.setListView?.("tree")));
    menu.addItem((item) => item.setTitle(t.deckList.flatView).setIcon("list").setChecked(view === "flat").onClick(() => panel?.setListView?.("flat")));
    menu.addItem((item) => item.setTitle(t.deckList.collapseAll).setIcon("fold-vertical").onClick(() => panel?.collapseAll?.()));
    menu.addSeparator();
    menu.addItem((item) => item.setTitle(t.deckList.profiles).setIcon("settings").onClick(() => this.navigate({ screen: "profiles" })));
    menu.addItem((item) => item.setTitle(t.directory.browseOpen).setIcon("store").onClick(() => this.navigate({ screen: "directory" })));
    menu.addItem((item) => item.setTitle(t.deckList.ankiImport).setIcon("download").onClick(() => this.navigate({ screen: "import" })));
    menu.addItem((item) => item.setTitle(t.deckList.srMigration).setIcon("package").onClick(() => this.navigate({ screen: "migrate" })));
    menu.showAtMouseEvent(event);
  }

  /** The other open Decks views, which mirror this one's list settings. */
  private siblings(): DecksView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_DECKS)
      .map((leaf) => leaf.view)
      .filter((view): view is DecksView => view instanceof DecksView && view !== this);
  }

  async onOpen() {
    const container = this.contentEl;
    container.empty();
    container.addClass("decks-view", "decks-dash");
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "Escape", () => {
      if (this.route.screen === "decks" || STUDY_SCREENS.has(this.route.screen)) return true;
      if (this.contentEl.querySelector(NOTEBOOK_LAYERS)) return true;
      this.navigate(this.home());
      return false;
    });

    // Exam entry points on custom decks only make sense once any exam deck
    // exists; per-row gating for file decks and groups uses item.profile.
    let examCapable = false;
    try {
      examCapable = (await this.db.getExamEnabledDeckIds()).length > 0;
    } catch (error) {
      this.logger.debug("exam capability check failed", error);
    }

    this.header = mount(DashboardHeader, {
      target: container.createDiv(),
      props: {
        onNavigate: (tab: DashboardTab) => this.navigate(tab === "decks" ? this.home() : { screen: tab }),
        onOpenFullWidth: () => void openDashboard(this.app, this.route),
        onFilter: (text: string) => this.deckListPanelComponent?.setFilterText?.(text),
        onSearchCards: (text: string) => this.cards?.setSearch(text),
        onRefresh: async () => await this.deckListPanelComponent?.refreshList?.(),
        onMenu: (event: MouseEvent) => this.showListMenu(event),
      },
    }) as DashboardHeaderExports;
    const body = container.createDiv({ cls: "decks-dash-body" });
    const decks = body.createDiv({ cls: "decks-dash-decks" });
    const main = decks.createDiv({ cls: "decks-dash-main" });
    this.whatsNext = mount(WhatsNext, {
      target: main,
      props: {
        onStart: () => this.deckListPanelComponent?.studyEverything?.(I18n.t.views.decks),
        onOptions: () => {
          const everything = this.deckListPanelComponent?.everythingSelection?.(I18n.t.views.decks);
          if (everything) void this.openSessionOptions(everything);
        },
        goals: {
          folded: () => goalsFold.read(this.app),
          onFold: (folded: boolean) => goalsFold.write(this.app, folded),
          onSet: () => this.openGoal(null),
          onStudy: (entry: GoalEntry) => this.studyGoal(entry),
          onEdit: (entry: GoalEntry) => this.openGoal(entry.goal.scope),
          onAccept: (entry: GoalEntry) => this.goals?.accept(entry),
          onLonger: (entry: GoalEntry) => {
            this.goals?.takeLonger(entry).catch((error) => {
              this.logger.error("Could not change the goal", error);
              new Notice(I18n.t.goals.notStored);
            });
          },
          onRemove: (entry: GoalEntry) => {
            this.goals?.set(entry.goal.scope, null).catch((error) => {
              this.logger.error("Could not remove the goal", error);
              new Notice(I18n.t.goals.notStored);
            });
          },
          onWant: (scopes: readonly string[]) => this.goals?.want("list", scopes),
        },
      },
    }) as WhatsNextExports;
    this.goals = new DashboardGoals({
      app: this.app,
      db: this.db,
      settings: this.settings,
      show: (entries, today) => {
        const ids = this.latestDecks.map((deck) => deck.id);
        this.whatsNext?.setGoals(entries, today, goalDeckIds(ids, this.latestDecks).length > 0);
        if (this.selected) this.showDetail().catch((error) => this.logger.debug("Could not show the deck's details", error));
      },
      onChanged: () => {
        for (const view of [this, ...this.siblings()]) view.refreshGoals();
      },
    });
    const list = main.createDiv({ cls: "decks-dash-list" });
    const foot = main.createDiv({ cls: "decks-dash-foot" });
    foot.createEl("a", { cls: "decks-dash-phone", text: I18n.t.dashboard.phoneLink, href: PHONE_APP_URL });
    this.detailPane = mount(DeckDetailPane, {
      target: decks,
      props: {
        onStudy: (node: TreeNode) => this.deckListPanelComponent?.studyNode?.(node),
        onCram: (node: TreeNode) => this.deckListPanelComponent?.cramNode?.(node),
        onBrowse: (node: TreeNode) => this.deckListPanelComponent?.browseNode?.(node),
        onStatistics: (node: TreeNode) => this.navigate({ screen: "statistics", key: scopeOfTreeNode(node) ?? undefined }),
        onOpenNote: (node: TreeNode) => {
          if (node.fileDeck) openDeckSourceFile(this.app, node.fileDeck.filepath).catch(console.error);
        },
        onOptions: (node: TreeNode) => {
          const selection = this.deckListPanelComponent?.selectionOfNode?.(node);
          if (selection) void this.openSessionOptions(selection);
        },
        onGoal: (node: TreeNode) => {
          const scope = goalScopeOf(node);
          if (scope) this.openGoal(scope);
        },
      },
    }) as DeckDetailExports;
    const screen = body.createDiv({ cls: "decks-dash-screen decks-dash-hidden" });
    this.shell = { decks, screen };

    // Create and mount Svelte component using Svelte 5 API
    this.deckListPanelComponent = mount(DeckListPanel, {
      target: list,
      props: {
        db: this.db,
        deckSynchronizer: this.deckSynchronizer,
        tagGroupService: this.tagGroupService,
        app: this.app,
        onDeckClick: (deck: DeckWithProfile) =>
          deck.profile.examEnabled
            ? this.startExamForSelection({ ...deck, type: "file" }, deck.profile)
            : this.startReview(deck),
        onDeckGroupClick: (deckGroup: DeckGroup) =>
          deckGroup.profile?.examEnabled
            ? this.startExamForSelection(deckGroup, deckGroup.profile)
            : this.startReviewForDeckGroup(deckGroup),
        onBrowseDeck: (deck: DeckWithProfile) => this.startBrowse(deck),
        onBrowseDeckGroup: (deckGroup: DeckGroup) => this.startBrowseForDeckGroup(deckGroup),
        onCramDeck: (deck: DeckWithProfile) =>
          this.startCramForSelection({ ...deck, type: "file" }),
        onCramDeckGroup: (deckGroup: DeckGroup) =>
          this.startCramForSelection(deckGroup),
        onStudyWithOptions: (selection: DeckOrGroup) => void this.openSessionOptions(selection),
        onGoal: (scope: string) => this.openGoal(scope),
        hasGoal: (scope: string) => (this.goals?.of(scope) ?? null) !== null,
        isCramResumable: (deck: DeckWithProfile) =>
          this.scheduler.hasResumableCram({ ...deck, type: "file" }, new Date()),
        isCramResumableGroup: (deckGroup: DeckGroup) =>
          this.scheduler.hasResumableCram(deckGroup, new Date()),
        onCustomDeckClick: (customDeck: CustomDeckGroup) => this.startReviewForCustomDeck(customDeck),
        onBrowseCustomDeck: (customDeck: CustomDeckGroup) => this.startBrowseForCustomDeck(customDeck),
        onCramCustomDeck: (customDeck: CustomDeckGroup) =>
          this.startCramForSelection(customDeck),
        isCramResumableCustom: (customDeck: CustomDeckGroup) =>
          this.scheduler.hasResumableCram(customDeck, new Date()),
        onEditCustomDeck: (customDeck: CustomDeckGroup) => this.openEditCustomDeck(customDeck),
        onOpenSource: (deck: DeckWithProfile) =>
          openDeckSourceFile(this.app, deck.filepath).catch(console.error),
        noteAi: () => this.hostScreens?.noteAi?.() ?? null,
        deckAi: () => this.hostScreens?.deckAi?.() ?? null,
        onExamDeck: (deck: DeckWithProfile) =>
          this.startExamForSelection({ ...deck, type: "file" }, deck.profile),
        onExamDeckGroup: (deckGroup: DeckGroup) =>
          this.startExamForSelection(deckGroup, deckGroup.profile ?? null),
        onExamCustomDeck: (customDeck: CustomDeckGroup) =>
          this.startExamForSelection(customDeck, null),
        examCapable,
        customDeckService: this.customDeckService,
        onRefresh: () => this.refresh(),
        openStatisticsModal: (scope?: string) => this.navigate({ screen: "statistics", key: scope }),
        onShowCards: (deckIds: readonly string[]) => this.showDeckCards(deckIds),
        onShowCustomDeckCards: (customDeck: CustomDeckGroup) => this.openFlashcardManager(undefined, customDeck.id),
        openDeckConfigModal: (deck: DeckWithProfile) => this.openDeckConfigModal(deck),
        onExportAnki: (deck: Deck, deckIds: string[] | undefined, scope: DashboardScope) => {
          this.pendingExport = { deck, deckIds };
          this.navigate({ screen: "export", scope });
        },
        deckTag: this.settings.parsing.deckTag,
        pinnedDeckIds: this.settings.ui.pinnedDeckIds,
        countDecks: (deckIds: readonly string[]) => this.deckManager.countDecks(deckIds),
        onTogglePin: (id: string) => this.togglePin(id),
        deckListSort: this.settings.ui.deckListSort,
        minDeckCardCount: this.settings.ui.minDeckCardCount,
        onChangeSortMode: (mode: DeckListSortMode) => this.changeSortMode(mode),
        deckListView: this.settings.ui.deckListView,
        onChangeDeckListView: (view: DeckListView) => this.changeDeckListView(view),
        collapsedDeckNodeIds: this.settings.ui.collapsedDeckNodeIds,
        onSetCollapsedIds: (ids: string[]) => this.setCollapsedIds(ids),
        onSelectNode: (node: TreeNode | null, exam: ExamNumbers | null) => this.onSelectNode(node, exam),
        onCopyLibraryDeck: this.hostScreens?.libraryCopy
          ? (packageId: string, title: string) => this.openLibraryCopy(packageId, title)
          : undefined,
      },
    }) as DeckListPanelComponent;

    this.registerEvent(this.app.workspace.on("layout-change", () => this.updatePlacement()));
    // The AI hub's counts go stale while a generator session runs in another tab.
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf === this.leaf) this.tool?.refresh?.();
      })
    );
    this.updatePlacement();
    this.applyRoute();

    // Initial refresh
    await this.refresh();

    // Start background refresh job if enabled
    if (this.settings.ui.enableBackgroundRefresh) {
      this.startBackgroundRefresh();
    }
  }

  async onClose() {
    this.unmountScreen();
    for (const component of [this.header, this.whatsNext, this.detailPane]) {
      if (component) void unmount(component);
    }
    this.header = null;
    this.whatsNext = null;
    this.goals?.stop();
    this.goals = null;
    this.detailPane = null;
    this.shell = null;
    if (this.deckListPanelComponent) {
      // Svelte 5: explicitly unmount to trigger onDestroy and cleanup listeners
      try {
        await unmount(this.deckListPanelComponent);
      } catch (e) {
        console.warn("Error unmounting deck list panel:", e);
      }
      this.deckListPanelComponent = null;
    }

    // Clean up background refresh
    this.stopBackgroundRefresh();
  }

  async update(updatedDecks: DeckWithProfile[], deckStats: Map<string, DeckStats>) {
    this.latestDecks = updatedDecks;
    this.latestStats = deckStats;
    await this.loadLateCounts();
    await this.deckListPanelComponent?.updateAll?.(updatedDecks, deckStats);
    await this.pushGlobalReviewCap();
    this.refreshWhatsNext().catch((error) => this.logger.debug("Could not count today's work", error));
    this.refreshMastery().catch((error) => this.logger.debug("Could not read deck mastery", error));
    this.refreshGoals();
    // A screen restored at startup read the database before the sync log replayed into it.
    this.tool?.refresh?.();
    this.refreshCards();
    this.markPainted();
  }

  refreshGoals(): void {
    this.goals?.refresh().catch((error) => this.logger.debug("Could not read the study goals", error));
  }

  private openGoal(scope: string | null): void {
    this.goals?.open(scope).catch((error) => this.logger.error("Could not open the goal", error));
  }

  /** Starts today's part of a goal, or the next one's new cards once it is done, past the profile's daily limits. */
  private studyGoal(entry: GoalEntry): void {
    const options = goalSession(entry);
    const deck = this.latestDecks.find((candidate) => entry.deckIds.includes(candidate.id));
    if (!deck || !options) return;
    if (entry.goal.scope.startsWith("deck:")) {
      void this.startReview(deck, options);
      return;
    }
    const row = this.deckListPanelComponent?.groupOfGoal?.(entry.goal.scope) ?? null;
    void this.startReviewForDeckGroup(goalGroup(entry, row, deck.profile), options);
  }

  /** Late and raw due counts per deck, for the late markers. */
  private async loadLateCounts(): Promise<void> {
    try {
      const [late, raw] = await Promise.all([
        loadDeckLateCounts(this.db, new Date(), this.settings.review.nextDayStartsAt),
        this.db.getDeckCardStatsBatch(),
      ]);
      this.lateById = late;
      this.rawDueById = new Map(raw.map((row) => [row.deckId, row.dueCount]));
    } catch (error) {
      this.logger.debug("Could not count late cards", error);
    }
    this.deckListPanelComponent?.setLateCounts?.(this.lateById);
  }

  /** Late and raw due cards over decks, leaving exam decks out. */
  private lateAndDue(deckIds: readonly string[], examDeckIds: ReadonlySet<string>): { late: number; rawDue: number } {
    let late = 0;
    let rawDue = 0;
    for (const id of deckIds) {
      if (examDeckIds.has(id)) continue;
      late += this.lateById.get(id) ?? 0;
      rawDue += this.rawDueById.get(id) ?? 0;
    }
    return { late, rawDue };
  }

  // Refresh the deck list's global daily review-cap indicator.
  private async pushGlobalReviewCap(): Promise<void> {
    try {
      const status = await this.deckManager.getGlobalDailyCapStatus();
      this.globalCap = status;
    } catch (error) {
      this.logger.debug("Could not refresh global review cap status", error);
    }
  }

  private async getAllDeckStatsMap(): Promise<Map<string, DeckStats>> {
    return await this.deckManager.getAllDeckStatsMap();
  }

  openStatisticsModal(deckFilter?: string): void {
    this.navigate({ screen: "statistics", key: deckFilter });
  }

  /** The card browser on some cards only, as a filter that can be taken off there. */
  openFlashcardManager(initialFilter?: FilterDefinition, customDeckId?: string): void {
    this.pendingCardsFilter = initialFilter ?? null;
    this.pendingCardsCustomDeck = customDeckId ?? null;
    this.showRoute({ screen: "cards" });
  }

  /** The card browser on some decks' cards, with one of them open when it is named. */
  private showDeckCards(deckIds: readonly string[], cardId: string | null = null): void {
    const rule = valuesRule("deck", deckIds);
    this.pendingCardsCard = cardId;
    this.openFlashcardManager({ version: 1, logic: "AND", rules: rule ? [rule] : [] });
  }

  openEditCustomDeck(customDeck: CustomDeckGroup): void {
    const filterDefinition: FilterDefinition = customDeck.filterDefinition
      ? JSON.parse(customDeck.filterDefinition)
      : { version: 1, logic: "AND", rules: [] };
    this.pendingCardsEdit =
      customDeck.deckType === "filter"
        ? { kind: "filter", id: customDeck.id, name: customDeck.name, filterDefinition }
        : { kind: "manual", id: customDeck.id, name: customDeck.name };
    this.showRoute({ screen: "cards" });
  }

  openDeckConfigModal(deck: DeckWithProfile): void {
    this.pendingProfiles = { tab: "assignments", profileId: deck.profileId };
    this.showRoute({ screen: "profiles" });
  }

  /**
   * Stale-while-revalidate refresh. Two stages:
   *   1. Instant paint from the DB (no sync) so the user sees their decks
   *      within a single DB-query round-trip rather than waiting for the
   *      full sync (vault scan + per-deck reparse + stats).
   *   2. Background sync that re-paints only if something changed.
   *
   * Pass `skipSync: true` to suppress stage 2 — used when reopening the
   * modal right after a review, where the deck list cannot have meaningfully
   * changed since the last sync.
   */
  async refresh(options: { skipSync?: boolean } = {}): Promise<void> {
    this.logger.debug("DecksView.refresh() called", options);
    try {
      // Stage 1: paint from current DB state.
      const initialDecks = await this.db.getAllDecksWithProfiles();
      const initialStats = await this.getAllDeckStatsMap();
      await this.update(initialDecks, initialStats);
    } catch (error) {
      this.logger.error("Error painting initial deck state:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorLoadingDecks);
      }
      return;
    }

    if (options.skipSync) return;
    // Skip sync if one completed within the last 2s — the data is fresh
    // enough and we'd just be re-triggering a no-op vault scan.
    const sinceLastSync = Date.now() - this.deckSynchronizer.lastSyncCompletedAt;
    if (sinceLastSync >= 0 && sinceLastSync < 2000) {
      this.logger.debug(`DecksView.refresh skipping sync (${sinceLastSync}ms since last)`);
      return;
    }

    // Stage 2: background sync. On the first refresh after load, wait for the
    // workspace to be ready (metadata cache warm) so the sync scans against a
    // populated cache rather than a fixed delay. onLayoutReady runs the callback
    // immediately if the layout is already ready (view opened later).
    if (this.firstRefreshPending) {
      this.firstRefreshPending = false;
      this.app.workspace.onLayoutReady(() => void this.runBackgroundSync());
    } else {
      void this.runBackgroundSync();
    }
  }

  // Single-flight guard so rapid refresh triggers (modal open + focus
  // event in the same frame, say) don't fan out into concurrent syncs.
  private backgroundSyncInFlight = false;
  // The first refresh happens during Obsidian startup (restored-open panel);
  // defer its background sync so it doesn't compete with startup work.
  private firstRefreshPending = true;

  private async runBackgroundSync(): Promise<void> {
    if (this.backgroundSyncInFlight) return;
    this.backgroundSyncInFlight = true;
    try {
      this.header?.setSyncing(true);
      await this.deckSynchronizer.performSync();
      const decks = await this.db.getAllDecksWithProfiles();
      const stats = await this.getAllDeckStatsMap();
      await this.update(decks, stats);
      this.logger.debug("Background sync complete");
    } catch (error) {
      this.logger.error("Background sync failed:", error);
    } finally {
      this.header?.setSyncing(false);
      this.backgroundSyncInFlight = false;
    }
  }

  async refreshDecksAndStats() {
    this.logger.debug("DecksView.refreshDecksAndStats() called");
    try {
      const updatedDecks = await this.db.getAllDecksWithProfiles();
      const deckStats = await this.getAllDeckStatsMap();
      await this.update(updatedDecks, deckStats);
    } catch (error) {
      console.error("Error refreshing decks and stats:", error);
    }
  }

  // Counts are keyed by deck id, so the panel always gets the deck list with them.
  async refreshStats() {
    await this.refreshDecksAndStats();
  }

  /** The card browser reads the cards again after a sync, when it is the open screen. */
  private refreshCards(): void {
    this.cards?.refresh().catch((error) => this.logger.debug("Could not refresh the card browser", error));
  }

  async refreshStatsById(deckId: string) {
    this.logger.debug(
      `DecksView.refreshStatsById() executing for deck: ${deckId}`
    );
    try {
      const customDeck = await this.db.getCustomDeckById(deckId);
      if (customDeck) {
        const stats = await this.customDeckService.getCustomDeckStats(deckId);
        this.deckListPanelComponent?.updateCustomDeckStatsById?.(deckId, stats);
        return;
      }

      this.refreshCards();
      const deckStats = await this.deckManager.getDeckStats(deckId);
      this.logger.debug("Updated deck stats for:", deckId);

      if (this.deckListPanelComponent && deckStats) {
        await this.deckListPanelComponent.updateAll?.(
          undefined,
          undefined,
          deckId,
          deckStats
        );
      }
    } catch (error) {
      console.error("Error refreshing stats by ID:", error);
    }
  }

  startBackgroundRefresh() {
    // Don't start if background refresh is disabled
    if (!this.settings.ui.enableBackgroundRefresh) {
      return;
    }

    // Clear any existing interval
    this.stopBackgroundRefresh();

    this.logger.debug(
      `Starting background refresh job (every ${this.settings.ui.backgroundRefreshInterval} seconds)`
    );

    this.backgroundRefreshInterval = this.registerInterval(
      window.setInterval(() => {
        if (this.deckSynchronizer.isReviewing) return; // don't sync during review

        this.logger.debug("Background refresh tick");
        void this.refresh();
      }, this.settings.ui.backgroundRefreshInterval * 1000)
    );
  }

  stopBackgroundRefresh() {
    if (this.backgroundRefreshInterval) {
      this.logger.debug("Stopping background refresh job");
      window.clearInterval(this.backgroundRefreshInterval);
      this.backgroundRefreshInterval = null;
    }
  }

  restartBackgroundRefresh() {
    this.stopBackgroundRefresh();
    if (this.settings.ui.enableBackgroundRefresh) {
      this.startBackgroundRefresh();
    }
  }

  async refreshHeatmap() {
    await this.deckListPanelComponent?.updateAll?.();
  }

  // Test method to check if background job is running
  checkBackgroundJobStatus() {
    this.logger.debug("Background job status:", {
      isRunning: !!this.backgroundRefreshInterval,
      intervalId: this.backgroundRefreshInterval,
      componentExists: !!this.deckListPanelComponent,
      refreshInterval: this.settings.ui.backgroundRefreshInterval,
    });
  }

  private openReviewSession(deckOrGroup: DeckOrGroup, cards: Flashcard[], browseMode: boolean, options?: SessionOptions): void {
    void this.openStudy({ mode: browseMode ? "browse" : "review", selection: deckOrGroup, cards, options });
  }

  /** Opens one review session's own options for a deck or group, then starts it with them. */
  private async openSessionOptions(selection: DeckOrGroup): Promise<void> {
    if (selection.type === "custom") return;
    const group = isDeckGroup(selection) ? selection : null;
    const fileDeck = selection.type === "file" ? selection : null;
    const examDeckIds = new Set(this.latestDecks.filter((deck) => deck.profile.examEnabled === true).map((deck) => deck.id));
    const deckIds = (group ? group.deckIds : fileDeck ? [fileDeck.id] : []).filter((id) => !examDeckIds.has(id));
    if (deckIds.length === 0) return;
    await this.loadLateCounts();
    const raw = await this.db.getDeckCardStatsBatch();
    let fresh = 0;
    for (const row of raw) if (deckIds.includes(row.deckId)) fresh += row.newCount;
    const { late, rawDue } = this.lateAndDue(deckIds, examDeckIds);
    const offer = this.latestStats.get(group ? generateDeckGroupId(group.tag) : (fileDeck?.id ?? ""));
    const decks = this.latestDecks.filter((deck) => deckIds.includes(deck.id));
    const profiles = new Set(decks.map((deck) => deck.profile.id));
    const shared = group && !group.deckLimits ? group.profile : profiles.size === 1 ? decks[0]?.profile ?? null : null;
    const choice: SessionChoiceInfo = {
      title: selection.name,
      profileName: shared?.name ?? null,
      late: Math.min(late, rawDue),
      today: Math.max(0, rawDue - late),
      fresh,
      newOffer: offer?.newCount ?? fresh,
      reviewOffer: offer?.dueCount ?? rawDue,
      newPerDay: shared?.hasNewCardsLimitEnabled ? shared.newCardsPerDay : null,
      reviewsPerDay: shared?.hasReviewCardsLimitEnabled ? shared.reviewCardsPerDay : null,
      order: (shared ?? selection.profile).reviewOrder,
      minutes: this.settings.review.sessionDuration,
    };
    new SessionOptionsModal(this.app, choice, (options) => {
      if (group) void this.startReviewForDeckGroup(group, options);
      else if (fileDeck) void this.startReview(fileDeck, options);
    }).open();
  }

  // Sync only the decks whose file changed (one bulk meta query + mtime checks).
  private async syncStaleDecks(deckIds: string[]): Promise<void> {
    const stale = await this.deckManager.getStaleDeckIds();
    for (const id of deckIds) {
      if (stale.has(id)) {
        await this.deckSynchronizer.syncDeck(id, { force: true });
        await yieldToUI();
      }
    }
  }

  async startReview(deck: DeckWithProfile, options?: SessionOptions) {
    try {
      await this.syncStaleDecks([deck.id]);
      // The session's own options pick its first card once the session has started.
      if (options) {
        this.openReviewSession({ ...deck, type: "file" }, [], false, options);
        return;
      }
      // Get daily review counts to show remaining allowance
      const dailyCounts = await this.db.getDailyReviewCounts(deck.id, this.settings.review.nextDayStartsAt);

      // Calculate remaining daily allowance
      const deckWithProfile = await this.db.getDeckWithProfile(deck.id);
      if (!deckWithProfile) {
        throw new Error(`Deck not found: ${deck.id}`);
      }
      const profile = deckWithProfile.profile;
      const remainingNew = profile.hasNewCardsLimitEnabled
        ? profile.newCardsPerDay === 0
          ? "none"
          : Math.max(0, profile.newCardsPerDay - dailyCounts.newCount)
        : "unlimited";
      const remainingReview = profile.hasReviewCardsLimitEnabled
        ? profile.reviewCardsPerDay === 0
          ? "none"
          : Math.max(0, profile.reviewCardsPerDay - dailyCounts.reviewCount)
        : "unlimited";

      // Check if there are any cards available using the scheduler
      const nextCard = await this.scheduler.getNext(new Date(), deck.id, {
        allowNew: true,
      });

      if (!nextCard) {
        let message = I18n.format(I18n.t.notices.noCardsDueForReview, {
          deckName: deck.name,
        });

        // Check if limits are the reason no cards are available
        const newLimitReached =
          profile.hasNewCardsLimitEnabled &&
          (remainingNew === 0 || remainingNew === "none");
        const reviewLimitReached =
          profile.hasReviewCardsLimitEnabled &&
          (remainingReview === 0 || remainingReview === "none");

        if (newLimitReached && reviewLimitReached) {
          message += I18n.t.notices.dailyLimitsReached;
          message += I18n.format(I18n.t.notices.dailyNewLimit, {
            used: profile.newCardsPerDay,
            max: profile.newCardsPerDay,
          });
          message += I18n.format(I18n.t.notices.dailyReviewLimit, {
            used: profile.reviewCardsPerDay,
            max: profile.reviewCardsPerDay,
          });
        } else if (newLimitReached) {
          message += I18n.format(I18n.t.notices.dailyNewOnlyLimit, {
            used: profile.newCardsPerDay,
            max: profile.newCardsPerDay,
          });
        } else if (reviewLimitReached) {
          message += I18n.format(I18n.t.notices.dailyReviewOnlyLimit, {
            used: profile.reviewCardsPerDay,
            max: profile.reviewCardsPerDay,
          });
        }

        if (this.noticesOn()) {
          new Notice(message);
        }
        return;
      }

      // Show daily limit info before starting review if limits are active
      if (profile.hasNewCardsLimitEnabled || profile.hasReviewCardsLimitEnabled) {
        let limitInfo = I18n.format(I18n.t.notices.dailyProgressHeader, {
          deckName: deck.name,
        });
        if (profile.hasNewCardsLimitEnabled) {
          if (profile.newCardsPerDay === 0) {
            limitInfo += I18n.t.notices.dailyProgressNewDisabled;
          } else if (dailyCounts.newCount >= profile.newCardsPerDay) {
            limitInfo += I18n.format(I18n.t.notices.dailyProgressNewExceeded, {
              used: dailyCounts.newCount,
              max: profile.newCardsPerDay,
            });
          } else {
            limitInfo += I18n.format(I18n.t.notices.dailyProgressNewRemaining, {
              used: dailyCounts.newCount,
              max: profile.newCardsPerDay,
              remaining: remainingNew,
            });
          }
        }
        if (profile.hasReviewCardsLimitEnabled) {
          if (profile.reviewCardsPerDay === 0) {
            limitInfo += I18n.t.notices.dailyProgressReviewDisabled;
          } else if (dailyCounts.reviewCount >= profile.reviewCardsPerDay) {
            limitInfo += I18n.format(I18n.t.notices.dailyProgressReviewExceeded, {
              used: dailyCounts.reviewCount,
              max: profile.reviewCardsPerDay,
            });
          } else {
            limitInfo += I18n.format(I18n.t.notices.dailyProgressReviewRemaining, {
              used: dailyCounts.reviewCount,
              max: profile.reviewCardsPerDay,
              remaining: remainingReview,
            });
          }
        }

        // Add explanation when limits are exceeded but learning cards are available
        const newLimitExceeded =
          profile.hasNewCardsLimitEnabled &&
          (profile.newCardsPerDay === 0 ||
            dailyCounts.newCount >= profile.newCardsPerDay);
        const reviewLimitExceeded =
          profile.hasReviewCardsLimitEnabled &&
          (profile.reviewCardsPerDay === 0 ||
            dailyCounts.reviewCount >= profile.reviewCardsPerDay);

        if (newLimitExceeded || reviewLimitExceeded) {
          limitInfo += I18n.t.notices.dailyProgressOnlyLearning;
        }

        if (this.noticesOn()) {
          new Notice(limitInfo, 5000);
        }
      }

      this.openReviewSession({ ...deck, type: "file" }, [nextCard], false);
    } catch (error) {
      console.error("Error starting review:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingReview);
      }
    }
  }

  async startReviewForDeckGroup(deckGroup: DeckGroup, options?: SessionOptions) {
    try {
      this.logger.debug(`Starting review for deck group: ${deckGroup.name}`);

      // Sync only the decks in the group whose files changed (else instant).
      await this.syncStaleDecks(deckGroup.deckIds);
      if (options) {
        this.openReviewSession(deckGroup, [], false, options);
        return;
      }

      // Check for available cards
      const nextCard = await this.scheduler.getNextForDeckGroup(
        new Date(),
        deckGroup,
        { allowNew: true }
      );

      if (!nextCard) {
        if (this.noticesOn()) {
          new Notice(
            I18n.format(I18n.t.notices.noCardsDueInGroup, {
              name: deckGroup.name,
              count: deckGroup.deckIds.length,
            })
          );
        }
        return;
      }

      this.openReviewSession(deckGroup, [nextCard], false);
    } catch (error) {
      console.error("Error starting deck group review:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingReview);
      }
    }
  }

  async startBrowse(deck: DeckWithProfile) {
    try {
      this.logger.debug(`Starting browse mode for deck: ${deck.name}`);
      await this.syncStaleDecks([deck.id]);

      const allCards = await this.db.getFlashcardsByDeck(deck.id);

      if (allCards.length === 0) {
        if (this.noticesOn()) {
          new Notice(
            I18n.format(I18n.t.notices.noCardsFoundInDeck, { deckName: deck.name })
          );
        }
        return;
      }

      this.openReviewSession({ ...deck, type: "file" }, allCards, true);
    } catch (error) {
      console.error("Error starting browse:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingBrowse);
      }
    }
  }

  async startBrowseForDeckGroup(deckGroup: DeckGroup) {
    try {
      this.logger.debug(`Starting browse mode for deck group: ${deckGroup.name}`);

      await this.syncStaleDecks(deckGroup.deckIds);

      const allCards: Flashcard[] = [];
      for (const deckId of deckGroup.deckIds) {
        const deckCards = await this.db.getFlashcardsByDeck(deckId);
        allCards.push(...deckCards);
      }

      if (allCards.length === 0) {
        if (this.noticesOn()) {
          new Notice(
            I18n.format(I18n.t.notices.noCardsFoundInGroup, { name: deckGroup.name })
          );
        }
        return;
      }

      this.openReviewSession(deckGroup, allCards, true);
    } catch (error) {
      console.error("Error starting deck group browse:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingBrowse);
      }
    }
  }

  async startReviewForCustomDeck(customDeck: CustomDeckGroup) {
    try {
      this.logger.debug(`Starting review for custom deck: ${customDeck.name}`);

      const nextCard = await this.scheduler.getNextForCustomDeck(
        new Date(),
        customDeck,
        { allowNew: true }
      );

      if (!nextCard) {
        if (this.noticesOn()) {
          new Notice(
            I18n.format(I18n.t.notices.noCardsDueInCustomDeck, {
              name: customDeck.name,
              count: customDeck.flashcardIds.length,
            })
          );
        }
        return;
      }

      this.openReviewSession(customDeck, [nextCard], false);
    } catch (error) {
      console.error("Error starting custom deck review:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingReview);
      }
    }
  }

  async startBrowseForCustomDeck(customDeck: CustomDeckGroup) {
    try {
      this.logger.debug(`Starting browse mode for custom deck: ${customDeck.name}`);

      const allCards = await this.db.getFlashcardsForCustomDeck(customDeck.id);

      if (allCards.length === 0) {
        if (this.noticesOn()) {
          new Notice(
            I18n.format(I18n.t.notices.noCardsFoundInGroup, { name: customDeck.name })
          );
        }
        return;
      }

      this.openReviewSession(customDeck, allCards, true);
    } catch (error) {
      console.error("Error starting custom deck browse:", error);
      if (this.noticesOn()) {
        new Notice(I18n.t.notices.errorStartingBrowse);
      }
    }
  }

  async startCramForSelection(selection: DeckOrGroup): Promise<void> {
    this.logger.debug(`Starting cram for: ${selection.name}`);
    await launchCramForSelection(
      { settings: this.settings },
      selection,
      (s) => this.gatherSelectionCards(s),
      (s, cards) => void this.openStudy({ mode: "cram", selection: s, cards })
    );
  }

  private async gatherSelectionCards(selection: DeckOrGroup): Promise<Flashcard[]> {
    if (selection.type === "file") {
      await this.syncStaleDecks([selection.id]);
      return this.db.getFlashcardsByDeck(selection.id);
    }
    if (selection.type === "custom") {
      return this.db.getFlashcardsForCustomDeck(selection.id);
    }
    await this.syncStaleDecks(selection.deckIds);
    const allCards: Flashcard[] = [];
    for (const deckId of selection.deckIds) {
      allCards.push(...(await this.db.getFlashcardsByDeck(deckId)));
    }
    return allCards;
  }

  async startExamForSelection(selection: DeckOrGroup, profile: DeckProfile | null): Promise<void> {
    await launchExamForSelection(
      { app: this.app, db: this.db, settings: this.settings },
      selection,
      profile,
      (s) => this.gatherSelectionCards(s),
      (attempt, deckName, onRetake) => void this.openExam(attempt, deckName, onRetake, selection)
    );
  }
}

const WIDE_FROM = 760;
const WEEK_DAYS = 7;
const PACE_REFRESH_MS = 10 * 60 * 1000;
const PHONE_APP_URL = "https://decksmd.app/mobile/";
/** Screens the Decks tab draws so far; any other saved screen opens Decks. */
const DRAWN_SCREENS: ReadonlySet<DashboardScreen> = new Set(DASHBOARD_SCREENS);
const STUDY_SCREENS: ReadonlySet<DashboardScreen> = new Set(["review", "browse", "cram", "exam"]);

/** The header tab a screen belongs to; study screens belong to none. */
function tabOf(screen: DashboardScreen): DashboardTab | null {
  if (screen === "decks" || screen === "statistics" || screen === "cards" || screen === "ai" || screen === "directory") return screen;
  return null;
}

function scopeOfSelection(selection: DeckOrGroup): DashboardScope {
  if (selection.type === "file") return { kind: "deck", id: selection.id };
  if (selection.type === "custom") return { kind: "custom", id: selection.id };
  return { kind: "group", id: selection.tag };
}

/** The Decks view in the main area, opened if there is none. */
async function mainDashboard(app: App): Promise<DecksView | null> {
  await openDashboard(app);
  return (
    app.workspace
      .getLeavesOfType(VIEW_TYPE_DECKS)
      .map((leaf) => leaf.view)
      .find((view): view is DecksView => view instanceof DecksView && !view.inSidebar) ?? null
  );
}

/** The folders or tags above a deck list row, outermost first. */
function crumbsOf(node: TreeNode): string[] {
  const path = node.fileDeck
    ? node.fileDeck.filepath
    : node.id.startsWith("dir:") || node.id.startsWith("tag:")
      ? node.id.slice(4)
      : "";
  return path.split("/").filter((part) => part.length > 0).slice(0, -1);
}

/** Puts the Decks tab where `leaf` is; when one is already open in the main area, shows that one and closes `leaf`. */
export async function handOverToDashboard(app: App, leaf: WorkspaceLeaf, route: DashboardRoute): Promise<void> {
  const { workspace } = app;
  const existing = workspace.getLeavesOfType(VIEW_TYPE_DECKS).find((candidate) => {
    const root = candidate.getRoot();
    return candidate !== leaf && root !== workspace.leftSplit && root !== workspace.rightSplit;
  });
  if (!existing) {
    await leaf.setViewState({ type: VIEW_TYPE_DECKS, state: { ...saveRoute(route) }, active: true });
    return;
  }
  leaf.detach();
  await openDashboard(app, route.screen === "decks" ? undefined : route);
}

/** Shows the Decks tab in the main area, reusing an open one; with a route, at that screen. */
export async function openDashboard(app: App, route?: DashboardRoute): Promise<void> {
  const { workspace } = app;
  const inMain = workspace.getLeavesOfType(VIEW_TYPE_DECKS).find((leaf) => {
    const root = leaf.getRoot();
    return root !== workspace.leftSplit && root !== workspace.rightSplit;
  });
  const leaf = inMain ?? workspace.getLeaf("tab");
  if (route || !inMain) {
    await leaf.setViewState({ type: VIEW_TYPE_DECKS, state: { ...saveRoute(route ?? HOME_ROUTE) }, active: true });
  }
  await workspace.revealLeaf(leaf);
}
