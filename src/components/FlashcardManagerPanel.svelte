<script lang="ts">
  import type {
    Flashcard,
    CustomDeck,
    FilterDefinition,
    FilterRule,
  } from "../database/types";
  import {
    allCardTags,
    cardTagsMatch,
    chosenValues,
    countCardTags,
    loadCardTags,
    planCardTagEdits,
    quickFilterOf,
    STATE_RULES,
    stateChoiceOf,
    splitBreadcrumb,
    stripInlineMarkdown,
    undoCardTagEdits,
    valuesRule,
    withOwnTags,
    withQuickFilter,
    type CardTagChange,
    type CardTagEdit,
    type QuickFilter,
    type StateChoice,
  } from "@decks/core";
  import type { IDatabaseService } from "../database/DatabaseFactory";
  import type { CustomDeckService } from "@decks/core";
  import { evaluateFilter } from "@decks/core";
  import { naturalCompare } from "@decks/core";
  import { computeCardHealth } from "@decks/core";
  import type {
    CardHealth,
    ExamHealthContext,
    ExamHealthIssue,
  } from "@decks/core";
  import { formatBadgeParts } from "@decks/core";
  import type { EditTarget, EditCommitPayload } from "./FlashcardManagerEditTypes";
  import FilterBuilder from "./FilterBuilder.svelte";
  import DocInfoButton from "./DocInfoButton.svelte";
  import CardEditor from "./cards/CardEditor.svelte";
  import CardTagPicker from "./cards/CardTagPicker.svelte";
  import ChoicePopover from "./cards/ChoicePopover.svelte";
  import type { CardEditorSetup, OpenCardEditor } from "./cards/card-editor-types";
  import { openDeckSourceFile } from "../utils/deck-source";
  import { onMount, onDestroy } from "svelte";
  import { Component, MarkdownRenderer, Menu, prepareFuzzySearch, Notice, setIcon } from "obsidian";
  import type { App } from "obsidian";
  import { I18n } from "@decks/core";
  import { studyTagsFor } from "@decks/core";
  import type { TagScopeOptions } from "@decks/core";
  import { windowOfEvent } from "../utils/host-window";
  import { titleText } from "../utils/title-text";
  import { ConfirmModal } from "./ConfirmModal";

  const t = I18n.t;
  const m = t.manager;

  export let db: IDatabaseService;
  export let customDeckService: CustomDeckService;
  export let onCreateCustomDeck: (name: string, flashcardIds: string[]) => Promise<void>;
  export let onAddToCustomDeck: (customDeckId: string, flashcardIds: string[]) => Promise<void>;
  export let onCreateFilterDeck: ((name: string, definition: FilterDefinition) => Promise<void>) | null = null;
  export let onCommitEdit:
    | ((target: EditTarget, payload: EditCommitPayload) => Promise<void>)
    | null = null;
  export let onCleanupOrphans: (() => Promise<void>) | null = null;
  export let initialColumnWidths: Record<string, number> = {};
  export let onColumnWidthsChange: ((widths: Record<string, number>) => void) | null = null;
  /** Optional columns shown beside the usual ones. */
  export let initialColumns: string[] = [];
  export let onColumnsChange: ((columns: string[]) => void) | null = null;
  export let onOpenEditor: OpenCardEditor | null = null;
  export let aiEnabled = false;
  export let onBatchRefactor: ((cards: Flashcard[]) => Promise<void>) | null = null;
  export let initialEditTarget: EditTarget | null = null;
  /** Rules the browser opens with when it isn't editing a deck. */
  export let initialFilter: FilterDefinition | null = null;
  /** The custom deck whose cards the browser opens with. */
  export let initialCustomDeckId: string | null = null;
  /** The card the browser opens with. */
  export let initialCardId: string | null = null;
  export let leechThreshold = 8;
  export let denseCardCharThreshold = 500;
  // Obsidian App so the panel can open ConfirmModal directly for destructive
  // bulk/per-row reset confirmations. Notice() is global to Obsidian, no
  // separate plumbing needed.
  export let app: App;
  // Same study-day rollover hour the scheduler uses for daily quotas; lets
  // the panel compute bury_until without dragging the full Scheduler in.
  export let nextDayStartsAt = 4;
  export let showNotices = true;
  // Which tags group a deck, so the Deck tag column and its filters agree with
  // the deck panel's tag tree.
  export let tagScope: TagScopeOptions = { baseTag: "#decks" };

  /**
   * Compute the ISO timestamp where a card buried "today" should reappear.
   * Mirrors Scheduler.getBuryUntilForNextDay so the manager UI and review
   * modal converge on the same wall clock.
   */
  function getBuryUntilForNextDay(now: Date = new Date()): string {
    const localMidnight = new Date(now);
    localMidnight.setHours(0, 0, 0, 0);
    const studyDayStart = new Date(localMidnight);
    studyDayStart.setHours(nextDayStartsAt, 0, 0, 0);
    if (now < studyDayStart) {
      studyDayStart.setDate(studyDayStart.getDate() - 1);
    }
    studyDayStart.setDate(studyDayStart.getDate() + 1);
    return studyDayStart.toISOString();
  }

  const COLUMN_DEFAULTS: Record<string, number> = {
    check: 36,
    front: 160,
    back: 180,
    hint: 140,
    notes: 200,
    file: 110,
    breadcrumb: 110,
    deckTag: 90,
    cardTags: 150,
    state: 90,
    health: 90,
    dueDate: 90,
    lastReviewed: 80,
  };
  const COLUMN_ORDER: string[] = [
    "check",
    "front",
    "back",
    "hint",
    "notes",
    "cardTags",
    "file",
    "breadcrumb",
    "deckTag",
    "state",
    "health",
    "dueDate",
    "lastReviewed",
  ];
  const MIN_COLUMN_WIDTH = 50;

  let columnWidths: Record<string, number> = { ...COLUMN_DEFAULTS, ...initialColumnWidths };
  let resizingColumn: string | null = null;

  /** The columns shown only when picked under Columns. */
  const OPTIONAL_COLUMNS = ["hint", "notes", "file", "breadcrumb", "deckTag", "health", "lastReviewed"];
  let extraColumns: string[] = initialColumns.filter((column) => OPTIONAL_COLUMNS.includes(column));
  $: shownColumns = COLUMN_ORDER.filter((column) => !OPTIONAL_COLUMNS.includes(column) || extraColumns.includes(column));
  $: dataColumns = shownColumns.filter((column) => column !== "check");
  // Front and back take the room that is left.
  $: gridTemplate = shownColumns
    .map((column) => {
      const width = columnWidths[column] ?? COLUMN_DEFAULTS[column];
      return column === "front" || column === "back" ? `minmax(${width}px, ${width}fr)` : `${width}px`;
    })
    .join(" ");
  $: tableWidth = shownColumns.reduce((sum, column) => sum + (columnWidths[column] ?? COLUMN_DEFAULTS[column]) + 8, 24);

  const COLUMN_LABELS: Record<string, string> = {
    front: m.colFront,
    back: m.colBack,
    hint: m.colHint,
    notes: m.colNotes,
    file: m.colFile,
    breadcrumb: m.colBreadcrumb,
    deckTag: m.colDeckTag,
    cardTags: t.cardBrowser.tags,
    state: m.colState,
    health: m.colHealth,
    dueDate: m.colDue,
    lastReviewed: m.colReviewed,
  };

  function setColumns(columns: string[]): void {
    extraColumns = columns;
    onColumnsChange?.(columns);
  }

  // --- The editor beside the list ---
  let openCard: Flashcard | null = null;
  let editorSetup: CardEditorSetup | null = null;
  let editor: { hasChanges: () => boolean } | null = null;
  let editorKey = 0;
  $: openPosition = openCard ? sortedFlashcards.findIndex((card) => card.id === openCard?.id) + 1 : 0;

  function confirmed(title: string, message: string): Promise<boolean> {
    return new Promise((resolve) => {
      let accepted = false;
      const modal = new ConfirmModal(app, {
        title,
        message,
        isDanger: true,
        onConfirm: () => {
          accepted = true;
          resolve(true);
        },
      });
      const close = modal.onClose.bind(modal);
      modal.onClose = () => {
        close();
        if (!accepted) resolve(false);
      };
      modal.open();
    });
  }

  async function canLeaveCard(): Promise<boolean> {
    if (!editor?.hasChanges()) return true;
    return confirmed(t.modals.editFlashcard.title, t.cardBrowser.discardChanges);
  }

  async function openEditor(card: Flashcard, asked = false): Promise<void> {
    if (!onOpenEditor || (!asked && !(await canLeaveCard()))) return;
    if (card.edgeId && card.type === "cloze") {
      new Notice(t.modals.editFlashcard.editOnCanvas);
      return;
    }
    try {
      const setup = await onOpenEditor(card);
      if (!setup) return;
      openCard = card;
      editorSetup = setup;
      editorKey += 1;
    } catch (e) {
      console.error("Could not open the card:", e);
    }
  }

  async function closeEditor(): Promise<void> {
    if (await canLeaveCard()) openCard = null;
  }

  function step(by: number): void {
    const next = sortedFlashcards[openPosition - 1 + by];
    if (openPosition > 0 && next) void openEditor(next);
  }

  /** After a save the card is read again; one whose front changed has a new id. */
  async function onCardSaved(front: string): Promise<void> {
    const before = openCard;
    await reloadCards();
    if (!before) return;
    const same = allFlashcards.find((card) => card.id === before.id);
    const renamed = allFlashcards.find(
      (card) => card.sourceFile === before.sourceFile && card.type === before.type && card.front === front.trim(),
    );
    const next = same ?? renamed;
    openCard = null;
    if (next) await openEditor(next, true);
  }

  // --- Tags kept with the cards ---
  $: tagCounts = countCardTags(allFlashcards);
  $: allTags = [...tagCounts.own, ...tagCounts.note].map((entry) => entry.tag);

  async function writeTags(edits: CardTagEdit[]): Promise<boolean> {
    try {
      for (const edit of edits) await db.changeCardTags(edit.cardIds, edit.change);
      await db.save();
      allFlashcards = withOwnTags(allFlashcards, await loadCardTags(db));
      openCard = allFlashcards.find((card) => card.id === openCard?.id) ?? openCard;
      return true;
    } catch (e) {
      new Notice(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function tagCards(cards: Flashcard[], change: CardTagChange): Promise<void> {
    const edits = planCardTagEdits(cards, change);
    popover = null;
    if (edits.length === 0 || !(await writeTags(edits)) || !showNotices) return;
    const content = activeDocument.createDocumentFragment();
    content.createSpan({ text: t.cardBrowser.tagged });
    const undo = content.createEl("button", { cls: "decks-notice-undo", text: t.archive.undo });
    undo.addEventListener("click", () => {
      notice.hide();
      void writeTags(undoCardTagEdits(edits));
    });
    const notice = new Notice(content, TAG_NOTICE_MS);
  }

  const TAG_NOTICE_MS = 8000;

  // --- Popovers: one open at a time ---
  type Popover = QuickFilter | "filter" | "columns" | "tagCards";
  let popover: Popover | null = null;

  function togglePopover(next: Popover): void {
    popover = popover === next ? null : next;
  }

  const STATE_LABELS: Record<StateChoice, string> = {
    due: m.columnDue,
    new: m.badgeNew,
    review: m.badgeReview,
    suspended: m.suspendedBadge,
    buried: m.buriedBadge,
    leech: m.badgeLeech,
    dense: m.badgeDense,
  };
  const stateChoices = (Object.keys(STATE_RULES) as StateChoice[]).map((value) => ({ value, label: STATE_LABELS[value] }));

  $: chosenState = filterDefinition.rules.map(stateChoiceOf).filter((choice) => choice !== null);
  $: chosenDecks = chosenValues(filterDefinition, "deck");
  $: chosenTags = chosenValues(filterDefinition, "tag");
  $: deckLabel = summarize(chosenDecks.map((id) => availableDecks.find((deck) => deck.id === id)?.name ?? id));
  $: tagLabel = summarize(chosenTags.map((tag) => `#${tag}`));
  $: stateLabel = chosenState.length > 0 ? STATE_LABELS[chosenState[0]] : "";
  $: chips = [
    { kind: "deck" as const, name: m.columnDeck, value: deckLabel },
    { kind: "tag" as const, name: t.cardBrowser.tag, value: tagLabel },
    { kind: "state" as const, name: m.columnState, value: stateLabel },
  ];
  // The first rule of each kind has a chip of its own; the rest are listed after them.
  $: otherRules = filterDefinition.rules
    .map((rule, index) => ({ rule, index, kind: quickFilterOf(rule) }))
    .filter(({ index, kind }) => kind === null || filterDefinition.rules.findIndex((rule) => quickFilterOf(rule) === kind) !== index);

  function summarize(names: string[]): string {
    return names.length > 1 ? `${names[0]} +${names.length - 1}` : (names[0] ?? "");
  }

  function setQuick(kind: QuickFilter, rule: FilterRule | null): void {
    filterDefinition = withQuickFilter(filterDefinition, kind, rule);
  }

  /** The cards of one custom deck, as a filter that can be taken off. */
  let customScope: { name: string; ids: ReadonlySet<string> | null; definition: FilterDefinition | null } | null = null;
  $: scopedFlashcards = scopeCards(allFlashcards, customScope, deckTagMap, thresholds);

  function scopeCards(
    cards: Flashcard[],
    scope: typeof customScope,
    tagMap: Map<string, string[]>,
    th: { leechThreshold: number; denseCardCharThreshold: number },
  ): Flashcard[] {
    if (!scope) return cards;
    if (scope.definition) return filterByRules(cards, scope.definition, tagMap, th);
    return cards.filter((card) => scope.ids?.has(card.id));
  }

  async function openCustomScope(id: string): Promise<void> {
    const deck = customDecks.find((candidate) => candidate.id === id);
    if (!deck) return;
    const definition: FilterDefinition | null =
      deck.deckType === "filter" && deck.filterDefinition ? JSON.parse(deck.filterDefinition) : null;
    const ids = definition ? null : new Set(await db.getFlashcardIdsForCustomDeck(id));
    customScope = { name: deck.name, ids, definition };
  }

  /** Called by the tab's own search field. */
  export function setSearch(text: string): void {
    searchQuery = text;
  }

  function icon(node: HTMLElement, name: string) {
    setIcon(node, name);
    return { update: (next: string) => setIcon(node, next) };
  }

  function dueText(card: Flashcard): string {
    return card.state === "new" ? m.badgeNew : formatRelativeDate(card.dueDate);
  }

  /** Late and due today stand out, unless the card is not on offer. */
  function dueToneOf(card: Flashcard, nowMs: number): "late" | "today" | "" {
    if (card.state === "new" || isCardSuspended(card)) return "";
    const due = new Date(card.dueDate);
    if (due.toDateString() === new Date(nowMs).toDateString()) return "today";
    return due.getTime() < nowMs ? "late" : "";
  }

  function showCardMenu(card: Flashcard, event: MouseEvent): void {
    event.preventDefault();
    const menu = new Menu();
    const suspended = isCardSuspended(card);
    const buried = isCardBuried(card, nowTick);
    menu.addItem((item) =>
      item
        .setTitle(t.cardBrowser.openNote)
        .setIcon("external-link")
        .onClick(() => void openNote(card)),
    );
    menu.addItem((item) =>
      item
        .setTitle(suspended ? t.review.unsuspend : t.review.suspend)
        .setIcon(suspended ? "play" : "pause")
        .onClick(() => void handleRowAction(card, suspended ? "unsuspend" : "suspend")),
    );
    menu.addItem((item) =>
      item
        .setTitle(buried ? t.review.unbury : t.review.bury)
        .setIcon("moon")
        .onClick(() => void handleRowAction(card, buried ? "unbury" : "bury")),
    );
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle(t.review.reset)
        .setIcon("rotate-ccw")
        .onClick(() => void handleRowAction(card, "reset")),
    );
    menu.showAtMouseEvent(event);
  }

  async function openNote(card: Flashcard): Promise<void> {
    await openDeckSourceFile(app, card.sourceFile);
  }

  function showBulkMenu(event: MouseEvent): void {
    const menu = new Menu();
    if (aiEnabled && onBatchRefactor) {
      menu.addItem((item) =>
        item
          .setTitle(t.modals.aiBatch.bulkButton)
          .setIcon("sparkles")
          .onClick(() => void handleBulkRefactor()),
      );
    }
    menu.addItem((item) =>
      item
        .setTitle(m.resetSelected)
        .setIcon("rotate-ccw")
        .onClick(() => void handleBulkReset()),
    );
    menu.showAtMouseEvent(event);
  }

  /** Saving the filter as a deck, and the custom decks that can be edited here. */
  function showListMenu(event: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle(plainLabel(m.saveAsFilterDeck))
        .setIcon("save")
        .setDisabled(!hasFilter || !onCreateFilterDeck)
        .onClick(startSaveAs),
    );
    if (hasFilter || customScope) {
      menu.addItem((item) => item.setTitle(m.clearFilters).setIcon("filter-x").onClick(clearFilters));
    }
    if (customDecks.length > 0) menu.addSeparator();
    for (const deck of customDecks) {
      menu.addItem((item) =>
        item
          .setTitle(`${m.editLabel} ${deck.name}`)
          .setIcon(deck.deckType === "filter" ? "list-filter" : "folder")
          .onClick(() => void applyEditTargetById(deck.id)),
      );
    }
    menu.showAtMouseEvent(event);
  }

  function clearFilters(): void {
    filterDefinition = { version: 1, logic: "AND", rules: [] };
    customScope = null;
  }

  function plainLabel(text: string): string {
    return text.replace(/^[^\p{L}]+/u, "");
  }

  function onRowClick(card: Flashcard, event: MouseEvent | KeyboardEvent): void {
    if (isEditMode || event.metaKey || event.ctrlKey || event.shiftKey || !onOpenEditor) toggleSelection(card.id);
    else void openEditor(card);
  }

  function handleResizeStart(column: string, event: PointerEvent) {
    event.preventDefault();
    event.stopPropagation();
    resizingColumn = column;
    const startX = event.clientX;
    const startWidth = columnWidths[column] ?? COLUMN_DEFAULTS[column];

    const onMove = (e: PointerEvent) => {
      const delta = e.clientX - startX;
      const next = Math.max(MIN_COLUMN_WIDTH, startWidth + delta);
      columnWidths = { ...columnWidths, [column]: next };
    };
    const win = windowOfEvent(event);
    const onUp = () => {
      win.removeEventListener("pointermove", onMove);
      win.removeEventListener("pointerup", onUp);
      resizingColumn = null;
      onColumnWidthsChange?.({ ...columnWidths });
    };
    win.addEventListener("pointermove", onMove);
    win.addEventListener("pointerup", onUp);
  }

  type SortColumn =
    | "front"
    | "back"
    | "hint"
    | "notes"
    | "sourceFile"
    | "breadcrumb"
    | "deckTag"
    | "cardTags"
    | "state"
    | "health"
    | "dueDate"
    | "lastReviewed";
  type SortDirection = "asc" | "desc";

  function sortOf(column: string): SortColumn {
    return column === "file" ? "sourceFile" : (column as SortColumn);
  }

  let allFlashcards: Flashcard[] = [];
  // Every tag a deck is reachable by, its own deck tag first. Element 0 is what
  // the Deck tag column and the deck-tag sort use; filters match the whole set.
  let deckTagMap: Map<string, string[]> = new Map();
  let customDecks: CustomDeck[] = [];

  let availableTags: string[] = [];
  let availableDecks: { id: string; name: string }[] = [];

  let editTarget: EditTarget | null = initialEditTarget;
  let originalDeckCards: Set<string> | null = null;

  let filterDefinition: FilterDefinition =
    initialEditTarget?.kind === "filter"
      ? initialEditTarget.filterDefinition
      : (initialFilter ?? { version: 1, logic: "AND", rules: [] });

  let searchQuery = "";
  // Debounced mirror of searchQuery — the input stays bound to searchQuery for
  // instant text, but the heavy filter/rank/sort runs off this after a pause.
  let debouncedSearchQuery = "";
  let searchDebounce: number | undefined;
  $: scheduleSearch(searchQuery);
  function scheduleSearch(q: string) {
    window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      debouncedSearchQuery = q;
    }, 200);
  }

  let sortColumn: SortColumn = "dueDate";
  let sortDirection: SortDirection = "asc";

  let selectedIds: Set<string> = new Set();
  let selectAll = false;

  let loading = true;
  let displayLimit = 100;

  let customDeckDropdownOpen = false;
  let newDeckName = "";
  let showNewDeckInput = false;
  let customDeckDropdownEl: HTMLDivElement | null = null;

  // Re-evaluated each tick to keep "Suspended"/"Buried" badges fresh as
  // bury_until expires within an open session.
  let nowTick: number = Date.now();
  let nowTickTimer: number | null = null;

  let saveAsDeckMode: "filter" | null = null;
  let saveAsDeckName = "";

  $: thresholds = { leechThreshold, denseCardCharThreshold };
  $: ruleFilteredFlashcards = filterByRules(
    scopedFlashcards,
    filterDefinition,
    deckTagMap,
    thresholds
  );
  $: searchedFlashcards = applySearchRanking(ruleFilteredFlashcards, debouncedSearchQuery);
  $: sortedFlashcards = debouncedSearchQuery.trim()
    ? searchedFlashcards
    : sortCards(searchedFlashcards, sortColumn, sortDirection, originalDeckCards);
  $: displayedFlashcards = sortedFlashcards.slice(0, displayLimit);
  $: hasMore = sortedFlashcards.length > displayLimit;
  $: selectedCount = selectedIds.size;
  $: hasFilter = filterDefinition.rules.length > 0;
  $: narrowed = hasFilter || customScope !== null || searchQuery.trim().length > 0;

  // Cancel save-as if rules cleared mid-flight.
  $: if (saveAsDeckMode === "filter" && !hasFilter) {
    saveAsDeckMode = null;
    saveAsDeckName = "";
  }

  function filterByRules(
    cards: Flashcard[],
    def: FilterDefinition,
    tagMap: Map<string, string[]>,
    th: { leechThreshold: number; denseCardCharThreshold: number }
  ): Flashcard[] {
    if (def.rules.length === 0) return cards;
    return cards.filter((c) =>
      evaluateFilter(c, def, { deckTagMap: tagMap, thresholds: th })
    );
  }

  type FuzzyMatcher = ReturnType<typeof prepareFuzzySearch>;

  function applySearchRanking(cards: Flashcard[], query: string): Flashcard[] {
    const q = query.trim();
    if (!q) return cards;
    const search = prepareFuzzySearch(q);
    const ranked: { card: Flashcard; tier: number; score: number }[] = [];
    for (const c of cards) {
      const r = computeSearchRank(c, search, q);
      if (r) ranked.push({ card: c, tier: r.tier, score: r.score });
    }
    ranked.sort((a, b) => a.tier - b.tier || b.score - a.score);
    return ranked.map((r) => r.card);
  }

  // Priority order: filename -> breadcrumb -> front -> back. First field that
  // matches sets the tier; the actual fuzzy score is the tiebreaker within a tier.
  function computeSearchRank(
    card: Flashcard,
    search: FuzzyMatcher,
    query: string
  ): { tier: number; score: number } | null {
    const fields: string[] = [
      getFilename(card.sourceFile),
      card.breadcrumb,
      card.front,
      card.back,
    ];
    if (cardTagsMatch(card, query)) return { tier: 0, score: 1 };
    for (let i = 0; i < fields.length; i++) {
      const value = fields[i];
      if (!value) continue;
      const result = search(value);
      if (result) return { tier: i, score: result.score };
    }
    return null;
  }

  let examContexts = new Map<string, ExamHealthContext>();

  function cardHealthFor(card: Flashcard): CardHealth {
    return computeCardHealth(card, thresholds, examContexts.get(card.deckId));
  }

  function examIssueTooltip(issue: ExamHealthIssue): string {
    if (issue.kind === "answer-too-long") return t.exam.answerTooLongTooltip;
    switch (issue.reason) {
      case "no-correct-answer":
        return t.exam.invalidReasonNoCorrect;
      case "single-option":
        return t.exam.invalidReasonSingleOption;
      case "mixed-list":
        return t.exam.invalidReasonMixedList;
      case "nested-task-list":
        return t.exam.invalidReasonNested;
      case "empty-option":
        return t.exam.invalidReasonEmptyOption;
      case "empty-question":
        return t.exam.invalidReasonEmptyQuestion;
      case "empty-answer":
        return t.exam.invalidReasonEmptyAnswer;
    }
  }

  function healthRank(card: Flashcard): number {
    const h = cardHealthFor(card);
    if (h.examIssue) return 4;
    if (h.isLeech && h.isDense) return 3;
    if (h.isLeech) return 2;
    if (h.isDense) return 1;
    return 0;
  }

  function sortCards(
    cards: Flashcard[],
    column: SortColumn,
    direction: SortDirection,
    pinnedIds: Set<string> | null = null,
  ): Flashcard[] {
    const sorted = [...cards].sort((a, b) => compareByColumn(a, b, column));
    const ordered = direction === "asc" ? sorted : sorted.reverse();
    if (!pinnedIds || pinnedIds.size === 0) return ordered;
    const pinned: Flashcard[] = [];
    const rest: Flashcard[] = [];
    for (const c of ordered) {
      (pinnedIds.has(c.id) ? pinned : rest).push(c);
    }
    return [...pinned, ...rest];
  }

  function compareByColumn(a: Flashcard, b: Flashcard, column: SortColumn): number {
    switch (column) {
      case "front":
        return a.front.localeCompare(b.front);
      case "back":
        return a.back.localeCompare(b.back);
      case "hint":
        return (a.hint ?? "").localeCompare(b.hint ?? "");
      case "notes":
        return (a.notes ?? "").localeCompare(b.notes ?? "");
      case "sourceFile":
        return a.sourceFile.localeCompare(b.sourceFile);
      case "breadcrumb":
        return a.breadcrumb.localeCompare(b.breadcrumb);
      case "deckTag": {
        const ta = deckTagMap.get(a.deckId)?.[0] ?? "";
        const tb = deckTagMap.get(b.deckId)?.[0] ?? "";
        return ta.localeCompare(tb);
      }
      case "cardTags": {
        const ta = [...allCardTags(a)].sort().join(",");
        const tb = [...allCardTags(b)].sort().join(",");
        return ta.localeCompare(tb);
      }
      case "state": {
        const order = { new: 0, review: 1 } as const;
        return order[a.state] - order[b.state];
      }
      case "health":
        return healthRank(a) - healthRank(b);
      case "dueDate":
        return a.dueDate.localeCompare(b.dueDate);
      case "lastReviewed": {
        const aVal = a.lastReviewed ?? "";
        const bVal = b.lastReviewed ?? "";
        return aVal.localeCompare(bVal);
      }
      default:
        return 0;
    }
  }

  function toggleSort(column: SortColumn) {
    if (sortColumn === column) {
      sortDirection = sortDirection === "asc" ? "desc" : "asc";
    } else {
      sortColumn = column;
      sortDirection = "asc";
    }
  }

  const titles = new Component();
  titles.load();
  onDestroy(() => titles.unload());

  function renderTitle(source: string, el: HTMLElement): void {
    MarkdownRenderer.render(app, source, el, "", titles).catch(console.error);
  }

  function cellText(card: Flashcard, column: string): string {
    switch (column) {
      case "front":
        return stripInlineMarkdown(card.front);
      case "back":
        return stripInlineMarkdown(card.back);
      case "hint":
        return card.hint ?? "";
      case "notes":
        return card.notes ?? "";
      case "file":
        return getFilename(card.sourceFile);
      case "breadcrumb":
        return card.breadcrumb;
      case "deckTag":
        return (deckTagMap.get(card.deckId) ?? []).join(" ");
      case "lastReviewed":
        return formatRelativeDate(card.lastReviewed);
      default:
        return "";
    }
  }

  function truncate(text: string, maxLen: number): string {
    if (text.length <= maxLen) return text;
    return text.substring(0, maxLen) + "...";
  }

  function formatRelativeDate(dateStr: string | null): string {
    if (!dateStr) return "Never";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      const absDays = Math.abs(diffDays);
      if (absDays === 0) return "Today";
      if (absDays === 1) return "Tomorrow";
      return `In ${absDays} days`;
    }
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 30) return `${diffDays}d ago`;
    if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
    return `${Math.floor(diffDays / 365)}y ago`;
  }

  function getFilename(filepath: string): string {
    const parts = filepath.split("/");
    const name = parts[parts.length - 1];
    return name.replace(/\.md$/, "");
  }

  function toggleSelection(id: string) {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    selectedIds = newSet;
    selectAll = selectedIds.size === sortedFlashcards.length && sortedFlashcards.length > 0;
  }

  function toggleSelectAll() {
    if (selectAll) {
      selectedIds = new Set();
      selectAll = false;
    } else {
      selectedIds = new Set(sortedFlashcards.map((c) => c.id));
      selectAll = true;
    }
  }

  function clearSelection() {
    selectedIds = new Set();
    selectAll = false;
  }

  function isCardSuspended(card: Flashcard): boolean {
    return !!card.suspendedAt;
  }
  function isCardBuried(card: Flashcard, nowMs: number): boolean {
    return !!card.buriedUntil && new Date(card.buriedUntil).getTime() > nowMs;
  }
  // Returns the selected cards as objects (not just ids) so bulk actions
  // can adapt their label/payload based on current state.
  function getSelectedCards(): Flashcard[] {
    return allFlashcards.filter((c) => selectedIds.has(c.id));
  }
  // Reactive selection snapshot. Reference both selectedIds and allFlashcards
  // explicitly in the $: line so Svelte tracks them — referencing them only
  // inside a called function does NOT register a dependency.
  $: selectedCardsLive = allFlashcards.filter((c) => selectedIds.has(c.id));
  // Both buttons offer the way back when every selected card is already in that state.
  $: allSelectedSuspended = selectedCardsLive.length > 0 && selectedCardsLive.every(isCardSuspended);
  $: allSelectedBuried = selectedCardsLive.length > 0 && selectedCardsLive.every((c) => isCardBuried(c, nowTick));

  async function reloadCards(): Promise<void> {
    const [cards, ownTags] = await Promise.all([db.getAllFlashcards(), loadCardTags(db)]);
    allFlashcards = withOwnTags(
      cards.filter((c) => deckTagMap.has(c.deckId)),
      ownTags,
    );
    openCard = allFlashcards.find((card) => card.id === openCard?.id) ?? openCard;
  }

  async function handleRowAction(
    card: Flashcard,
    action: "suspend" | "unsuspend" | "bury" | "unbury" | "reset"
  ): Promise<void> {
    try {
      if (action === "suspend") {
        await db.suspendCard(card.id);
        if (showNotices) new Notice(I18n.t.review.cardSuspended);
      } else if (action === "unsuspend") {
        await db.unsuspendCard(card.id);
        if (showNotices) new Notice(I18n.t.review.cardUnsuspended);
      } else if (action === "bury") {
        const until = getBuryUntilForNextDay(new Date());
        await db.buryCard(card.id, until);
        if (showNotices) new Notice(I18n.t.review.cardBuried);
      } else if (action === "unbury") {
        await db.unburyCard(card.id);
      } else if (action === "reset") {
        if (!(await confirmed(t.review.resetCardConfirmTitle, t.review.resetCardConfirmMessage))) return;
        await db.resetCard(card.id);
        if (showNotices) new Notice(I18n.t.review.cardReset);
      }
      await reloadCards();
    } catch (e) {
      console.error("Row action failed:", e);
    }
  }

  async function handleBulkSuspendOrUnsuspend(): Promise<void> {
    const selected = getSelectedCards();
    if (selected.length === 0) return;
    const allSuspended = selected.every(isCardSuspended);
    const ids = selected.map((c) => c.id);
    try {
      if (allSuspended) {
        await db.batchUnsuspendCards(ids);
        if (showNotices) new Notice(I18n.t.review.cardUnsuspended);
      } else {
        await db.batchSuspendCards(ids);
        if (showNotices) new Notice(I18n.t.review.cardSuspended);
      }
      await reloadCards();
    } catch (e) {
      console.error("Bulk suspend/unsuspend failed:", e);
    }
  }

  async function handleBulkBuryOrUnbury(): Promise<void> {
    const selected = selectedCardsLive;
    if (selected.length === 0) return;
    const allBuried = selected.every(
      (c) => !!c.buriedUntil && new Date(c.buriedUntil).getTime() > nowTick
    );
    const ids = selected.map((c) => c.id);
    try {
      if (allBuried) {
        await db.batchUnburyCards(ids);
      } else {
        const until = getBuryUntilForNextDay(new Date());
        await db.batchBuryCards(ids, until);
        if (showNotices) new Notice(I18n.t.review.cardBuried);
      }
      await reloadCards();
    } catch (e) {
      console.error("Bulk bury/unbury failed:", e);
    }
  }

  async function handleBulkRefactor(): Promise<void> {
    if (!onBatchRefactor) return;
    const selected = getSelectedCards();
    if (selected.length === 0) return;
    await onBatchRefactor(selected);
    await reloadCards();
  }

  async function handleBulkReset(): Promise<void> {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!(await confirmed(m.resetSelectedConfirmTitle, I18n.format(m.resetSelectedConfirmMessage, { count: ids.length })))) return;
    try {
      await db.batchResetCards(ids);
      if (showNotices) new Notice(I18n.t.review.cardReset);
      clearSelection();
      await reloadCards();
    } catch (e) {
      console.error("Bulk reset failed:", e);
    }
  }

  function loadMore() {
    displayLimit += 100;
  }

  function toggleCustomDeckDropdown() {
    customDeckDropdownOpen = !customDeckDropdownOpen;
    showNewDeckInput = false;
    newDeckName = "";
  }

  async function handleAddToExistingDeck(deckId: string) {
    const ids = Array.from(selectedIds);
    await onAddToCustomDeck(deckId, ids);
    customDeckDropdownOpen = false;
    clearSelection();
    customDecks = await customDeckService.getAllCustomDecks();
  }

  async function handleCreateNewDeck() {
    if (!newDeckName.trim()) return;
    const ids = Array.from(selectedIds);
    await onCreateCustomDeck(newDeckName.trim(), ids);
    customDeckDropdownOpen = false;
    showNewDeckInput = false;
    newDeckName = "";
    clearSelection();
    customDecks = await customDeckService.getAllCustomDecks();
  }

  function handleOutsideClick(event: MouseEvent) {
    if (customDeckDropdownEl && !customDeckDropdownEl.contains(event.target as Node)) {
      customDeckDropdownOpen = false;
    }
  }

  $: isEditMode = !!editTarget;
  $: editingCustomDeckName = editTarget?.name ?? null;

  async function applyEditTargetById(id: string) {
    openCard = null;
    customScope = null;
    if (!id) {
      editTarget = null;
      originalDeckCards = null;
      selectedIds = new Set();
      selectAll = false;
      filterDefinition = { version: 1, logic: "AND", rules: [] };
      return;
    }
    const deck = customDecks.find((d) => d.id === id);
    if (!deck) return;
    if (deck.deckType === "filter") {
      const def: FilterDefinition = deck.filterDefinition
        ? JSON.parse(deck.filterDefinition)
        : { version: 1, logic: "AND", rules: [] };
      editTarget = { kind: "filter", id: deck.id, name: deck.name, filterDefinition: def };
      filterDefinition = def;
      originalDeckCards = null;
      selectedIds = new Set();
      selectAll = false;
    } else {
      const cardIds = await db.getFlashcardIdsForCustomDeck(deck.id);
      editTarget = { kind: "manual", id: deck.id, name: deck.name };
      originalDeckCards = new Set(cardIds);
      selectedIds = new Set(cardIds);
      selectAll = false;
      filterDefinition = { version: 1, logic: "AND", rules: [] };
    }
  }

  function cancelEdit() {
    void applyEditTargetById("");
  }

  async function saveEdit() {
    if (!editTarget || !onCommitEdit) return;
    let payload: EditCommitPayload;
    if (editTarget.kind === "filter") {
      payload = { kind: "filter", definition: filterDefinition };
    } else {
      const original = originalDeckCards ?? new Set<string>();
      const toAdd: string[] = [];
      const toRemove: string[] = [];
      for (const id of selectedIds) if (!original.has(id)) toAdd.push(id);
      for (const id of original) if (!selectedIds.has(id)) toRemove.push(id);
      payload = { kind: "manual", toAdd, toRemove };
    }
    await onCommitEdit(editTarget, payload);
  }

  function startSaveAs() {
    saveAsDeckMode = "filter";
    saveAsDeckName = "";
  }

  function cancelSaveAs() {
    saveAsDeckMode = null;
    saveAsDeckName = "";
  }

  async function confirmSaveAs() {
    const name = saveAsDeckName.trim();
    if (!name || !onCreateFilterDeck || !hasFilter) return;
    await onCreateFilterDeck(name, filterDefinition);
    saveAsDeckMode = null;
    saveAsDeckName = "";
    customDecks = await customDeckService.getAllCustomDecks();
  }

  function removeRule(index: number) {
    filterDefinition = {
      ...filterDefinition,
      rules: filterDefinition.rules.filter((_, i) => i !== index),
    };
  }

  function handleDocClickPopover(event: MouseEvent) {
    const target = event.target;
    // A row that was just redrawn is no longer in the page, so it says nothing about where the click was.
    if (!popover || !(target instanceof Node) || !target.isConnected) return;
    if (target.instanceOf(HTMLElement) && target.closest(".decks-pop-anchor")) return;
    popover = null;
  }

  function badgeParts(rule: FilterRule) {
    return formatBadgeParts(rule, availableDecks);
  }

  async function loadDecks(): Promise<void> {
    const [decks, cDecks] = await Promise.all([
      db.getAllDecks(),
      customDeckService.getAllCustomDecks(),
    ]);

    customDecks = cDecks;

    const dtMap = new Map<string, string[]>();
    const tags = new Set<string>();
    const deckList: { id: string; name: string }[] = [];
    for (const deck of decks) {
      const deckTags = studyTagsFor(deck, tagScope);
      dtMap.set(deck.id, deckTags);
      for (const tag of deckTags) tags.add(tag);
      deckList.push({ id: deck.id, name: deck.name });
    }
    deckTagMap = dtMap;
    availableTags = Array.from(tags).sort(naturalCompare);
    availableDecks = deckList.sort((a, b) => naturalCompare(a.name, b.name));
  }

  /** Reads everything again; an open card is reopened if its note changed, unless it is being edited. */
  export async function refresh(): Promise<void> {
    if (loading) return;
    const before = openCard;
    await loadDecks();
    await reloadCards();
    const now = openCard;
    if (!before || !now || before.id !== now.id || editor?.hasChanges()) return;
    if (before.front !== now.front || before.back !== now.back || before.notes !== now.notes) await openEditor(now, true);
  }

  onMount(async () => {
    activeDocument.addEventListener("click", handleDocClickPopover);
    activeDocument.addEventListener("click", handleOutsideClick);
    // Exam validity is profile-relative; one bulk lookup keys it per deck.
    try {
      const contexts = await db.getDeckExamContexts();
      examContexts = new Map(
        contexts.map((c) => [
          c.deckId,
          { examEnabled: c.examEnabled, typedGrading: c.typedGrading },
        ])
      );
    } catch (e) {
      console.warn("Loading exam contexts failed:", e);
    }
    // Periodically refresh "now" so buried_until expiry visibly clears the
    // "Buried" badge in long-lived manager sessions without requiring a
    // user action.
    nowTickTimer = window.setInterval(() => {
      nowTick = Date.now();
    }, 30_000);
    try {
      if (onCleanupOrphans) {
        try {
          await onCleanupOrphans();
        } catch (e) {
          console.warn("Orphan deck cleanup failed:", e);
        }
      }

      await loadDecks();
      await reloadCards();
      if (initialCustomDeckId) await openCustomScope(initialCustomDeckId);
      const first = initialCardId ? allFlashcards.find((card) => card.id === initialCardId) : undefined;
      if (first) await openEditor(first);
      if (initialEditTarget?.kind === "manual") {
        const cardIds = await db.getFlashcardIdsForCustomDeck(initialEditTarget.id);
        originalDeckCards = new Set(cardIds);
        selectedIds = new Set(cardIds);
      }
    } finally {
      loading = false;
    }
  });

  onDestroy(() => {
    activeDocument.removeEventListener("click", handleOutsideClick);
    activeDocument.removeEventListener("click", handleDocClickPopover);
    window.clearTimeout(searchDebounce);
    if (nowTickTimer !== null) {
      window.clearInterval(nowTickTimer);
      nowTickTimer = null;
    }
  });

  // Clean up selection when filter or search changes
  $: {
    if (sortedFlashcards) {
      const visibleIds = new Set(sortedFlashcards.map((c) => c.id));
      const newSelected = new Set<string>();
      for (const id of selectedIds) {
        if (visibleIds.has(id)) {
          newSelected.add(id);
        }
      }
      if (newSelected.size !== selectedIds.size) {
        selectedIds = newSelected;
        selectAll =
          selectedIds.size === sortedFlashcards.length &&
          sortedFlashcards.length > 0;
      }
    }
  }
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<div class="decks-flashcard-manager" class:decks-fm-editing={openCard !== null}>
  {#if loading}
    <div class="decks-fm-loading">{m.loadingFlashcards}</div>
  {:else}
    <div class="decks-fm-main">
      {#if isEditMode}
        <div class="decks-fm-target">
          <span class="decks-fm-target-label">{m.editLabel}</span>
          <strong class="decks-fm-target-name" dir="auto">{editingCustomDeckName}</strong>
          <button type="button" title={m.discardTooltip} on:click={cancelEdit}>{m.cancelButton}</button>
          <button
            type="button"
            class="mod-cta"
            disabled={!onCommitEdit}
            title={I18n.format(m.saveTooltip, { name: editingCustomDeckName ?? "" })}
            on:click={saveEdit}>{m.saveButton}</button
          >
        </div>
      {/if}

      <div class="decks-fm-bar" role="toolbar" aria-label={m.filters}>
        {#if customScope}
          <span class="decks-chip decks-chip-on">
            <span class="decks-chip-text" dir="auto">{customScope.name}</span>
            <button type="button" class="decks-chip-x" aria-label={m.removeFilter} on:click={() => (customScope = null)} use:icon={"x"}></button>
          </span>
        {/if}
        {#each chips as chip (chip.kind)}
          <span class="decks-pop-anchor">
            <span class="decks-chip" class:decks-chip-on={chip.value !== ""}>
              <button type="button" class="decks-chip-text" aria-expanded={popover === chip.kind} on:click={() => togglePopover(chip.kind)}>
                {#if !chip.value}<span class="decks-chip-icon" use:icon={"chevron-down"}></span>{/if}
                <span dir="auto">{chip.value ? `${chip.name}: ${chip.value}` : chip.name}</span>
              </button>
              {#if chip.value}
                <button type="button" class="decks-chip-x" aria-label={m.removeFilter} on:click={() => setQuick(chip.kind, null)} use:icon={"x"}></button>
              {/if}
            </span>
            {#if popover === chip.kind}
              {#if chip.kind === "deck"}
                <ChoicePopover
                  groups={[{ items: availableDecks.map((deck) => ({ value: deck.id, label: deck.name })) }]}
                  chosen={chosenDecks}
                  label={m.columnDeck}
                  searchLabel={t.deckList.filterPlaceholder}
                  empty={m.noCardsMatch}
                  onChange={(ids) => setQuick("deck", valuesRule("deck", ids))}
                  onClose={() => (popover = null)}
                />
              {:else if chip.kind === "tag"}
                <ChoicePopover
                  groups={[
                    { label: t.cardBrowser.yourTags, items: tagCounts.own.map(({ tag, count }) => ({ value: tag, label: `#${tag}`, count })) },
                    { label: t.cardBrowser.fromNotes, items: tagCounts.note.map(({ tag, count }) => ({ value: tag, label: `#${tag}`, count })) },
                  ]}
                  chosen={chosenTags}
                  label={t.cardBrowser.filterByTag}
                  searchLabel={t.cardBrowser.findTag}
                  empty={t.cardBrowser.noTags}
                  onChange={(tags) => setQuick("tag", valuesRule("tag", tags))}
                  onClose={() => (popover = null)}
                />
              {:else}
                <ChoicePopover
                  groups={[{ items: stateChoices }]}
                  chosen={chosenState}
                  label={m.columnState}
                  empty=""
                  single
                  onChange={([choice]) => setQuick("state", choice ? STATE_RULES[choice] : null)}
                  onClose={() => (popover = null)}
                />
              {/if}
            {/if}
          </span>
        {/each}
        {#each otherRules as { rule, index } (index)}
          {@const parts = badgeParts(rule)}
          <span class="decks-chip decks-chip-on">
            <span class="decks-chip-text" dir="auto">{parts.key ? `${parts.key}: ` : ""}{parts.value}</span>
            <button type="button" class="decks-chip-x" aria-label={m.removeFilterAria} on:click={() => removeRule(index)} use:icon={"x"}></button>
          </span>
        {/each}
        <span class="decks-pop-anchor">
          <span class="decks-chip">
            <button type="button" class="decks-chip-text" aria-expanded={popover === "filter"} on:click={() => togglePopover("filter")}>{m.filterButton}</button>
          </span>
          {#if popover === "filter"}
            <div class="decks-pop decks-pop-wide">
              <FilterBuilder
                {filterDefinition}
                {availableDecks}
                {availableTags}
                availableCardTags={allTags}
                previewCount={ruleFilteredFlashcards.length}
                onChange={(def) => {
                  filterDefinition = def;
                }}
              />
            </div>
          {/if}
        </span>

        <span class="decks-fm-count">
          {#if narrowed}
            {I18n.format(m.footerShowingOf, { shown: sortedFlashcards.length, total: allFlashcards.length })}
          {:else}
            {I18n.format(m.footerTotal, { total: allFlashcards.length })}
          {/if}
        </span>
        <span class="decks-pop-anchor decks-pop-anchor-end">
          <span class="decks-chip">
            <button type="button" class="decks-chip-text" aria-expanded={popover === "columns"} on:click={() => togglePopover("columns")}>
              <span class="decks-chip-icon" use:icon={"columns-3"}></span>{t.cardBrowser.columns}
            </button>
          </span>
          {#if popover === "columns"}
            <ChoicePopover
              groups={[{ items: OPTIONAL_COLUMNS.map((value) => ({ value, label: COLUMN_LABELS[value] })) }]}
              chosen={extraColumns}
              label={t.cardBrowser.columns}
              empty=""
              onChange={setColumns}
              onClose={() => (popover = null)}
            />
          {/if}
        </span>
        <DocInfoButton path="organizing/flashcard-manager" />
        {#if !isEditMode}
          <button type="button" class="clickable-icon" aria-label={t.deckList.moreActions} aria-haspopup="menu" on:click={showListMenu} use:icon={"more-horizontal"}></button>
        {/if}
      </div>

      {#if saveAsDeckMode === "filter" && !isEditMode}
        <div class="decks-fm-target">
          <input
            type="text"
            class="decks-fm-target-name"
            placeholder={m.filterDeckNamePlaceholder}
            aria-label={m.filterDeckNamePlaceholder}
            bind:value={saveAsDeckName}
            on:keydown={(e) => {
              if (e.key === "Enter") void confirmSaveAs();
              if (e.key === "Escape") cancelSaveAs();
            }}
          />
          <button type="button" on:click={cancelSaveAs}>{m.cancelButton}</button>
          <button type="button" class="mod-cta" disabled={!saveAsDeckName.trim()} on:click={confirmSaveAs}>{m.saveButton}</button>
        </div>
      {/if}

      {#if selectedCount > 0 && !isEditMode}
        <div class="decks-fm-bulk" role="toolbar" aria-label={m.bulkActions}>
          <strong class="decks-fm-bulk-count">{I18n.format(m.selectedCount, { count: selectedCount })}</strong>
          <span class="decks-pop-anchor">
            <button type="button" aria-expanded={popover === "tagCards"} on:click={() => togglePopover("tagCards")}>
              <span class="decks-chip-icon" use:icon={"tag"}></span>{t.cardBrowser.tag}
            </button>
            {#if popover === "tagCards"}
              <CardTagPicker
                cards={selectedCardsLive}
                tags={allTags}
                onSave={(change) => tagCards(selectedCardsLive, change)}
                onClose={() => (popover = null)}
              />
            {/if}
          </span>
          <button type="button" on:click={handleBulkSuspendOrUnsuspend}>
            <span class="decks-chip-icon" use:icon={"pause"}></span>{allSelectedSuspended ? t.review.unsuspend : t.review.suspend}
          </button>
          <button type="button" on:click={handleBulkBuryOrUnbury}>
            <span class="decks-chip-icon" use:icon={"moon"}></span>{allSelectedBuried ? t.review.unbury : t.review.bury}
          </button>
          <div class="decks-fm-deck-dropdown-container" bind:this={customDeckDropdownEl}>
            <button type="button" aria-expanded={customDeckDropdownOpen} on:click={toggleCustomDeckDropdown}>
              <span class="decks-chip-icon" use:icon={"layers"}></span>{m.addToCustomDeck}
            </button>
            {#if customDeckDropdownOpen}
              <!-- svelte-ignore a11y-no-static-element-interactions -->
              <div class="decks-fm-deck-dropdown" on:click|stopPropagation>
                {#each customDecks.filter((d) => d.deckType !== "filter") as deck (deck.id)}
                  <button type="button" class="decks-fm-dropdown-option" on:click={() => handleAddToExistingDeck(deck.id)}>{deck.name}</button>
                {/each}
                {#if !showNewDeckInput}
                  <button
                    type="button"
                    class="decks-fm-dropdown-option decks-fm-dropdown-new"
                    on:click={() => {
                      showNewDeckInput = true;
                    }}>{m.createNewDeckOption}</button
                  >
                {:else}
                  <div class="decks-fm-new-deck-input">
                    <input
                      type="text"
                      placeholder={m.newDeckPlaceholder}
                      bind:value={newDeckName}
                      on:keydown={(e) => e.key === "Enter" && handleCreateNewDeck()}
                    />
                    <button type="button" class="mod-cta" on:click={handleCreateNewDeck} disabled={!newDeckName.trim()}>{m.createButton}</button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
          <button type="button" class="clickable-icon" aria-label={t.deckList.moreActions} aria-haspopup="menu" on:click={showBulkMenu} use:icon={"more-horizontal"}></button>
          <button type="button" class="decks-fm-bulk-clear" on:click={clearSelection}>{m.selectNone}</button>
        </div>
      {/if}

      <div class="decks-fm-table-container" class:decks-fm-resizing={resizingColumn !== null}>
        <div class="decks-fm-table" style="--decks-fm-grid: {gridTemplate}; --decks-fm-width: {tableWidth}px;">
          <div class="decks-fm-table-header">
            <div class="decks-fm-cell decks-fm-col-check">
              <input type="checkbox" aria-label={m.selectAll} checked={selectAll} on:change={toggleSelectAll} />
            </div>
            {#each dataColumns as column (column)}
              <div
                class="decks-fm-cell decks-fm-col-sortable"
                role="button"
                tabindex="0"
                on:click={() => toggleSort(sortOf(column))}
                on:keydown={(e) => e.key === "Enter" && toggleSort(sortOf(column))}
              >
                {COLUMN_LABELS[column]}
                {#if sortColumn === sortOf(column)}<span class="decks-fm-sort-glyph">{sortDirection === "asc" ? "↑" : "↓"}</span>{/if}
                <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                <div
                  class="decks-fm-col-resize-handle"
                  role="separator"
                  tabindex="-1"
                  on:pointerdown={(e) => handleResizeStart(column, e)}
                  on:click|stopPropagation
                ></div>
              </div>
            {/each}
          </div>

          {#each displayedFlashcards as card (card.id)}
            <div
              class="decks-fm-table-row"
              class:decks-fm-row-selected={selectedIds.has(card.id) || openCard?.id === card.id}
              role="row"
              tabindex="0"
              on:click={(e) => onRowClick(card, e)}
              on:contextmenu={(e) => showCardMenu(card, e)}
              on:keydown={(e) => e.key === "Enter" && e.target === e.currentTarget && onRowClick(card, e)}
            >
              <!-- svelte-ignore a11y-no-static-element-interactions -->
              <div class="decks-fm-cell decks-fm-col-check" on:click|stopPropagation>
                <input type="checkbox" aria-label={t.cardBrowser.select} checked={selectedIds.has(card.id)} on:change={() => toggleSelection(card.id)} />
              </div>
              {#each dataColumns as column (column)}
                {#if column === "cardTags"}
                  <div class="decks-fm-cell decks-fm-col-cardtags" title={allCardTags(card).map((tag) => `#${tag}`).join(" ")}>
                    {#each card.ownTags ?? [] as tag (tag)}<span class="decks-ctag decks-ctag-own" dir="auto">#{tag}</span>{/each}
                    {#each card.tags as tag (tag)}<span class="decks-ctag" dir="auto">#{tag}</span>{/each}
                  </div>
                {:else if column === "health"}
                  {@const health = cardHealthFor(card)}
                  <div class="decks-fm-cell decks-fm-col-health">
                    {#if health.examIssue}
                      <span class="decks-fm-health-badge decks-fm-health-invalid-exam" title={examIssueTooltip(health.examIssue)}>
                        {health.examIssue.kind === "invalid-question" ? t.exam.invalidQuestionBadge : t.exam.answerTooLongBadge}
                      </span>
                    {/if}
                    {#if health.isLeech}
                      <span class="decks-fm-health-badge decks-fm-health-leech" title={I18n.format(m.leechTooltip, { count: card.lapses })}>{m.badgeLeech}</span>
                    {/if}
                    {#if health.isDense}
                      <span class="decks-fm-health-badge decks-fm-health-dense" title={I18n.format(m.denseTooltip, { count: card.back.length })}>{m.badgeDense}</span>
                    {/if}
                    {#if !health.isLeech && !health.isDense && !health.examIssue}
                      <span class="decks-fm-muted" title={m.healthyTooltip}>{m.badgeHealthy}</span>
                    {/if}
                  </div>
                {:else if column === "state"}
                  <div class="decks-fm-cell">
                    {#if isCardSuspended(card)}
                      <span class="decks-fm-muted" title={m.suspendedTooltip}>{m.suspendedBadge}</span>
                    {:else if isCardBuried(card, nowTick)}
                      <span class="decks-fm-muted" title={I18n.format(m.buriedUntilTooltip, { date: card.buriedUntil ?? "" })}>{m.buriedBadge}</span>
                    {:else}
                      {card.state === "new" ? m.badgeNew : m.badgeReview}
                    {/if}
                  </div>
                {:else if column === "dueDate"}
                  <div class="decks-fm-cell decks-fm-due-{dueToneOf(card, nowTick) || 'later'}">{dueText(card)}</div>
                {:else if column === "front"}
                  <div class="decks-fm-cell decks-fm-col-front" title={cellText(card, column) || null} dir="auto">
                    <span use:titleText={{ text: card.front, render: renderTitle }}></span>
                  </div>
                {:else if column === "breadcrumb"}
                  <div class="decks-fm-cell" title={card.breadcrumb} dir="auto">
                    {#each splitBreadcrumb(card.breadcrumb) as part, i (i)}{i > 0 ? " › " : ""}<span
                        use:titleText={{ text: part, render: renderTitle }}
                      ></span>{/each}
                  </div>
                {:else}
                  {@const text = cellText(card, column)}
                  <div class="decks-fm-cell" title={text} dir="auto">{truncate(text, 160)}</div>
                {/if}
              {/each}
            </div>
          {:else}
            <p class="decks-fm-loading">{allFlashcards.length === 0 ? m.noCardsYet : m.noCardsMatch}</p>
          {/each}
          {#if hasMore}
            <button type="button" class="decks-fm-load-more" on:click={loadMore}>
              {I18n.format(m.loadMore, { remaining: sortedFlashcards.length - displayLimit })}
            </button>
          {/if}
        </div>
      </div>
    </div>

    {#if openCard && editorSetup}
      {@const card = openCard}
      <aside class="decks-fm-pane">
        {#key editorKey}
          <CardEditor
            bind:this={editor}
            {card}
            {app}
            setup={editorSetup}
            tags={allTags}
            position={openPosition}
            total={sortedFlashcards.length}
            deckName={availableDecks.find((deck) => deck.id === card.deckId)?.name ?? ""}
            due={dueText(card)}
            dueTone={dueToneOf(card, nowTick)}
            onSaved={onCardSaved}
            onTag={(change) => tagCards([card], change)}
            onPrevious={() => step(-1)}
            onNext={() => step(1)}
            onOpenNote={() => void openNote(card)}
            onMenu={(event) => showCardMenu(card, event)}
            onClose={closeEditor}
          />
        {/key}
      </aside>
    {/if}
  {/if}
</div>

<style>
  .decks-flashcard-manager {
    container-type: inline-size;
    display: flex;
    height: 100%;
    min-height: 0;
  }
  .decks-fm-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--size-4-2);
    padding: var(--size-4-4) var(--size-4-4) 0;
  }
  .decks-fm-pane {
    flex: 0 0 clamp(340px, 34%, 520px);
    min-width: 0;
    border-inline-start: 1px solid var(--background-modifier-border);
  }
  /* Too narrow for both: the card covers the list. */
  @container (max-width: 820px) {
    .decks-fm-editing .decks-fm-main {
      display: none;
    }
    .decks-fm-pane {
      flex: 1;
      border: none;
    }
    .decks-fm-pane :global(.decks-edit-back) {
      display: flex;
    }
    .decks-fm-pane :global(.decks-edit-close) {
      display: none;
    }
  }
  .decks-fm-loading {
    margin: 0;
    padding: 40px;
    text-align: center;
    color: var(--text-muted);
  }
  .decks-fm-bar,
  .decks-fm-bulk,
  .decks-fm-target {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--size-4-2);
  }
  .decks-fm-count {
    margin-inline-start: auto;
    font-size: var(--font-ui-small);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }
  .decks-fm-target-label {
    font-size: var(--font-ui-small);
    color: var(--text-muted);
  }
  .decks-fm-target-name {
    flex: 1;
    min-width: 0;
  }
  .decks-fm-bulk {
    padding: var(--size-4-2) var(--size-4-3);
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--interactive-accent) 14%, transparent);
  }
  .decks-fm-bulk button:not(.decks-fm-dropdown-option) {
    gap: var(--size-2-2);
  }
  .decks-fm-bulk-count {
    font-size: var(--font-ui-small);
    margin-inline-end: var(--size-4-1);
  }
  .decks-fm-bulk-clear {
    margin-inline-start: auto;
  }
  .decks-fm-deck-dropdown-container {
    position: relative;
  }
  .decks-fm-deck-dropdown {
    position: absolute;
    top: calc(100% + 4px);
    inset-inline-start: 0;
    z-index: 100;
    min-width: 220px;
    max-height: 50vh;
    overflow-y: auto;
    padding: var(--size-2-2);
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-m);
    box-shadow: var(--shadow-s);
  }
  .decks-fm-deck-dropdown .decks-fm-dropdown-option {
    display: block;
    width: 100%;
    text-align: start;
    background: none;
    box-shadow: none;
  }
  .decks-fm-deck-dropdown .decks-fm-dropdown-option:hover {
    background: var(--background-modifier-hover);
  }
  .decks-fm-deck-dropdown .decks-fm-dropdown-new {
    color: var(--text-accent);
  }
  .decks-fm-new-deck-input {
    display: flex;
    gap: var(--size-2-2);
    padding: var(--size-2-2);
  }
  .decks-fm-table-container {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .decks-fm-table {
    min-width: var(--decks-fm-width);
    padding-bottom: var(--size-4-4);
  }
  .decks-fm-table-header,
  .decks-fm-table-row {
    display: grid;
    grid-template-columns: var(--decks-fm-grid);
    gap: 8px;
    padding: 0 var(--size-4-2);
    border-bottom: 1px solid var(--background-modifier-border);
    font-size: var(--font-ui-small);
  }
  .decks-fm-table-header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--background-primary);
    font-weight: var(--font-semibold);
    color: var(--text-muted);
  }
  .decks-fm-table-row {
    cursor: pointer;
  }
  .decks-fm-table-row:hover {
    background: var(--background-modifier-hover);
  }
  .decks-fm-table-row:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }
  .decks-fm-row-selected,
  .decks-fm-row-selected:hover {
    background: color-mix(in srgb, var(--interactive-accent) 14%, transparent);
  }
  .decks-fm-cell {
    min-width: 0;
    padding: var(--size-4-2) 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .decks-fm-col-front {
    font-weight: var(--font-medium);
  }
  .decks-fm-col-check {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .decks-fm-col-check input {
    margin: 0;
  }
  .decks-fm-col-sortable {
    position: relative;
    cursor: pointer;
    user-select: none;
  }
  .decks-fm-col-sortable:hover {
    color: var(--text-normal);
  }
  .decks-fm-col-resize-handle {
    position: absolute;
    top: 0;
    right: 0;
    width: 5px;
    height: 100%;
    cursor: col-resize;
  }
  .decks-fm-col-resize-handle:hover {
    background: var(--interactive-accent);
  }
  .decks-fm-resizing {
    cursor: col-resize;
    user-select: none;
  }
  .decks-fm-col-cardtags,
  .decks-fm-col-health {
    display: flex;
    align-items: center;
    gap: var(--size-2-2);
  }
  .decks-fm-muted {
    color: var(--text-muted);
  }
  .decks-fm-health-badge {
    padding: 1px 6px;
    border-radius: 8px;
    font-size: var(--font-ui-smaller);
    color: var(--text-on-accent);
  }
  .decks-fm-health-leech {
    background: var(--color-red);
  }
  .decks-fm-health-dense {
    background: var(--color-orange);
  }
  .decks-fm-health-invalid-exam {
    background: var(--color-purple, var(--color-red));
  }
  .decks-fm-load-more {
    display: block;
    margin: var(--size-4-4) auto 0;
  }
</style>
