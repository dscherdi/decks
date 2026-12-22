<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { fade } from "svelte/transition";
  import type {
    DeckWithProfile,
    DeckStats,
    DeckGroup,
    DeckProfile,
  } from "../database/types";
  import {
    buildDeckTree,
    filterDeckTree,
    sortDeckTree,
    flattenDeckTree,
    allBranchIds,
    generateDeckGroupId,
    goalScopeOf,
    I18n,
    DEFAULT_DECK_PROFILE,
    isDirectoryDeckPath,
    directoryDeckId,
    directoryDeckKeyFromPath,
    directoryPackageIdFromPath,
    directoryPackageGroup,
    directoryPackageRefOfNode,
    scopeOfTreeNode,
    directoryPackageLabel,
    directoryPackageSource,
    directoryRecordRef,
    isOwnDirectoryPackage,
    packageExamDeckId,
    examNumbersFor,
    examTargets,
    loadExamData,
    nodeOpensExam,
    readinessPercent,
    NO_EXAM_DATA,
    sumNodeLevels,
    levelTotal,
  } from "@decks/core";
  import type { BranchCounts, DeckTree, DirectoryDeckRecord, TreeNode, FlatRow, ExamData, ExamNumbers, DeckLevels } from "@decks/core";

  import DocInfoButton from "./DocInfoButton.svelte";
  import MasteryRing from "../dashboard/MasteryRing.svelte";
  import type { GoalScope } from "../dashboard/goals";
  import { DeckResetModal } from "./DeckResetModal";
  import type { DeckSynchronizer } from "@/services/DeckSynchronizer";
  import type { IDatabaseService } from "@/database/DatabaseFactory";
  import type { TagGroupService } from "@decks/core";
  import type { CustomDeckService } from "@decks/core";
  import type { CustomDeckGroup, Deck, DeckOrGroup } from "../database/types";
  import { RenameCustomDeckModal } from "./RenameCustomDeckModal";
  import { ConfirmModal } from "./ConfirmModal";
  import { Notice, setIcon } from "obsidian";
  import type { App } from "obsidian";
  import type { DeckListSortColumn, DeckListSortMode, DeckListView } from "@/settings";
  import { windowOf } from "../utils/host-window";

  const t = I18n.t;
  const filesLabel = (count: number): string =>
    count === 1 ? t.deckList.filesCountOne : I18n.format(t.deckList.filesCount, { count });
  const cardsLabel = (count: number): string =>
    count === 1 ? t.deckList.cardsCountOne : I18n.format(t.deckList.cardsCount, { count });

  let rowsWidth = 0;
  let allDecks: DeckWithProfile[] = [];
  let stats = new Map<string, DeckStats>();
  let filterText = "";
  let activeDropdown: HTMLElement | null = null;
  /** The window the open menu is in, so closing it removes the listeners from the right one. */
  let dropdownWindow: Window = window;
  let activeDropdownDeckId: string | null = null;
  let dropdownEventListeners: {
    click?: (e: Event) => void;
    scroll?: () => void;
    resize?: () => void;
  } = {};

  let deckGroups: DeckGroup[] = [];
  let customDeckGroups: CustomDeckGroup[] = [];
  let customDeckStats = new Map<string, DeckStats>();

  export let deckSynchronizer: DeckSynchronizer;
  export let db: IDatabaseService;
  export let tagGroupService: TagGroupService;

  export let onDeckClick: (deck: DeckWithProfile) => void;
  export let onDeckGroupClick: (deckGroup: DeckGroup) => void;
  export let onBrowseDeck: (deck: DeckWithProfile) => void;
  export let onBrowseDeckGroup: (deckGroup: DeckGroup) => void;
  export let onCramDeck: ((deck: DeckWithProfile) => void) | undefined = undefined;
  export let onCramDeckGroup: ((deckGroup: DeckGroup) => void) | undefined = undefined;
  /** Opens one review session's own options for a deck or group. */
  export let onStudyWithOptions: ((selection: DeckOrGroup) => void) | undefined = undefined;
  /** Sets or changes the goal of a deck, folder, tag or package. */
  export let onGoal: ((target: GoalScope) => void) | undefined = undefined;
  /** Whether a scope has a goal, read when its menu opens. */
  export let hasGoal: (scope: string) => boolean = () => false;
  export let isCramResumable:
    | ((deck: DeckWithProfile) => Promise<boolean>)
    | undefined = undefined;
  export let isCramResumableGroup:
    | ((deckGroup: DeckGroup) => Promise<boolean>)
    | undefined = undefined;
  export let onCustomDeckClick: (customDeck: CustomDeckGroup) => void;
  export let onBrowseCustomDeck: (customDeck: CustomDeckGroup) => void;
  export let onCramCustomDeck: ((customDeck: CustomDeckGroup) => void) | undefined = undefined;
  export let isCramResumableCustom:
    | ((customDeck: CustomDeckGroup) => Promise<boolean>)
    | undefined = undefined;
  export let onEditCustomDeck: (customDeck: CustomDeckGroup) => void;
  export let onOpenSource: ((deck: DeckWithProfile) => void) | undefined =
    undefined;
  /** A note deck's AI actions, read when its menu opens, so a change to the AI setting shows at once. */
  export let noteAi:
    | (() => ((path: string, action: "cards" | "gaps" | "ask") => void) | null)
    | undefined = undefined;
  /** Asks about the cards of a scope; read when a menu opens, like the note's actions. */
  export let deckAi: (() => ((scope: string) => void) | null) | undefined = undefined;

  // Exam entry points: shown only where exam questions are enabled, per row via
  // item.profile for file decks and groups, via the vault-level flag for custom decks.
  export let onExamDeck: ((deck: DeckWithProfile) => void) | undefined = undefined;
  export let onExamDeckGroup: ((deckGroup: DeckGroup) => void) | undefined = undefined;
  export let onExamCustomDeck: ((customDeck: CustomDeckGroup) => void) | undefined = undefined;
  export let examCapable = false;

  export let app: App;

  export let onRefresh: () => Promise<void>;
  export let openStatisticsModal: (scope?: string) => void;
  /** Opens the card browser on these decks' cards, or on a custom deck's. */
  export let onShowCards: (deckIds: readonly string[]) => void;
  export let onShowCustomDeckCards: (customDeck: CustomDeckGroup) => void;
  export let openDeckConfigModal: (deck: DeckWithProfile) => void;
  export let onExportAnki: (deck: Deck, deckIds: string[] | undefined, scope: { kind: string; id: string }) => void = () => {};
  export let customDeckService: CustomDeckService;
  export let deckTag = "#decks";
  // Synced via data.json — pin/unpin on one device shows up on all others
  // after the user's normal cloud sync. The panel owns rendering and
  // re-sort; the parent owns persistence via onTogglePin.
  export let pinnedDeckIds: string[] = [];
  /** New and due cards of decks studied together, as a folder's review serves them. */
  export let countDecks: BranchCounts | undefined = undefined;
  export let onTogglePin: (id: string) => Promise<void> | void = () => {};

  $: pinnedIds = new Set(pinnedDeckIds);

  async function togglePinFor(id: string) {
    await onTogglePin(id);
  }

  /**
   * Lets the parent push fresh pinned ids in (e.g., after saveSettings or
   * a cross-device settings reload) without remounting. Same pattern as
   * the existing updateAll / updateStats methods.
   */
  export function updatePinnedIds(ids: string[]): void {
    pinnedDeckIds = ids;
  }

  // Active sort + size filter — both synced through data.json. The panel
  // owns rendering and re-sort; the parent owns persistence.
  export let deckListSort: DeckListSortMode = "name-asc";
  export let minDeckCardCount = 0;
  export let onChangeSortMode: (mode: DeckListSortMode) => Promise<void> | void =
    () => {};

  export function updateSortMode(mode: DeckListSortMode): void {
    deckListSort = mode;
  }

  // Deck list layout (tree/flat) — synced through data.json like the sort mode.
  export let deckListView: DeckListView = "tree";
  export let onChangeDeckListView: (view: DeckListView) => Promise<void> | void =
    () => {};

  export function updateDeckListView(view: DeckListView): void {
    deckListView = view;
  }

  export function setListView(view: DeckListView): void {
    if (view !== deckListView) void onChangeDeckListView(view);
  }

  export function updateMinDeckCardCount(value: number): void {
    minDeckCardCount = value;
  }

  // Collapsed branch-node ids for the tree — synced through data.json. The
  // panel owns rendering; the parent owns persistence via onSetCollapsedIds.
  export let collapsedDeckNodeIds: string[] = [];
  export let onSetCollapsedIds: (ids: string[]) => Promise<void> | void =
    () => {};

  const EVERYTHING_TAG = "sec:all";
  const ARCHIVE_NOTICE_MS = 8000;
  /** The archived section, folded away until asked for; a search opens it. */
  let archivedOpen = false;

  // In the wide dashboard a click selects a row for the detail pane; a double click studies it.
  export let selectable = false;
  export let selectedNodeId: string | null = null;
  export let onSelectNode: (node: TreeNode | null, exam: ExamNumbers | null) => void = () => {};
  // Copies the user's own library package to notes; absent where the library is unavailable.
  export let onCopyLibraryDeck: ((packageId: string, title: string) => void) | undefined = undefined;

  export function setSelection(canSelect: boolean, id: string | null): void {
    selectable = canSelect;
    selectedNodeId = id;
  }

  /** Studies every deck on the list but exam decks, as one session. */
  export function studyEverything(name: string): void {
    const group = everythingGroup(name);
    if (group) onDeckGroupClick(group);
  }

  /** Each deck's cards due before today's study day began. */
  let lateById: ReadonlyMap<string, number> = new Map();

  export function setLateCounts(late: ReadonlyMap<string, number>): void {
    lateById = late;
  }

  /** A row's late cards, when it has due cards to show them in; exam decks and custom decks have none. */
  function lateOf(node: TreeNode, late: ReadonlyMap<string, number>): number {
    if (node.customDeck || node.dueCount === 0) return 0;
    let sum = 0;
    for (const id of node.deckIds) if (!examDeckIds.has(id)) sum += late.get(id) ?? 0;
    return sum;
  }

  /** The deck or group a row reviews; null for sections and custom decks, which take no session options. */
  export function selectionOfNode(node: TreeNode): DeckOrGroup | null {
    if (node.fileDeck) return { ...node.fileDeck, type: "file" };
    if (node.customDeck || node.kind === "section") return null;
    return node.group ?? groupForNode(node);
  }

  /** The row a goal is set on, as the group it studies; null when the list has no such row. */
  export function groupOfGoal(scope: string): DeckGroup | null {
    const stack = [...tree.sections];
    while (stack.length > 0) {
      const node = stack.shift();
      if (!node) break;
      if (!node.fileDeck && goalScopeOf(node) === scope) return groupForNode(node);
      stack.push(...node.children);
    }
    return null;
  }

  /** Every deck on the list but exam decks, as one group. */
  export function everythingSelection(name: string): DeckGroup | null {
    return everythingGroup(name);
  }

  /** A saved scope as the deck, group or custom deck it names, while it still exists. */
  export function selectionOf(scope: { kind: string; id: string }): DeckOrGroup | null {
    if (scope.kind === "deck") {
      const deck = allDecks.find((candidate) => candidate.id === scope.id);
      return deck ? { ...deck, type: "file" } : null;
    }
    if (scope.kind === "custom") return customDeckGroups.find((candidate) => candidate.id === scope.id) ?? null;
    if (scope.kind !== "group") return null;
    if (scope.id === EVERYTHING_TAG) return everythingGroup(t.views.decks);
    const stack = [...tree.sections];
    while (stack.length > 0) {
      const node = stack.shift();
      if (!node) break;
      if (node.kind !== "section" && (node.group?.tag === scope.id || node.id === scope.id)) return groupForNode(node);
      stack.push(...node.children);
    }
    return null;
  }

  /** The deck list row a saved scope stands for, to select it. */
  export function nodeIdOf(scope: { kind: string; id: string }): string | null {
    if (scope.kind !== "group") return scope.id;
    if (scope.id === EVERYTHING_TAG) return null;
    const stack = [...tree.sections];
    while (stack.length > 0) {
      const node = stack.shift();
      if (!node) break;
      if (node.group?.tag === scope.id || node.id === scope.id) return node.id;
      stack.push(...node.children);
    }
    return null;
  }

  function everythingGroup(name: string): DeckGroup | null {
    const deckIds = allDecks.filter((deck) => deck.profile.examEnabled !== true && !deck.archivedAt).map((deck) => deck.id);
    if (deckIds.length === 0) return null;
    const everything: TreeNode = {
      id: EVERYTHING_TAG,
      kind: "section",
      name,
      depth: 0,
      children: [],
      deckIds,
      newCount: 0,
      dueCount: 0,
      hasLimit: false,
      pinned: false,
    };
    // Studying everything keeps each deck's own daily limits.
    return groupForNode(everything);
  }

  let collapsedIds = new Set(collapsedDeckNodeIds);
  // Transient collapse state used only while a search is active, so the user can
  // still fold search results without touching (or persisting) the normal tree
  // state. Reset when the filter clears (see the reactive block below).
  let searchCollapsed = new Set<string>();

  export function updateCollapsedIds(ids: string[]): void {
    collapsedDeckNodeIds = ids;
    collapsedIds = new Set(ids);
  }

  function toggleCollapse(id: string): void {
    if (filtering) {
      const next = new Set(searchCollapsed);
      if (!next.delete(id)) next.add(id);
      searchCollapsed = next;
      return;
    }
    const next = new Set(collapsedIds);
    if (!next.delete(id)) next.add(id);
    collapsedIds = next;
    void onSetCollapsedIds([...next]);
  }

  // One button that collapses everything, or expands everything when the tree
  // is already fully collapsed. Operates on the transient set while searching.
  export function collapseAll(): void {
    const branchIds = allBranchIds(tree);
    if (filtering) {
      const allCollapsed = branchIds.every((id) => searchCollapsed.has(id));
      searchCollapsed = new Set(allCollapsed ? [] : branchIds);
      return;
    }
    const allCollapsed = branchIds.every((id) => collapsedIds.has(id));
    const next = allCollapsed ? [] : branchIds;
    collapsedIds = new Set(next);
    void onSetCollapsedIds(next);
  }

  /** Sorts by a column: ascending first, then flips on the same column. */
  export async function sortBy(column: DeckListSortColumn): Promise<void> {
    const ascMode: DeckListSortMode = `${column}-asc`;
    const descMode: DeckListSortMode = `${column}-desc`;
    await onChangeSortMode(deckListSort === ascMode ? descMode : ascMode);
  }

  function buildPinDropdownOption(id: string): HTMLDivElement {
    const option = activeDocument.createElement("div");
    option.className = "decks-dropdown-option";
    const isPinned = pinnedIds.has(id);
    const labelEl = activeDocument.createElement("span");
    labelEl.className = "decks-dropdown-option-label";
    labelEl.textContent = isPinned ? t.deckList.unpinFromTop : t.deckList.pinToTop;
    const iconEl = activeDocument.createElement("span");
    iconEl.className = "decks-dropdown-option-icon";
    setIcon(iconEl, isPinned ? "pin-off" : "pin");
    option.appendChild(iconEl);
    option.appendChild(labelEl);
    option.onclick = () => {
      closeActiveDropdown();
      togglePinFor(id);
    };
    return option;
  }

  function pinIconAction(el: HTMLElement, iconName: string) {
    setIcon(el, iconName);
    return {
      update(newIconName: string) {
        el.empty();
        setIcon(el, newIconName);
      },
    };
  }

  let isUpdatingStats = false;
  function getDeckStats(deckId: string): DeckStats {
    return (
      stats.get(deckId) ?? customDeckStats.get(deckId) ?? {
        deckId,
        newCount: 0,
        dueCount: 0,
        totalCount: 0,
        matureCount: 0,
      }
    );
  }

  /** Syncs the vault and reloads the list, as the header's refresh button asks. */
  export async function refreshList(): Promise<void> {
    try {
      await onRefresh();
      await loadCustomDecks();
    } catch (error) {
      console.error("Error during refresh:", error);
    }
  }

  export function updateStatsById(deckId: string, newStats: DeckStats) {
    isUpdatingStats = true;
    stats.set(deckId, newStats);
    // eslint-disable-next-line no-self-assign -- self-assignment triggers Svelte reactivity
    stats = stats;
    isUpdatingStats = false;
  }

  // Single-custom-deck stats patch. Custom decks reference cards that live in
  // file decks, so their stats must be computed via CustomDeckService — never
  // routed through the file-deck `stats` map, which would shadow the correct
  // values returned by customDeckStats in getDeckStats().
  export function updateCustomDeckStatsById(deckId: string, newStats: DeckStats) {
    customDeckStats.set(deckId, newStats);
    // eslint-disable-next-line no-self-assign -- self-assignment triggers Svelte reactivity
    customDeckStats = customDeckStats;
  }
  // Function to force UI update when stats change
  export function updateStats(newStats: Map<string, DeckStats>) {
    isUpdatingStats = true;
    stats = newStats;
    isUpdatingStats = false;
  }
  // Build the unified tree, then filter → sort → flatten into rows. `stats` and
  // `customDeckStats` are passed explicitly so Svelte re-derives when they
  // change (reassigned in updateStats* to trigger this).
  function buildTree(
    fileDecks: DeckWithProfile[],
    groups: DeckGroup[],
    customs: CustomDeckGroup[],
    fileStats: Map<string, DeckStats>,
    customStats: Map<string, DeckStats>,
    pins: Set<string>,
    minCount: number,
    view: DeckListView,
    titles: Map<string, string>,
  ): DeckTree {
    const getStats = (id: string) => fileStats.get(id) ?? customStats.get(id);
    return buildDeckTree({
      fileDecks: fileDecks.map((d) => ({ ...d, type: "file" as const })),
      deckGroups: groups,
      customDeckGroups: customs,
      getStats,
      pinnedIds: pins,
      minDeckCardCount: minCount,
      flat: view === "flat",
      directoryTitles: titles,
      branchCounts: countDecks,
    });
  }

  // Installed packages; their titles by slug name the folder of a package with several decks.
  let directoryRecords: DirectoryDeckRecord[] = [];
  let directoryTitles = new Map<string, string>();

  $: tree = buildTree(
    allDecks,
    deckGroups,
    customDeckGroups,
    stats,
    customDeckStats,
    pinnedIds,
    minDeckCardCount,
    deckListView,
    directoryTitles,
  );
  // Exam readiness, read after the tree so the counts never wait for it.
  let examData: ExamData = NO_EXAM_DATA;
  let examToken = 0;
  $: examDeckIds = new Set(allDecks.filter((deck) => deck.profile.examEnabled === true).map((deck) => deck.id));
  $: void refreshExams(tree, examDeckIds);
  $: if (selectable) emitSelection(tree, examData, selectedNodeId, flattenedRows);

  function findNode(current: DeckTree, id: string): TreeNode | null {
    const stack = [...current.sections, current.pinned];
    while (stack.length > 0) {
      const node = stack.shift();
      if (!node) break;
      if (node.id === id) return node;
      stack.push(...node.children);
    }
    return null;
  }

  function emitSelection(current: DeckTree, data: ExamData, id: string | null, rows: FlatRow[]): void {
    const found = id ? findNode(current, id) : null;
    const node = found ?? rows.find((row) => row.node.kind !== "section")?.node ?? null;
    if (node && node.id !== id) selectedNodeId = node.id;
    onSelectNode(node, node ? examOf(node, data) : null);
  }

  export function studyNode(node: TreeNode): void {
    handleRowStudy(node);
  }

  export function browseNode(node: TreeNode): void {
    if (node.fileDeck) onBrowseDeck(node.fileDeck);
    else if (node.customDeck) onBrowseCustomDeck(node.customDeck);
    else if (node.kind !== "section") onBrowseDeckGroup(groupForNode(node));
  }

  export function cramNode(node: TreeNode): void {
    if (node.fileDeck) onCramDeck?.(node.fileDeck);
    else if (node.customDeck) onCramCustomDeck?.(node.customDeck);
    else if (node.kind !== "section") onCramDeckGroup?.(groupForNode(node));
  }

  function handleRowPrimary(node: TreeNode): void {
    if (selectable && node.kind !== "section") selectedNodeId = node.id;
    else handleRowStudy(node);
  }

  async function refreshExams(current: DeckTree, ids: ReadonlySet<string>): Promise<void> {
    const token = ++examToken;
    try {
      const next = await loadExamData(db, examTargets(current, ids));
      if (token === examToken) examData = next;
    } catch (error) {
      console.error("Could not load exam readiness:", error);
    }
  }

  let deckLevels: ReadonlyMap<string, DeckLevels> | null = null;

  export function setDeckLevels(levels: ReadonlyMap<string, DeckLevels>): void {
    deckLevels = levels;
  }

  function masteryOf(node: TreeNode, levels: ReadonlyMap<string, DeckLevels> | null, exams: ReadonlySet<string>): DeckLevels | null {
    const sum = levels ? sumNodeLevels(levels, node, exams) : null;
    return sum && levelTotal(sum) > 0 ? sum : null;
  }

  function examOf(node: TreeNode, data: ExamData): ExamNumbers | null {
    return nodeOpensExam(node) ? examNumbersFor(node, data, examDeckIds) : null;
  }

  function examTitle(exam: ExamNumbers): string {
    const ready = I18n.format(t.exam.readinessLabel, {
      percent: readinessPercent(exam.readiness),
      secure: exam.readiness.secure,
      correct: exam.readiness.correct,
      missed: exam.readiness.missed,
      untried: exam.readiness.untried,
    });
    const latest = exam.attempts[0];
    if (!latest) return `${ready}\n${t.exam.noAttempts}`;
    const last = I18n.format(latest.passed ? t.exam.lastPassed : t.exam.lastFailed, {
      score: `${Math.round(latest.scorePct)}%`,
      mark: exam.passMark,
    });
    return `${ready}\n${last}`;
  }

  $: filtering = filterText.trim().length > 0;
  // Leaving a search discards any transient folds made during it.
  $: if (!filtering && searchCollapsed.size) searchCollapsed = new Set();
  // While searching, results start fully expanded (empty transient set) and the
  // user can fold branches into searchCollapsed; otherwise use the persisted set.
  $: activeCollapsed = filtering ? searchCollapsed : collapsedIds;
  $: sortedFilteredTree = sortDeckTree(filterDeckTree(tree, filterText, countDecks), deckListSort);
  $: archivedNodes = sortedFilteredTree.archived.children;
  $: flattenedRows = flattenDeckTree(sortedFilteredTree, activeCollapsed);
  // Count matches from a fully-expanded flatten so folding all results during a
  // search doesn't falsely trigger the "no matches" empty state.
  $: matchingLeafCount = flattenDeckTree(sortedFilteredTree, new Set()).reduce(
    (n, r) => n + (r.node.kind === "leaf" ? 1 : 0),
    0,
  );

  // Order and settings for subtree study; each deck keeps its own daily limits.
  const syntheticProfile: DeckProfile = {
    ...DEFAULT_DECK_PROFILE,
    id: "profile_default",
    created: "",
    modified: "",
  };

  // A real backing group for a tag node, or a synthetic group over a folder's
  // descendant deck ids, so subtree actions can reuse the deck-group handlers.
  function groupForNode(node: TreeNode): DeckGroup {
    if (node.group) return node.group;
    // A package's folder studies each deck within its package's own limits.
    const packageRef = directoryPackageRefOfNode(node);
    const record = packageRef ? directoryRecords.find((candidate) => directoryRecordRef(candidate) === packageRef) : undefined;
    const packageGroup = record ? directoryPackageGroup(record, allDecks, node.id) : null;
    if (packageGroup) return packageGroup;
    return {
      type: "group",
      tag: node.id,
      name: node.name,
      deckIds: node.deckIds,
      profile: syntheticProfile,
      deckLimits: true,
      lastReviewed: null,
      created: "",
      modified: "",
    };
  }

  function handleRowStudy(node: TreeNode): void {
    if (node.kind === "section") {
      toggleCollapse(node.id);
      return;
    }
    if (node.kind === "folder") {
      onDeckGroupClick(groupForNode(node));
      return;
    }
    if (node.fileDeck) onDeckClick(node.fileDeck);
    else if (node.group) onDeckGroupClick(node.group);
    else if (node.customDeck) onCustomDeckClick(node.customDeck);
  }

  function handleRowConfig(node: TreeNode, event: Event): void {
    if (node.kind === "folder") {
      handleFolderConfigClick(node, event);
    } else if (node.fileDeck) {
      handleConfigClick(node.fileDeck, event);
    } else if (node.group) {
      handleGroupConfigClick(node.group, event);
    } else if (node.customDeck) {
      handleCustomDeckConfigClick(node.customDeck, event);
    }
  }

  // Row icon: a Lucide glyph for every row kind, as in the app.
  function rowIcon(node: TreeNode): string {
    if (node.kind === "section") {
      if (node.section === "tags") return "tag";
      if (node.section === "custom") return "layers";
      if (node.section === "pinned") return "pin";
      if (node.section === "directory") return "package";
      return "folder-tree";
    }
    if (node.kind === "folder") {
      if (directoryPackageRefOfNode(node)) return "package";
      return node.id.startsWith("tag:") ? "tag" : "folder";
    }
    if (node.group) return "tag";
    if (node.customDeck) return node.customDeck.deckType === "filter" ? "filter" : "layers";
    if (node.fileDeck) {
      if (isDirectoryDeckPath(node.fileDeck.filepath)) return "package";
      return node.fileDeck.filepath.endsWith(".canvas") ? "layout-dashboard" : "file-text";
    }
    return "file-text";
  }

  function sectionMeta(node: TreeNode): string {
    const count =
      node.section === "files"
        ? allDecks.filter((deck) => !deck.archivedAt && !isDirectoryDeckPath(deck.filepath)).length
        : node.section === "tags"
          ? deckGroups.length
          : node.section === "custom"
            ? customDeckGroups.length
            : node.children.length;
    return `(${count})`;
  }

  function nodeProfile(node: TreeNode): DeckProfile | null {
    return node.fileDeck?.profile ?? node.group?.profile ?? null;
  }

  /** A tag whose decks draw on one allowance, as its review counts them. */
  function sharesLimits(node: TreeNode): boolean {
    return !!node.group && !node.group.deckLimits && node.group.profile.groupDailyLimits === true;
  }

  function newTitle(node: TreeNode): string {
    const p = nodeProfile(node);
    if (p?.hasNewCardsLimitEnabled) {
      const key = sharesLimits(node)
        ? t.deckList.newCardsSharedTooltip
        : node.group
          ? t.deckList.newCardsGroupTooltip
          : t.deckList.newCardsLimitTooltip;
      return I18n.format(key, { count: node.newCount, limit: p.newCardsPerDay });
    }
    return I18n.format(t.deckList.newCardsDueTooltip, { count: node.newCount });
  }

  function dueTitle(node: TreeNode): string {
    const p = nodeProfile(node);
    if (p?.hasReviewCardsLimitEnabled) {
      const key = sharesLimits(node)
        ? t.deckList.reviewCardsSharedTooltip
        : node.group
          ? t.deckList.reviewCardsGroupTooltip
          : t.deckList.reviewCardsLimitTooltip;
      return I18n.format(key, { count: node.dueCount, limit: p.reviewCardsPerDay });
    }
    return I18n.format(t.deckList.reviewCardsDueTooltip, { count: node.dueCount });
  }

  function reviewLimited(node: TreeNode): boolean {
    return nodeProfile(node)?.hasReviewCardsLimitEnabled ?? false;
  }

  /** The count beside a row's name: a section's size, a tag's files, a deck's cards. */
  function rowMeta(node: TreeNode): string {
    if (node.kind === "section") return sectionMeta(node);
    if (node.id.startsWith("tag:")) return filesLabel(node.deckIds.length);
    if (node.customDeck) {
      return cardsLabel(
        node.customDeck.deckType === "filter"
          ? getDeckStats(node.customDeck.id).totalCount
          : node.customDeck.flashcardIds.length
      );
    }
    const packageRef = directoryPackageRefOfNode(node);
    if (packageRef) return sourceOf(directoryDeckId(packageRef));
    if (node.fileDeck) {
      const total = getDeckStats(node.fileDeck.id).totalCount;
      const cards = total > 0 ? cardsLabel(total) : "";
      // A package of one deck is that deck's row, so the row says where it came from.
      const single = isDirectoryDeckPath(node.fileDeck.filepath) && directoryDeckKeyFromPath(node.fileDeck.filepath) === "";
      const source = single ? sourceOf(directoryPackageIdFromPath(node.fileDeck.filepath) ?? "") : "";
      return [cards, source].filter((part) => part.length > 0).join(" · ");
    }
    return "";
  }

  // Where an installed package came from: decksmd.app, an Anki import, or nothing to say.
  function sourceOf(packageId: string): string {
    const record = directoryRecords.find((candidate) => candidate.id === packageId);
    return record ? directoryPackageSource(record) : "";
  }

  function ownPackage(packageId: string): DirectoryDeckRecord | undefined {
    return directoryRecords.find((candidate) => candidate.id === packageId && isOwnDirectoryPackage(candidate));
  }

  function rowTitle(node: TreeNode): string {
    if (node.kind === "section") return node.name;
    return node.kind === "leaf"
      ? I18n.format(t.deckList.clickToReview, { name: node.name })
      : I18n.format(t.deckList.reviewAllUnder, { name: node.name });
  }

  function studyLabel(node: TreeNode): string {
    const counts = [
      node.dueCount > 0 ? `${node.dueCount} ${t.dashboard.due}` : "",
      node.newCount > 0 ? `${node.newCount} ${t.dashboard.new}` : "",
    ].filter(Boolean);
    return `${t.deckList.review}: ${node.name}, ${counts.join(", ")}`;
  }

  /** Whether a row opens or closes its section's surface; section headings sit outside it. */
  function groupEdge(rows: FlatRow[], index: number): { first: boolean; last: boolean } {
    const row = rows[index];
    if (!row || row.node.kind === "section") return { first: false, last: false };
    const before = rows[index - 1];
    const after = rows[index + 1];
    return { first: !before || before.node.kind === "section", last: !after || after.node.kind === "section" };
  }

  function onRowKey(event: KeyboardEvent, node: TreeNode): void {
    if (event.target !== event.currentTarget || event.key !== "Enter") return;
    event.preventDefault();
    handleRowStudy(node);
  }

  export function updateDecks(newDecks: DeckWithProfile[]) {
    allDecks = newDecks;
    if (newDecks.some((deck) => isDirectoryDeckPath(deck.filepath))) {
      db.listDirectoryDecks()
        .then((records) => {
          directoryRecords = records;
          directoryTitles = new Map(records.map((record) => [directoryRecordRef(record), directoryPackageLabel(record)]));
        })
        .catch(console.error);
    }

    // Generate deck groups asynchronously — the tree re-derives when they land.
    tagGroupService
      .aggregateByTag(newDecks)
      .then((groups) => {
        deckGroups = groups;
      })
      .catch(console.error);
  }

  /** The dashboard header owns the filter box and pushes its text in. */
  export function setFilterText(text: string): void {
    filterText = text;
  }

  async function loadCustomDecks() {
    try {
      customDeckGroups = await customDeckService.getAllCustomDeckGroups();
      customDeckStats = await customDeckService.getAllCustomDeckStats();
    } catch (e) {
      console.error("Failed to load custom decks:", e);
    }
  }

  /**
   * Unified function to update all UI components in the DeckListPanel.
   * This consolidates all UI updates to prevent scattered update calls throughout the codebase.
   *
   * @param newDecks - Optional array of decks to update the deck list
   * @param newStats - Optional map of all deck stats to update all deck statistics
   * @param singleDeckId - Optional deck ID for updating a single deck's stats
   * @param singleDeckStats - Optional stats for a single deck (used with singleDeckId)
   *
   * Updates performed:
   * - Deck list (if newDecks provided)
   * - Deck statistics (if newStats or single deck stats provided)
   */
  export async function updateAll(
    newDecks?: DeckWithProfile[],
    newStats?: Map<string, DeckStats>,
    singleDeckId?: string,
    singleDeckStats?: DeckStats
  ) {
    if (newDecks) {
      updateDecks(newDecks);
    }
    if (newStats) {
      updateStats(newStats);
    }
    if (singleDeckId && singleDeckStats) {
      updateStatsById(singleDeckId, singleDeckStats);
      // single-deck update: skip the global dashboard recompute below
      if (!newDecks && !newStats) return;
    }
    await loadCustomDecks();
  }

  onMount(() => {
    void loadCustomDecks();
  });

  function handleGroupConfigClick(group: DeckGroup, event: Event) {
    event.stopPropagation();

    const groupId = generateDeckGroupId(group.tag);

    // If clicking the same cog, close the dropdown
    if (activeDropdown && activeDropdownDeckId === groupId) {
      closeActiveDropdown();
      return;
    }

    // Close any existing dropdown
    closeActiveDropdown();

    // Create dropdown menu
    const dropdown = activeDocument.createElement("div");
    dropdown.className = "decks-deck-config-dropdown";

    const browseOption = activeDocument.createElement("div");
    browseOption.className = "decks-dropdown-option";
    browseOption.textContent = t.deckList.browseAllCards;
    browseOption.onclick = () => {
      closeActiveDropdown();
      onBrowseDeckGroup(group);
    };

    // An exam group is taken as an exam, never reviewed or crammed.
    const groupExamEnabled = group.profile?.examEnabled === true || onlyExamDecks(group.deckIds);
    const cramOption = activeDocument.createElement("div");
    cramOption.className = "decks-dropdown-option";
    cramOption.textContent = t.deckList.cram;
    cramOption.onclick = () => {
      closeActiveDropdown();
      onCramDeckGroup?.(group);
    };
    if (!groupExamEnabled) {
      isCramResumableGroup?.(group).then((resumable) => {
        if (resumable) cramOption.textContent = t.deckList.resumeCram;
      });
    }

    const exportOption = activeDocument.createElement("div");
    exportOption.className = "decks-dropdown-option";
    exportOption.textContent = t.deckList.exportToAnki;
    exportOption.onclick = () => {
      closeActiveDropdown();
      openAnkiExportForGroup(group);
    };

    const configOption = activeDocument.createElement("div");
    configOption.className = "decks-dropdown-option";
    configOption.textContent = t.deckList.configureProfile;
    configOption.onclick = () => {
      closeActiveDropdown();
      const deckForGroup = allDecks.find((d) => group.deckIds.includes(d.id));
      if (deckForGroup) {
        openDeckConfigModal(deckForGroup);
      }
    };

    const pinOption = buildPinDropdownOption(groupId);

    const examOption = activeDocument.createElement("div");
    examOption.className = "decks-dropdown-option";
    examOption.textContent = t.exam.startExam;
    examOption.onclick = () => {
      closeActiveDropdown();
      onExamDeckGroup?.(group);
    };

    dropdown.appendChild(pinOption);
    if (groupExamEnabled && onExamDeckGroup) dropdown.appendChild(examOption);
    dropdown.appendChild(browseOption);
    dropdown.appendChild(buildDropdownOption(t.cardBrowser.showInBrowser, () => onShowCards(group.deckIds)));
    dropdown.appendChild(buildDropdownOption(t.deckList.statistics, () => openStatisticsModal(`tag:${group.tag}`)));
    appendAskOption(dropdown, `tag:${group.tag}`);
    if (onStudyWithOptions && !groupExamEnabled) {
      dropdown.appendChild(buildDropdownOption(t.sessionOptions.reviewWithOptions, () => onStudyWithOptions?.(group)));
    }
    if (!groupExamEnabled) {
      const name = group.tag.replace(/^#/, "").split("/").pop() ?? group.name;
      appendGoalOption(dropdown, { scope: `tag:${group.tag}`, name, deckIds: group.deckIds });
    }
    if (onCramDeckGroup && !groupExamEnabled) dropdown.appendChild(cramOption);
    dropdown.appendChild(exportOption);
    dropdown.appendChild(configOption);

    // Position dropdown with viewport bounds checking
    const button = event.target as HTMLElement;
    const rect = button.getBoundingClientRect();
    // Menus open in the window the button is in; a tab dragged out has its own.
    const hostWin = windowOf(button);
    dropdownWindow = hostWin;
    const viewportWidth = hostWin.innerWidth;
    const viewportHeight = hostWin.innerHeight;

    dropdown.addClass("decks-context-menu");

    // Temporarily append to measure dimensions
    hostWin.document.body.appendChild(dropdown);
    const dropdownRect = dropdown.getBoundingClientRect();

    // Calculate optimal position
    let top = rect.bottom + 5;
    let left = rect.left;

    // Adjust if dropdown would go below viewport
    if (top + dropdownRect.height > viewportHeight - 10) {
      top = rect.top - dropdownRect.height - 5;
    }

    // Adjust if dropdown would go right of viewport
    if (left + dropdownRect.width > viewportWidth - 10) {
      left = viewportWidth - dropdownRect.width - 10;
    }

    // Ensure it doesn't go above or left of viewport
    top = Math.max(10, top);
    left = Math.max(10, left);

    dropdown.setCssProps({
      top: `${top}px`,
      left: `${left}px`,
    });
    dropdown.removeClass("decks-context-menu");
    dropdown.addClass("decks-context-menu-visible");

    // Store active dropdown reference
    activeDropdown = dropdown;
    activeDropdownDeckId = groupId;

    // Store event listener functions for cleanup
    dropdownEventListeners.click = (e: Event) => {
      if (!dropdown.contains(e.target as Node)) {
        closeActiveDropdown();
      }
    };
    dropdownEventListeners.scroll = closeActiveDropdown;
    dropdownEventListeners.resize = closeActiveDropdown;

    // Add event listeners with slight delay to prevent immediate closure
    window.setTimeout(() => {
      if (dropdownEventListeners.click) {
        hostWin.document.addEventListener("click", dropdownEventListeners.click);
      }
      if (dropdownEventListeners.scroll) {
        hostWin.addEventListener("scroll", dropdownEventListeners.scroll, true);
      }
      if (dropdownEventListeners.resize) {
        hostWin.addEventListener("resize", dropdownEventListeners.resize);
      }
    }, 0);
  }

  function handleConfigClick(deck: DeckWithProfile, event: Event) {
    event.stopPropagation();

    // If clicking the same cog, close the dropdown
    if (activeDropdown && activeDropdownDeckId === deck.id) {
      closeActiveDropdown();
      return;
    }

    // Close any existing dropdown
    closeActiveDropdown();

    // Create dropdown menu
    const dropdown = activeDocument.createElement("div");
    dropdown.className = "decks-deck-config-dropdown";

    const browseOption = activeDocument.createElement("div");
    browseOption.className = "decks-dropdown-option";
    browseOption.textContent = t.deckList.browseAllCards;
    browseOption.onclick = () => {
      closeActiveDropdown();
      onBrowseDeck(deck);
    };

    // An exam deck is taken as an exam, never reviewed or crammed.
    const deckExamEnabled = deck.profile.examEnabled === true;
    const cramOption = activeDocument.createElement("div");
    cramOption.className = "decks-dropdown-option";
    cramOption.textContent = t.deckList.cram;
    cramOption.onclick = () => {
      closeActiveDropdown();
      onCramDeck?.(deck);
    };
    if (!deckExamEnabled) {
      isCramResumable?.(deck).then((resumable) => {
        if (resumable) cramOption.textContent = t.deckList.resumeCram;
      });
    }

    const openSourceOption = activeDocument.createElement("div");
    openSourceOption.className = "decks-dropdown-option";
    openSourceOption.textContent = t.deckList.openSourceFile;
    openSourceOption.onclick = () => {
      closeActiveDropdown();
      onOpenSource?.(deck);
    };

    const exportOption = activeDocument.createElement("div");
    exportOption.className = "decks-dropdown-option";
    exportOption.textContent = t.deckList.exportToAnki;
    exportOption.onclick = () => {
      closeActiveDropdown();
      openAnkiExport(deck);
    };

    const configOption = activeDocument.createElement("div");
    configOption.className = "decks-dropdown-option";
    configOption.textContent = t.deckList.configureProfile;
    configOption.onclick = () => {
      closeActiveDropdown();
      openDeckConfigModal(deck);
    };

    const resetOption = activeDocument.createElement("div");
    resetOption.className = "decks-dropdown-option decks-dropdown-option-danger";
    resetOption.textContent = t.deckList.resetProgress;
    resetOption.onclick = () => {
      closeActiveDropdown();
      openResetDeckModal(deck);
    };

    const pinOption = buildPinDropdownOption(deck.id);

    const examOption = activeDocument.createElement("div");
    examOption.className = "decks-dropdown-option";
    examOption.textContent = t.exam.startExam;
    examOption.onclick = () => {
      closeActiveDropdown();
      onExamDeck?.(deck);
    };

    dropdown.appendChild(pinOption);
    if (deckExamEnabled && onExamDeck) dropdown.appendChild(examOption);
    dropdown.appendChild(browseOption);
    dropdown.appendChild(buildDropdownOption(t.cardBrowser.showInBrowser, () => onShowCards([deck.id])));
    dropdown.appendChild(buildDropdownOption(t.deckList.statistics, () => openStatisticsModal(`deck:${deck.id}`)));
    if (onStudyWithOptions && !deckExamEnabled) {
      dropdown.appendChild(buildDropdownOption(t.sessionOptions.reviewWithOptions, () => onStudyWithOptions?.({ ...deck, type: "file" })));
    }
    if (!deckExamEnabled) appendGoalOption(dropdown, { scope: `deck:${deck.id}`, name: deck.name, deckIds: [deck.id] });
    if (onCramDeck && !deckExamEnabled) dropdown.appendChild(cramOption);
    // A directory deck has no note to open and is not the user's to re-export.
    const fromDirectory = isDirectoryDeckPath(deck.filepath);
    if (onOpenSource && !fromDirectory) dropdown.appendChild(openSourceOption);
    const openNoteAi = noteAi?.();
    if (openNoteAi && !fromDirectory && /\.(md|markdown)$/i.test(deck.filepath)) {
      const nb = t.modals.aiGenerator.notebook;
      const path = deck.filepath;
      dropdown.appendChild(buildDropdownOption(nb.entryMakeCards, () => openNoteAi(path, "cards")));
      dropdown.appendChild(buildDropdownOption(nb.entryFillGaps, () => openNoteAi(path, "gaps")));
      dropdown.appendChild(buildDropdownOption(nb.entryAsk, () => openNoteAi(path, "ask")));
    } else {
      appendAskOption(dropdown, `deck:${deck.id}`);
    }
    if (!fromDirectory) dropdown.appendChild(exportOption);
    dropdown.appendChild(configOption);
    dropdown.appendChild(buildDropdownOption(t.archive.archiveDeck, () => void setArchived(deck, true)));
    dropdown.appendChild(resetOption);
    // A deck of a larger package is removed with its package, from the package's folder.
    if (fromDirectory && directoryDeckKeyFromPath(deck.filepath) === "") {
      const packageId = directoryPackageIdFromPath(deck.filepath) ?? deck.id;
      if (onCopyLibraryDeck && ownPackage(packageId)) {
        dropdown.appendChild(buildDropdownOption(t.directory.copyToNotes, () => onCopyLibraryDeck?.(packageId, deck.name)));
      }
      const removeOption = activeDocument.createElement("div");
      removeOption.className = "decks-dropdown-option decks-dropdown-option-danger";
      removeOption.textContent = t.directory.removeAction;
      removeOption.onclick = () => {
        closeActiveDropdown();
        confirmRemoveDirectoryPackage(directoryPackageIdFromPath(deck.filepath) ?? deck.id, deck.name);
      };
      dropdown.appendChild(removeOption);
    }

    // Position dropdown with viewport bounds checking
    const button = event.target as HTMLElement;
    const rect = button.getBoundingClientRect();
    // Menus open in the window the button is in; a tab dragged out has its own.
    const hostWin = windowOf(button);
    dropdownWindow = hostWin;
    const viewportWidth = hostWin.innerWidth;
    const viewportHeight = hostWin.innerHeight;

    dropdown.addClass("decks-context-menu");

    // Temporarily append to measure dimensions
    hostWin.document.body.appendChild(dropdown);
    const dropdownRect = dropdown.getBoundingClientRect();

    // Calculate optimal position
    let top = rect.bottom + 5;
    let left = rect.left;

    // Adjust if dropdown would go below viewport
    if (top + dropdownRect.height > viewportHeight - 10) {
      top = rect.top - dropdownRect.height - 5;
    }

    // Adjust if dropdown would go right of viewport
    if (left + dropdownRect.width > viewportWidth - 10) {
      left = viewportWidth - dropdownRect.width - 10;
    }

    // Ensure it doesn't go above or left of viewport
    top = Math.max(10, top);
    left = Math.max(10, left);

    dropdown.setCssProps({
      top: `${top}px`,
      left: `${left}px`,
    });
    dropdown.removeClass("decks-context-menu");
    dropdown.addClass("decks-context-menu-visible");

    // Store active dropdown reference
    activeDropdown = dropdown;
    activeDropdownDeckId = deck.id;

    // Store event listener functions for cleanup
    dropdownEventListeners.click = (e: Event) => {
      if (!dropdown.contains(e.target as Node)) {
        closeActiveDropdown();
      }
    };
    dropdownEventListeners.scroll = closeActiveDropdown;
    dropdownEventListeners.resize = closeActiveDropdown;

    // Add event listeners with slight delay to prevent immediate closure
    window.setTimeout(() => {
      if (dropdownEventListeners.click) {
        hostWin.document.addEventListener("click", dropdownEventListeners.click);
      }
      if (dropdownEventListeners.scroll) {
        hostWin.addEventListener("scroll", dropdownEventListeners.scroll, true);
      }
      if (dropdownEventListeners.resize) {
        hostWin.addEventListener("resize", dropdownEventListeners.resize);
      }
    }, 0);
  }

  function handleCustomDeckConfigClick(customDeck: CustomDeckGroup, event: Event) {
    event.stopPropagation();

    if (activeDropdown && activeDropdownDeckId === customDeck.id) {
      closeActiveDropdown();
      return;
    }

    closeActiveDropdown();

    const dropdown = activeDocument.createElement("div");
    dropdown.className = "decks-deck-config-dropdown";

    const browseOption = activeDocument.createElement("div");
    browseOption.className = "decks-dropdown-option";
    browseOption.textContent = t.deckList.browseAllCards;
    browseOption.onclick = () => {
      closeActiveDropdown();
      onBrowseCustomDeck(customDeck);
    };

    const cramOption = activeDocument.createElement("div");
    cramOption.className = "decks-dropdown-option";
    cramOption.textContent = t.deckList.cram;
    cramOption.onclick = () => {
      closeActiveDropdown();
      onCramCustomDeck?.(customDeck);
    };
    isCramResumableCustom?.(customDeck).then((resumable) => {
      if (resumable) cramOption.textContent = t.deckList.resumeCram;
    });

    const exportOption = activeDocument.createElement("div");
    exportOption.className = "decks-dropdown-option";
    exportOption.textContent = t.deckList.exportToAnki;
    exportOption.onclick = () => {
      closeActiveDropdown();
      openAnkiExportForCustomDeck(customDeck);
    };

    const renameOption = activeDocument.createElement("div");
    renameOption.className = "decks-dropdown-option";
    renameOption.textContent = t.deckList.rename;
    renameOption.onclick = () => {
      closeActiveDropdown();
      renameCustomDeck(customDeck);
    };

    const resetOption = activeDocument.createElement("div");
    resetOption.className = "decks-dropdown-option decks-dropdown-option-danger";
    resetOption.textContent = t.deckList.resetProgress;
    resetOption.onclick = () => {
      closeActiveDropdown();
      resetCustomDeckProgress(customDeck);
    };

    const deleteOption = activeDocument.createElement("div");
    deleteOption.className = "decks-dropdown-option decks-dropdown-option-danger";
    deleteOption.textContent = t.deckList.delete;
    deleteOption.onclick = () => {
      closeActiveDropdown();
      deleteCustomDeck(customDeck);
    };

    const editOption = activeDocument.createElement("div");
    editOption.className = "decks-dropdown-option";
    editOption.textContent = customDeck.deckType === "filter" ? t.deckList.editFilter : t.deckList.editCards;
    editOption.onclick = () => {
      closeActiveDropdown();
      onEditCustomDeck(customDeck);
    };

    const pinOption = buildPinDropdownOption(customDeck.id);

    const examOption = activeDocument.createElement("div");
    examOption.className = "decks-dropdown-option";
    examOption.textContent = t.exam.startExam;
    examOption.onclick = () => {
      closeActiveDropdown();
      onExamCustomDeck?.(customDeck);
    };

    dropdown.appendChild(pinOption);
    if (examCapable && onExamCustomDeck) dropdown.appendChild(examOption);
    dropdown.appendChild(browseOption);
    dropdown.appendChild(buildDropdownOption(t.cardBrowser.showInBrowser, () => onShowCustomDeckCards(customDeck)));
    dropdown.appendChild(buildDropdownOption(t.deckList.statistics, () => openStatisticsModal(`custom:${customDeck.id}`)));
    appendAskOption(dropdown, `custom:${customDeck.id}`);
    if (onCramCustomDeck) dropdown.appendChild(cramOption);
    dropdown.appendChild(editOption);
    dropdown.appendChild(exportOption);
    dropdown.appendChild(renameOption);
    dropdown.appendChild(resetOption);
    dropdown.appendChild(deleteOption);

    const button = event.target as HTMLElement;
    const rect = button.getBoundingClientRect();
    // Menus open in the window the button is in; a tab dragged out has its own.
    const hostWin = windowOf(button);
    dropdownWindow = hostWin;
    const viewportWidth = hostWin.innerWidth;
    const viewportHeight = hostWin.innerHeight;

    dropdown.addClass("decks-context-menu");

    hostWin.document.body.appendChild(dropdown);
    const dropdownRect = dropdown.getBoundingClientRect();

    let top = rect.bottom + 5;
    let left = rect.left;

    if (top + dropdownRect.height > viewportHeight - 10) {
      top = rect.top - dropdownRect.height - 5;
    }
    if (left + dropdownRect.width > viewportWidth - 10) {
      left = viewportWidth - dropdownRect.width - 10;
    }

    top = Math.max(10, top);
    left = Math.max(10, left);

    dropdown.setCssProps({
      top: `${top}px`,
      left: `${left}px`,
    });
    dropdown.removeClass("decks-context-menu");
    dropdown.addClass("decks-context-menu-visible");

    activeDropdown = dropdown;
    activeDropdownDeckId = customDeck.id;

    dropdownEventListeners.click = (e: Event) => {
      if (!dropdown.contains(e.target as Node)) {
        closeActiveDropdown();
      }
    };
    dropdownEventListeners.scroll = closeActiveDropdown;
    dropdownEventListeners.resize = closeActiveDropdown;

    window.setTimeout(() => {
      if (dropdownEventListeners.click) {
        hostWin.document.addEventListener("click", dropdownEventListeners.click);
      }
      if (dropdownEventListeners.scroll) {
        hostWin.addEventListener("scroll", dropdownEventListeners.scroll, true);
      }
      if (dropdownEventListeners.resize) {
        hostWin.addEventListener("resize", dropdownEventListeners.resize);
      }
    }, 0);
  }

  function renameCustomDeck(customDeck: CustomDeckGroup) {
    const existingNames = customDeckGroups
      .map((g) => g.name)
      .filter((n) => n !== customDeck.name);
    new RenameCustomDeckModal(app, customDeck.name, existingNames, (newName) => {
      customDeckService
        .renameCustomDeck(customDeck.id, newName)
        .then(() => loadCustomDecks())
        .catch((e) => console.error("Failed to rename custom deck:", e));
    }).open();
  }

  function deleteCustomDeck(customDeck: CustomDeckGroup) {
    new ConfirmModal(app, {
      title: t.deckList.deleteCustomDeckTitle,
      message: I18n.format(t.deckList.deleteCustomDeckMessage, { name: customDeck.name }),
      confirmText: t.deckList.confirmDelete,
      isDanger: true,
      onConfirm: () => {
        customDeckService
          .deleteCustomDeck(customDeck.id)
          .then(() => loadCustomDecks())
          .catch((e) => console.error("Failed to delete custom deck:", e));
      },
    }).open();
  }

  function openAnkiExportForCustomDeck(customDeck: CustomDeckGroup) {
    if (!app) {
      console.warn("Plugin not available for Anki export");
      return;
    }

    db.getFlashcardsForCustomDeck(customDeck.id)
      .then((cards) => {
        if (cards.length === 0) {
          new Notice(I18n.format(t.notices.noCardsFoundInGroup, { name: customDeck.name }));
          return;
        }

        const deckIds = [...new Set(cards.map((c) => c.deckId))];
        db.getDeckById(deckIds[0])
          .then((firstDeck) => {
            if (!firstDeck) {
              console.error("Cannot export: no source deck found");
              return;
            }

            const virtualDeck = {
              ...firstDeck,
              id: customDeck.id,
              name: customDeck.name,
              tag: `[Custom: ${customDeck.name}]`,
              filepath: `[Custom: ${customDeck.name}]`,
            };

            onExportAnki(virtualDeck, deckIds, { kind: "custom", id: customDeck.id });
          })
          .catch((e) => console.error("Error opening Anki export:", e));
      })
      .catch((e) => console.error("Error loading custom deck cards:", e));
  }

  function resetCustomDeckProgress(customDeck: CustomDeckGroup) {
    new ConfirmModal(app, {
      title: t.deckList.resetCustomDeckTitle,
      message: I18n.format(t.deckList.resetCustomDeckProgress, { name: customDeck.name }),
      confirmText: t.deckList.resetProgress,
      isDanger: true,
      onConfirm: () => {
        db.resetCustomDeckProgress(customDeck.id)
          .then(() => db.save())
          .then(() => {
            new Notice(I18n.format(t.deckList.progressResetFor, { name: customDeck.name }));
            return loadCustomDecks();
          })
          .catch((e) => {
            console.error("Failed to reset custom deck progress:", e);
            new Notice(t.deckList.resetCustomDeckFailed);
          });
      },
    }).open();
  }

  // Measure, position (with viewport-bounds flipping), show and activate a
  // freshly-built dropdown near `button`. Shared by the folder menu.
  function positionAndActivateDropdown(
    dropdown: HTMLElement,
    button: HTMLElement,
    activeId: string,
  ) {
    const rect = button.getBoundingClientRect();
    // Menus open in the window the button is in; a tab dragged out has its own.
    const hostWin = windowOf(button);
    dropdownWindow = hostWin;
    const viewportWidth = hostWin.innerWidth;
    const viewportHeight = hostWin.innerHeight;

    dropdown.addClass("decks-context-menu");
    hostWin.document.body.appendChild(dropdown);
    const dropdownRect = dropdown.getBoundingClientRect();

    let top = rect.bottom + 5;
    let left = rect.left;
    if (top + dropdownRect.height > viewportHeight - 10) {
      top = rect.top - dropdownRect.height - 5;
    }
    if (left + dropdownRect.width > viewportWidth - 10) {
      left = viewportWidth - dropdownRect.width - 10;
    }
    top = Math.max(10, top);
    left = Math.max(10, left);

    dropdown.setCssProps({ top: `${top}px`, left: `${left}px` });
    dropdown.removeClass("decks-context-menu");
    dropdown.addClass("decks-context-menu-visible");

    activeDropdown = dropdown;
    activeDropdownDeckId = activeId;

    dropdownEventListeners.click = (e: Event) => {
      if (!dropdown.contains(e.target as Node)) closeActiveDropdown();
    };
    dropdownEventListeners.scroll = closeActiveDropdown;
    dropdownEventListeners.resize = closeActiveDropdown;
    window.setTimeout(() => {
      if (dropdownEventListeners.click) {
        hostWin.document.addEventListener("click", dropdownEventListeners.click);
      }
      if (dropdownEventListeners.scroll) {
        hostWin.addEventListener("scroll", dropdownEventListeners.scroll, true);
      }
      if (dropdownEventListeners.resize) {
        hostWin.addEventListener("resize", dropdownEventListeners.resize);
      }
    }, 0);
  }

  /** Archives a deck or brings it back, with a notice that can undo it. */
  async function setArchived(deck: DeckWithProfile, archived: boolean, undoing = false): Promise<void> {
    try {
      await db.setDeckArchived(deck.id, archived);
      await db.save();
      if (!undoing) noticeArchived(deck, archived);
      await onRefresh();
    } catch (error) {
      console.error("Could not change the archive:", error);
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  function noticeArchived(deck: DeckWithProfile, archived: boolean): void {
    const text = I18n.format(archived ? t.archive.archivedToast : t.archive.unarchivedToast, { name: deck.name });
    const content = activeDocument.createDocumentFragment();
    content.createSpan({ text });
    const undo = content.createEl("button", { cls: "decks-notice-undo", text: t.archive.undo });
    undo.addEventListener("click", () => {
      notice.hide();
      void setArchived(deck, !archived, true);
    });
    const notice = new Notice(content, ARCHIVE_NOTICE_MS);
  }

  function openArchivedMenu(node: TreeNode, event: Event): void {
    event.stopPropagation();
    const deck = node.fileDeck;
    if (!deck) return;
    const reopened = activeDropdown && activeDropdownDeckId === node.id;
    closeActiveDropdown();
    if (reopened) return;
    const dropdown = activeDocument.createElement("div");
    dropdown.className = "decks-deck-config-dropdown";
    dropdown.appendChild(buildDropdownOption(t.archive.unarchiveDeck, () => void setArchived(deck, false)));
    dropdown.appendChild(buildDropdownOption(t.deckList.browse, () => onBrowseDeck(deck)));
    dropdown.appendChild(buildDropdownOption(t.cardBrowser.showInBrowser, () => onShowCards([deck.id])));
    dropdown.appendChild(buildDropdownOption(t.archive.openStatistics, () => openStatisticsModal(`deck:${deck.id}`)));
    positionAndActivateDropdown(dropdown, event.target as HTMLElement, node.id);
  }

  function archivedOn(node: TreeNode): string {
    const at = node.fileDeck?.archivedAt;
    if (!at) return "";
    const date = new Date(at);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return I18n.format(t.archive.archivedOn, {
      date: date.toLocaleDateString(I18n.code, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }),
    });
  }

  /** True when every deck listed is an exam deck, which has nothing to cram. */
  function onlyExamDecks(deckIds: readonly string[]): boolean {
    return deckIds.length > 0 && deckIds.every((id) => examDeckIds.has(id));
  }

  function buildDropdownOption(label: string, onClick: () => void): HTMLDivElement {
    const option = activeDocument.createElement("div");
    option.className = "decks-dropdown-option";
    option.textContent = label;
    option.onclick = () => {
      closeActiveDropdown();
      onClick();
    };
    return option;
  }

  /** "Ask about these cards", for whatever has no note of its own to ask about. */
  function appendAskOption(dropdown: HTMLElement, scope: string): void {
    const ask = deckAi?.();
    if (ask) dropdown.appendChild(buildDropdownOption(t.modals.aiGenerator.notebook.entryAskCards, () => ask(scope)));
  }

  function appendGoalOption(dropdown: HTMLElement, target: GoalScope): void {
    if (!onGoal) return;
    dropdown.appendChild(buildDropdownOption(hasGoal(target.scope) ? t.goals.edit : t.goals.row, () => onGoal?.(target)));
  }

  // Options menu for a folder / tag-folder node: subtree actions over a real
  // (backed tag) or synthetic (folder) deck group.
  function handleFolderConfigClick(node: TreeNode, event: Event) {
    event.stopPropagation();

    if (activeDropdown && activeDropdownDeckId === node.id) {
      closeActiveDropdown();
      return;
    }
    closeActiveDropdown();

    const group = groupForNode(node);
    const dropdown = activeDocument.createElement("div");
    dropdown.className = "decks-deck-config-dropdown";

    dropdown.appendChild(
      buildDropdownOption(t.deckList.studyAll, () => onDeckGroupClick(group)),
    );
    dropdown.appendChild(
      buildDropdownOption(t.deckList.browseAllCards, () => onBrowseDeckGroup(group)),
    );
    dropdown.appendChild(buildDropdownOption(t.cardBrowser.showInBrowser, () => onShowCards(node.deckIds)));
    const statsScope = scopeOfTreeNode(node);
    if (statsScope) {
      dropdown.appendChild(buildDropdownOption(t.deckList.statistics, () => openStatisticsModal(statsScope)));
      if (node.kind !== "section") appendAskOption(dropdown, statsScope);
    }
    if (onStudyWithOptions && !onlyExamDecks(node.deckIds)) {
      dropdown.appendChild(buildDropdownOption(t.sessionOptions.reviewWithOptions, () => onStudyWithOptions?.(group)));
    }
    const goalScope = goalScopeOf(node);
    if (goalScope && !onlyExamDecks(node.deckIds)) appendGoalOption(dropdown, { scope: goalScope, name: node.name, deckIds: node.deckIds });
    if (onCramDeckGroup && !onlyExamDecks(node.deckIds)) {
      const cramOption = buildDropdownOption(t.deckList.cram, () =>
        onCramDeckGroup?.(group),
      );
      isCramResumableGroup?.(group).then((resumable) => {
        if (resumable) cramOption.textContent = t.deckList.resumeCram;
      });
      dropdown.appendChild(cramOption);
    }
    dropdown.appendChild(
      buildDropdownOption(t.deckList.exportToAnki, () => openAnkiExportForGroup(group)),
    );
    // An installed package: its exam decks can be taken together, and it is removed as a whole.
    const packageRef = directoryPackageRefOfNode(node);
    if (packageRef) {
      const hasExam = allDecks.some((deck) => node.deckIds.includes(deck.id) && deck.profile.examEnabled === true);
      if (hasExam && onExamDeckGroup) {
        // The exam starts from the package's own exam settings, as on the website.
        const examDeckId = packageExamDeckId(directoryRecords, packageRef);
        const examProfile = allDecks.find((deck) => deck.id === examDeckId)?.profile;
        const examGroup = examProfile ? { ...group, profile: examProfile } : group;
        dropdown.appendChild(buildDropdownOption(t.exam.startExam, () => onExamDeckGroup?.(examGroup)));
      }
      if (onCopyLibraryDeck && ownPackage(directoryDeckId(packageRef))) {
        dropdown.appendChild(
          buildDropdownOption(t.directory.copyToNotes, () => onCopyLibraryDeck?.(directoryDeckId(packageRef), node.name)),
        );
      }
      const removeOption = buildDropdownOption(t.directory.removeAction, () =>
        confirmRemoveDirectoryPackage(directoryDeckId(packageRef), node.name),
      );
      removeOption.addClass("decks-dropdown-option-danger");
      dropdown.appendChild(removeOption);
    }
    // Pin only applies to a real tag group — a folder id isn't in the pin space.
    if (node.group) {
      dropdown.appendChild(buildPinDropdownOption(generateDeckGroupId(node.group.tag)));
    }

    positionAndActivateDropdown(dropdown, event.target as HTMLElement, node.id);
  }

  function closeActiveDropdown() {
    if (activeDropdown) {
      activeDropdown.remove();
      activeDropdown = null;
      activeDropdownDeckId = null;

      // Clean up all event listeners
      if (dropdownEventListeners.click) {
        dropdownWindow.document.removeEventListener("click", dropdownEventListeners.click);
      }
      if (dropdownEventListeners.scroll) {
        dropdownWindow.removeEventListener(
          "scroll",
          dropdownEventListeners.scroll,
          true
        );
      }
      if (dropdownEventListeners.resize) {
        dropdownWindow.removeEventListener("resize", dropdownEventListeners.resize);
      }

      // Clear stored references
      dropdownEventListeners = {};
    }
  }

  onDestroy(() => {
    closeActiveDropdown();
  });

  function openAnkiExport(deck: DeckWithProfile) {
    if (!app) {
      console.warn("Plugin not available for Anki export");
      return;
    }
    onExportAnki(deck, undefined, { kind: "deck", id: deck.id });
  }

  function confirmRemoveDirectoryPackage(packageId: string, title: string) {
    new ConfirmModal(app, {
      title: t.directory.removeTitle,
      // An own package exists nowhere else, so it can't be added back.
      message: I18n.format(ownPackage(packageId) ? t.directory.removeOwnMessage : t.directory.removeMessage, { title }),
      confirmText: t.directory.removeButton,
      isDanger: true,
      onConfirm: () => {
        void db
          .removeDirectoryDeck(packageId)
          .then(async () => {
            new Notice(I18n.format(t.directory.removed, { title }));
            await onRefresh();
          })
          .catch((error: Error) => new Notice(I18n.format(t.directory.failed, { error: error.message })));
      },
    }).open();
  }

  function openResetDeckModal(deck: DeckWithProfile) {
    if (!app) {
      console.warn("Plugin not available for deck reset");
      return;
    }
    const modal = new DeckResetModal(app, deck, db, onRefresh);
    modal.open();
  }

  async function openAnkiExportForGroup(group: DeckGroup) {
    if (!app) {
      console.warn("Plugin not available for Anki export");
      return;
    }

    // A group exports as one virtual deck, named after the group, over all its decks' cards.
    try {
      const firstDeck = await db.getDeckById(group.deckIds[0]);
      if (!firstDeck) {
        console.error("Cannot export: no decks found in group");
        return;
      }

      // Create a virtual deck object for the export modal
      const virtualDeck = {
        ...firstDeck,
        id: generateDeckGroupId(group.tag),
        name: group.name,
        tag: group.tag,
        // Store the deck IDs in a way the export modal can access them
        filepath: `[Tag Group: ${group.tag}]`,
      };

      onExportAnki(virtualDeck, group.deckIds, { kind: "group", id: group.tag });
    } catch (error) {
      console.error("Error opening Anki export for group:", error);
    }
  }

</script>

<div class="decks-deck-list-panel">
  <div class="decks-deck-content">
    {#if allDecks.length === 0 && customDeckGroups.length === 0}
      <div class="decks-empty-state">
        <p>{t.deckList.emptyNoDecks}</p>
        <p class="decks-help-text">
          {I18n.format(t.deckList.tagYourNotes, { tag: deckTag })}
        </p>
      </div>
    {:else if filtering && matchingLeafCount === 0 && archivedNodes.length === 0}
      <div class="decks-empty-state">
        <p>{t.deckList.emptyNoFilterMatch}</p>
        <p class="decks-help-text">{t.deckList.emptyFilterHint}</p>
      </div>
    {:else}
      <div
        class="decks-deck-rows"
        class:decks-rows-narrow={rowsWidth > 0 && rowsWidth < 430}
        bind:clientWidth={rowsWidth}
      >
        {#each flattenedRows as row, index (row.node.id)}
          {@const node = row.node}
          {@const icon = rowIcon(node)}
          {@const edge = groupEdge(flattenedRows, index)}
          {@const exam = examOf(node, examData)}
          {@const meta = rowMeta(node)}
          {@const mastery = exam || node.kind === "section" ? null : masteryOf(node, deckLevels, examDeckIds)}
          <div
            class="decks-deck-row decks-tree-row-{node.kind}"
            class:decks-row-grouped={node.kind !== "section"}
            class:decks-row-first={edge.first}
            class:decks-row-last={edge.last}
            class:decks-deck-row-selected={selectable && node.id === selectedNodeId}
            role="button"
            tabindex="0"
            title={rowTitle(node)}
            on:click={() => handleRowPrimary(node)}
            on:dblclick={() => selectable && node.kind !== "section" && handleRowStudy(node)}
            on:keydown={(e) => onRowKey(e, node)}
            in:fade|global={{ duration: 120 }}
          >
            <div class="decks-col-deck">
              <span class="decks-tree-indent" style="--decks-indent: {Math.max(0, node.depth - 1) * 16}px;"></span>
              <span class="decks-tree-chevron-slot">
                {#if node.kind !== "leaf"}
                  <button
                    type="button"
                    class="decks-tree-chevron"
                    class:decks-tree-chevron-open={row.expanded}
                    on:click|stopPropagation={() => toggleCollapse(node.id)}
                    aria-label={row.expanded ? t.deckList.collapse : t.deckList.expand}
                    aria-expanded={row.expanded}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                  </button>
                {/if}
              </span>
              <span class="decks-tree-icon-slot">
                <span class="decks-tree-folder-icon" use:pinIconAction={icon}></span>
              </span>
              <span class="decks-row-label">
                <span class="decks-deck-name-text">{node.name}</span>
                {#if meta}
                  <span class="decks-row-meta">{meta}</span>
                {/if}
              </span>
              {#if node.kind === "section" && node.section === "custom"}
                <DocInfoButton path="organizing/custom-decks" />
              {/if}
              {#if node.pinned && node.kind !== "section"}
                <span class="decks-pin-indicator" use:pinIconAction={"pin"} title={t.deckList.pinned}></span>
              {/if}
            </div>
            {#if node.kind !== "section"}
              <div class="decks-row-end">
                {#if exam}
                  <button
                    type="button"
                    class="decks-study-pill decks-study-pill-exam"
                    title={examTitle(exam)}
                    aria-label={`${t.exam.startExam}: ${node.name}`}
                    on:click|stopPropagation={() => handleRowStudy(node)}
                  >
                    <span class="decks-study-play"><svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v16l14-8z"></path></svg></span>
                    <svg class="decks-exam-ring" width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
                      <circle class="decks-exam-ring-track" cx="7" cy="7" r="5.5" fill="none" stroke-width="2.5"></circle>
                      <circle
                        class="decks-exam-ring-fill"
                        cx="7"
                        cy="7"
                        r="5.5"
                        fill="none"
                        stroke-width="2.5"
                        stroke-dasharray="{(readinessPercent(exam.readiness) / 100) * 34.56} 34.56"
                        transform="rotate(-90 7 7)"
                      ></circle>
                    </svg>
                    <span>{readinessPercent(exam.readiness)}%</span>
                    {#if exam.attempts[0]}
                      <span
                        class="decks-exam-last"
                        class:decks-exam-failed={!exam.attempts[0].passed}
                      >· {Math.round(exam.attempts[0].scorePct)}% {exam.attempts[0].passed ? "✓" : "✗"}</span>
                    {/if}
                  </button>
                {/if}
                {#if !exam && node.dueCount + node.newCount > 0}
                  {@const late = lateOf(node, lateById)}
                  {#if node.hasLimit}
                    <span class="decks-limit-indicator" title={newTitle(node)}>⚠</span>
                  {/if}
                  {#if reviewLimited(node)}
                    <span class="decks-limit-indicator" title={dueTitle(node)}>📅</span>
                  {/if}
                  <button
                    type="button"
                    class="decks-study-pill"
                    class:updating={isUpdatingStats}
                    title={late > 0
                      ? `${dueTitle(node)}\n${I18n.format(t.dashboard.lateTooltip, { count: late })}\n${newTitle(node)}`
                      : `${dueTitle(node)}\n${newTitle(node)}`}
                    aria-label={late > 0 ? `${studyLabel(node)}, ${I18n.format(t.dashboard.lateTooltip, { count: late })}` : studyLabel(node)}
                    on:click|stopPropagation={() => handleRowStudy(node)}
                  >
                    <span class="decks-study-play"><svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v16l14-8z"></path></svg></span>
                    {#if node.dueCount > 0}<b class="decks-count-due" class:decks-count-late={late > 0}
                        >{#if late > 0}<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>{/if}{node.dueCount}</b
                      >{/if}
                    {#if node.dueCount > 0 && node.newCount > 0}<span class="decks-study-dot">·</span>{/if}
                    {#if node.newCount > 0}<b class="decks-count-new">{node.newCount}</b>{/if}
                  </button>
                {/if}
                {#if mastery}
                  <MasteryRing levels={mastery} />
                {/if}
                <button
                  type="button"
                  class="clickable-icon decks-row-action"
                  on:click|stopPropagation={(e) => handleRowConfig(node, e)}
                  title={t.deckList.optionsDeck}
                  aria-label={I18n.format(t.deckList.optionsForItem, { name: node.name })}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="19" r="1"></circle></svg>
                </button>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    {#if archivedNodes.length > 0}
      <div class="decks-archived">
        <button
          type="button"
          class="decks-archived-head"
          aria-expanded={archivedOpen || filtering}
          on:click={() => (archivedOpen = !archivedOpen)}
        >
          <span class="decks-archived-chevron" class:decks-archived-chevron-open={archivedOpen || filtering}>
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </span>
          <span class="decks-tree-folder-icon" use:pinIconAction={"archive"}></span>
          <span>{t.archive.section}</span>
          <span class="decks-archived-count">{archivedNodes.length}</span>
        </button>
        {#if archivedOpen || filtering}
          <div class="decks-archived-rows">
            {#each archivedNodes as node (node.id)}
              <div class="decks-archived-row">
                <span class="decks-tree-folder-icon" use:pinIconAction={rowIcon(node)}></span>
                <span class="decks-deck-name-text">{node.name}</span>
                <span class="decks-row-meta decks-archived-date">{archivedOn(node)}</span>
                <button
                  type="button"
                  class="clickable-icon decks-row-action"
                  on:click={(e) => openArchivedMenu(node, e)}
                  title={t.deckList.optionsDeck}
                  aria-label={I18n.format(t.deckList.optionsForItem, { name: node.name })}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="19" r="1"></circle></svg>
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

  </div>
</div>

<style>
  /* ── Layout ── */
  .decks-deck-list-panel {
    width: 100%;
    height: 100%;
    max-height: 100vh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: var(--background-primary);
    color: var(--text-normal);
    touch-action: manipulation;
    user-select: none;
    overflow: hidden;
    padding-bottom: var(--size-4-3);
    -webkit-tap-highlight-color: transparent;
  }

  .decks-deck-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-height: 0;
  }

  /* Flat interaction — no focus ring and no press "bounce" on any panel button
     or the deck-name link (a role=button span). */
  .decks-deck-list-panel button:focus,
  .decks-deck-list-panel button:focus-visible,
  .decks-deck-list-panel .clickable-icon:focus,
  .decks-deck-list-panel .clickable-icon:focus-visible,
  .decks-deck-list-panel .decks-deck-row:focus:not(:focus-visible) {
    outline: none;
    box-shadow: none;
  }

  .decks-deck-list-panel button:not(.decks-tree-chevron):active,
  .decks-deck-list-panel .clickable-icon:active,
  .decks-deck-list-panel .decks-deck-row:active {
    transform: none;
  }

  /* ── Deck rows ── */
  .decks-deck-rows {
    display: flex;
    flex-direction: column;
    padding: 0 var(--size-4-3);
  }

  /* The name gives way to the counts, never the other way round. */
  .decks-deck-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: var(--size-4-2);
    align-items: center;
    min-height: 34px;
    padding: 0 var(--size-4-1);
    color: var(--text-normal);
    cursor: pointer;
  }

  /* Each section's rows share one surface: side borders on every row, the ends rounded. */
  .decks-row-grouped {
    padding-inline: var(--size-4-2) var(--size-4-1);
    border: 1px solid var(--background-modifier-border);
    border-block-width: 0;
    background: var(--background-secondary);
  }

  .decks-row-first {
    border-top-width: 1px;
    border-start-start-radius: var(--radius-l);
    border-start-end-radius: var(--radius-l);
  }

  .decks-row-last {
    border-bottom-width: 1px;
    border-end-start-radius: var(--radius-l);
    border-end-end-radius: var(--radius-l);
  }

  .decks-row-grouped:hover {
    background: linear-gradient(var(--background-modifier-hover), var(--background-modifier-hover)), var(--background-secondary);
  }

  .decks-deck-row-selected,
  .decks-deck-row-selected:hover {
    background: linear-gradient(hsla(var(--interactive-accent-hsl), 0.15), hsla(var(--interactive-accent-hsl), 0.15)), var(--background-secondary);
  }

  /* A section is a heading over its surface, low in its row so the gap falls above it. */
  .decks-tree-row-section {
    align-items: end;
    min-height: 38px;
    padding-bottom: var(--size-4-1);
    font-size: var(--font-ui-smaller);
    font-weight: var(--font-semibold);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-faint);
  }

  .decks-tree-row-section:first-child {
    min-height: 28px;
  }

  .decks-col-deck {
    display: flex;
    align-items: center;
    min-width: 0;
    font-size: var(--font-ui-small);
  }

  .decks-tree-row-section .decks-col-deck {
    font-size: inherit;
  }

  .decks-row-label {
    display: flex;
    align-items: baseline;
    gap: 5px;
    min-width: 0;
  }

  .decks-deck-name-text {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-tree-row-folder .decks-deck-name-text {
    font-weight: var(--font-medium);
  }

  .decks-row-meta {
    flex: none;
    font-size: var(--font-ui-smaller);
    color: var(--text-faint);
    white-space: nowrap;
  }

  /* A narrow list can't carry a deck's card count without eating its name; branch counts stay. */
  .decks-rows-narrow .decks-tree-row-leaf .decks-row-meta {
    display: none;
  }

  .decks-row-end {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--size-4-1);
    white-space: nowrap;
  }

  /* The study button carries the counts: the play mark in the accent, each number in its colour. */
  .decks-study-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    min-width: 0;
    padding: 0 var(--size-4-2) 0 var(--size-2-3);
    border: 0;
    border-radius: 999px;
    box-shadow: none;
    background: var(--background-modifier-hover);
    color: var(--text-faint);
    font-size: var(--font-ui-smaller);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }

  .decks-study-pill:hover {
    background: var(--background-modifier-active-hover);
  }

  .decks-study-pill.updating {
    opacity: 0.5;
  }

  .decks-study-pill b {
    font-weight: var(--font-bold);
  }

  .decks-study-play {
    display: flex;
    color: var(--interactive-accent);
  }

  .decks-study-pill-exam {
    background: hsla(var(--interactive-accent-hsl), 0.15);
    color: var(--text-accent);
  }

  .decks-count-due {
    color: var(--color-green);
  }

  /* A due count that holds late cards: red, with a clock. */
  .decks-count-late {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--color-red);
  }

  .decks-count-new {
    color: var(--color-blue);
  }

  .decks-exam-ring {
    flex: none;
  }

  .decks-exam-ring-track {
    stroke: var(--background-modifier-border-hover);
  }

  .decks-exam-ring-fill {
    stroke: var(--color-green);
  }

  .decks-exam-last {
    color: var(--color-green);
  }

  .decks-exam-last.decks-exam-failed {
    color: var(--color-red);
  }

  .decks-limit-indicator {
    font-size: 9px;
    opacity: 0.6;
  }

  /* ── Row action (gear) — hidden until hover ── */
  .decks-row-action {
    opacity: 0;
    transition: opacity 0.15s ease;
    box-shadow: none !important;
    border: none !important;
    width: 24px;
    height: 24px;
    min-height: 0;
    min-width: 0;
    padding: 0;
  }

  .decks-row-action :global(svg) {
    width: 14px;
    height: 14px;
  }

  .decks-deck-row:hover .decks-row-action {
    opacity: 1;
  }

  /* ── Archived section ── */
  .decks-archived {
    padding: var(--size-4-3) var(--size-4-3) 0;
  }

  .decks-archived-head {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: var(--size-2-3);
    width: 100%;
    height: auto;
    min-height: 30px;
    padding: 0 var(--size-4-1);
    border: 0;
    background: none;
    box-shadow: none;
    color: var(--text-faint);
    font-size: var(--font-ui-smaller);
    font-weight: var(--font-semibold);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .decks-archived-head:hover {
    background: none;
    color: var(--text-muted);
  }

  .decks-archived-count {
    font-weight: var(--font-normal);
  }

  .decks-archived-chevron {
    display: inline-flex;
    color: var(--text-muted);
    transition: transform 0.12s ease;
  }

  .decks-archived-chevron-open {
    transform: rotate(90deg);
  }

  .decks-archived-rows {
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-l);
    background: var(--background-secondary);
  }

  .decks-archived-row {
    display: flex;
    align-items: center;
    gap: var(--size-2-3);
    min-height: 34px;
    padding: 0 var(--size-4-1) 0 var(--size-4-3);
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }

  .decks-archived-row:hover .decks-row-action {
    opacity: 1;
  }

  .decks-archived-date {
    margin-inline-start: auto;
  }

  :global(.decks-notice-undo) {
    margin-inline-start: var(--size-4-2);
  }

  /* ── Empty state ── */
  .decks-empty-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    padding: var(--size-4-8);
    text-align: center;
    color: var(--text-muted);
  }

  .decks-empty-state p {
    margin: var(--size-4-2) 0;
  }

  .decks-help-text {
    font-size: var(--font-ui-small);
    color: var(--text-faint);
  }

  /* ── Context menu (global, appended to body) ── */
  :global(.decks-deck-config-dropdown) {
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
    box-shadow: var(--shadow-s);
    padding: var(--size-2-3) 0;
    min-width: 160px;
  }

  :global(.decks-context-menu) {
    position: fixed;
    z-index: calc(var(--layer-modal) + 1);
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.1s ease, visibility 0.1s ease;
  }

  :global(.decks-context-menu-visible) {
    position: fixed;
    z-index: calc(var(--layer-modal) + 1);
    opacity: 1;
    visibility: visible;
  }

  :global(.decks-dropdown-option) {
    padding: var(--size-4-1) var(--size-4-3);
    cursor: pointer;
    font-size: var(--font-ui-small);
    color: var(--text-normal);
    display: flex;
    align-items: center;
    gap: var(--size-2-3);
  }

  :global(.decks-dropdown-option:hover) {
    background: var(--background-modifier-hover);
  }

  :global(.decks-dropdown-option-icon) {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
  }

  :global(.decks-dropdown-option-icon svg) {
    width: 14px;
    height: 14px;
  }

  /* Pinned row indicator + subtle accent on the row itself */
  .decks-pin-indicator {
    display: inline-flex;
    align-items: center;
    color: var(--text-accent);
    vertical-align: middle;
  }

  .decks-pin-indicator :global(svg) {
    width: 12px;
    height: 12px;
  }


  /* ── Mobile ── */
  @media (max-width: 768px) {
    .decks-row-action {
      opacity: 1;
    }
  }

  :global(.is-mobile) .decks-deck-row {
    min-height: 40px;
  }

  /* ── Tree rows (section / folder / leaf) ── */
  .decks-tree-indent {
    flex-shrink: 0;
    width: var(--decks-indent, 0);
  }

  .decks-tree-chevron {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    /* Opt out of the global mobile touch min-width (44px): it's a caret, not a
       tap target. */
    min-width: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    border-radius: var(--radius-s);
    box-shadow: none;
    transition: transform 0.12s ease;
  }

  .decks-tree-chevron:hover {
    color: var(--text-normal);
  }

  /* Keep it a plain rotating caret on tap: no press background and no scale
     (the global touch :active scale would otherwise clobber the rotation and
     make the caret flip). Outspecifies the global .decks-deck-list-panel
     button:active. */
  .decks-tree-chevron:active {
    background: transparent;
    transform: none;
  }

  .decks-tree-chevron-open {
    transform: rotate(90deg);
  }

  .decks-tree-chevron-open:active {
    transform: rotate(90deg);
  }

  /* Fixed-width slot so leaf rows (chevron hidden) reserve exactly the same
     space as folder rows, keeping icons/labels aligned at every depth. Uses the
     same width pattern as .decks-tree-indent, which reserves space reliably. */
  .decks-tree-chevron-slot {
    flex-shrink: 0;
    width: 16px;
    min-width: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .decks-tree-chevron :global(svg),
  .decks-tree-folder-icon :global(svg) {
    width: 14px;
    height: 14px;
  }

  /* Fixed icon slot so every row (folder, tag, custom, file, section) reserves
     the same space before its label — files/folders/leaves stay aligned. */
  .decks-tree-icon-slot {
    flex-shrink: 0;
    width: 18px;
    min-width: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-right: var(--size-4-1);
  }

  .decks-tree-folder-icon {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    color: var(--text-muted);
  }

</style>
