<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { Component, MarkdownRenderer, setIcon, Setting } from "obsidian";
  import { setCodeText } from "../../utils/rich-text";
  import type { App } from "obsidian";
  import type { Flashcard } from "../../database/types";
  import type { FlashcardEdits, EditResult } from "../../services/FlashcardWriter";
  import { I18n, splitBreadcrumb, type CardTagChange, type RefactorDebugInfo, type RefactorFieldSet } from "@decks/core";
  import { applyMarkdownFormat, insertImage, insertText, type MarkdownFormat, type TextEdit } from "../../utils/markdown-format";
  import CardTagPicker from "./CardTagPicker.svelte";
  import type { CardEditorSetup } from "./card-editor-types";
  import FieldStack from "../FieldStack.svelte";
  import AiPromptComposer from "../AiPromptComposer.svelte";
  import { buildModelOptions } from "../../utils/ai-model-options";
  import {
    type ContextItem,
    buildComposerRequest,
    savePastedImage,
    IMAGE_EXTENSIONS,
  } from "../../utils/attachments";
  import { FilePickerModal } from "../../utils/file-picker";
  import { isReverseCard, reverseFieldDefs } from "../../utils/reverse-card";
  import { buildInlineLine, hasClozeDeletion, validateInlineEdit, type InlineCardEdit } from "@decks/core";
  import { inlineRefusalSegments, type InlineEditSource } from "../../utils/inline-edit";
  import { titleText } from "../../utils/title-text";

  export let card: Flashcard;
  export let app: App;
  export let setup: CardEditorSetup;
  /** The card was written to its note; `front` finds it again when its front changed. */
  export let onSaved: (front: string) => Promise<void>;
  /** Every tag in the collection, for the tag picker. */
  export let tags: string[] = [];
  export let onTag: (change: CardTagChange) => Promise<void>;
  /** The card's place in the list: 1-based, 0 when the list no longer shows it. */
  export let position = 0;
  export let total = 0;
  export let onPrevious: () => void;
  export let onNext: () => void;
  export let onOpenNote: () => void;
  export let onMenu: (event: MouseEvent) => void;
  export let onClose: () => void;
  export let deckName = "";
  export let due = "";
  export let dueTone = "";

  const { aiEnabled, aiProvider, defaultModel, onModelChange, onRefactor, onSplit, templateColumns, inlineSource } = setup;
  const s = I18n.t.cardBrowser;
  const m = I18n.t.manager;

  const markdown = new Component();
  markdown.load();
  onDestroy(() => markdown.unload());

  function renderMarkdown(source: string, el: HTMLElement): void {
    MarkdownRenderer.render(app, source, el, card.sourceFile, markdown).catch((error: Error) => {
      console.error("Error rendering markdown:", error);
      el.textContent = source;
    });
  }

  // Per-prompt model picker: defaults to the global model, overrides this run only.
  const modelOptions = buildModelOptions(aiProvider, defaultModel);
  let selectedModel = defaultModel;
  $: if (selectedModel && selectedModel !== defaultModel) onModelChange(selectedModel);

  // Card types whose source format can be split into multiple cards. A reverse
  // card is its note's card read backwards, so it is never split.
  const SPLITTABLE = new Set(["header-paragraph", "table", "cloze"]);
  $: splitAvailable = SPLITTABLE.has(card.type) && !isReverseCard(card);
  let splitOn = false;
  $: if (!splitAvailable) splitOn = false;

  let refactorState: "idle" | "running" | "error" = "idle";
  let refactorError = "";
  // A stream of AI suggestions: a normal refactor (one full proposed card) or a
  // split (the card broken into several new cards).
  type Suggestion =
    | { id: number; kind: "refactor"; proposed: RefactorFieldSet; changed: string[] }
    | { id: number; kind: "split"; cards: RefactorFieldSet[] };
  let suggestions: Suggestion[] = [];
  let suggestionSeq = 0;

  // --- AI input state ---
  // The AI input block is fixed above the footer and hidden until the user
  // opens it.
  let aiOpen = false;
  let prompt = "";

  // Captured prompt + raw response from the last Generate (only when debug
  // logging is enabled — core attaches it). Shown in a collapsible panel.
  let lastDebug: RefactorDebugInfo | null = null;
  const sourceFileName = card.sourceFile.split("/").pop() ?? card.sourceFile;

  // Attached context shown as removable pills. The card's own source note is
  // attached by default; the user can remove it or add notes/images.
  let contexts: ContextItem[] = [
    { id: "source", kind: "note", path: card.sourceFile, label: sourceFileName },
  ];

  function addContext(kind: "note" | "image", path: string, label: string) {
    const id = `${kind}:${path}`;
    if (contexts.some((c) => c.id === id)) return;
    contexts = [...contexts, { id, kind, path, label }];
  }

  function removeContext(id: string) {
    contexts = contexts.filter((c) => c.id !== id);
  }

  // @-mention: notes referenced inline in the prompt. `mentionedAll` only grows;
  // a mention counts only while its @token is still present in the text.
  const mentionItems = app.vault
    .getMarkdownFiles()
    .map((f) => ({ path: f.path, label: f.basename }));
  let mentionedAll: ContextItem[] = [];
  $: activeMentions = mentionedAll.filter((m) => prompt.includes(`@${m.label}`));
  $: mentionLabels = activeMentions.map((m) => m.label);

  function addMention(item: { path: string; label: string }) {
    const id = `note:${item.path}`;
    if (mentionedAll.some((m) => m.id === id)) return;
    mentionedAll = [
      ...mentionedAll,
      { id, kind: "note", path: item.path, label: item.label },
    ];
  }

  async function pasteImages(files: File[]) {
    for (const file of files) {
      const saved = await savePastedImage(app, card.sourceFile, file);
      if (saved) addContext("image", saved.path, saved.name);
    }
  }

  function addNote() {
    new FilePickerModal(
      app,
      app.vault.getMarkdownFiles(),
      (f) => addContext("note", f.path, f.name),
      I18n.t.modals.editFlashcard.aiAddNote,
    ).open();
  }

  function addImage() {
    const images = app.vault
      .getFiles()
      .filter((f) => IMAGE_EXTENSIONS.includes(f.extension.toLowerCase()));
    new FilePickerModal(
      app,
      images,
      (f) => addContext("image", f.path, f.name),
      I18n.t.modals.editFlashcard.aiAddImage,
    ).open();
  }

  let saveState: "idle" | "saving" | "error" = "idle";
  let errorMessage = "";

  const isHeaderShaped =
    card.type === "header-paragraph" || card.type === "multiple-choice";
  let headerFront = isHeaderShaped ? card.front : "";
  let headerBody = isHeaderShaped ? card.back : "";
  let tableFront = card.type === "table" ? card.front : "";
  let tableBack = card.type === "table" ? card.back : "";
  let tableNotes = card.type === "table" ? (card.notes ?? "") : "";
  let clozeFront = card.type === "cloze" ? card.front : "";
  // An inline cloze with its deletions in the question keeps its answer on the line only.
  let clozeSentence = card.type === "cloze" ? (inlineSource ? inlineSource.split.back : card.back) : "";
  let inlineNotes = inlineSource?.split.notes ?? "";
  let bothDirections = inlineSource?.split.bidirectional ?? false;
  let itemText =
    card.type === "image-occlusion" ? extractImageOcclusionItem(card) : "";
  let spatialFront = card.type === "spatial" ? card.front : "";
  let spatialBack = card.type === "spatial" ? card.back : "";
  let spatialHint = card.type === "spatial" ? (card.hint ?? "") : "";

  // Template-bound table cards are edited as their raw row: one input per
  // column. Provided by the wrapper only when a template binds this card.
  const isTemplateMode = !!templateColumns;
  const columns: string[] = templateColumns ? [...templateColumns.cells] : [];
  const columnLabels: string[] = templateColumns
    ? templateColumns.headers
    : [];

  /** The field being typed in; the others are shown rendered. */
  let typing: string | null = null;
  let notesOpen = false;
  let tagging = false;
  /** A picker took the focus from the field, which stays open for what it brings back. */
  let picking = false;
  let input: HTMLTextAreaElement | null = null;

  function startTyping(key: string): void {
    if (saveState === "saving") return;
    if (key === "tableNotes") notesOpen = true;
    typing = key;
  }

  function focusInput(node: HTMLTextAreaElement) {
    input = node;
    node.focus();
    return {
      destroy() {
        if (input === node) input = null;
      },
    };
  }

  function onFieldFocusOut(event: FocusEvent): void {
    const zone = event.currentTarget;
    if (picking || (zone instanceof HTMLElement && event.relatedTarget instanceof Node && zone.contains(event.relatedTarget))) return;
    // A window that lost focus keeps its field open.
    if (!activeDocument.hasFocus()) return;
    typing = null;
  }

  async function apply(edit: TextEdit): Promise<void> {
    if (!typing) return;
    setFieldValue(typing, edit.text);
    await tick();
    input?.focus();
    input?.setSelectionRange(edit.from, edit.to);
  }

  /** A front and a table cell are one line in the note. */
  function multilineField(key: string): boolean {
    return key === "headerBody" || (key === "clozeSentence" && !inlineSource) || key === "spatialBack" || key === "spatialFront";
  }

  function format(kind: MarkdownFormat): void {
    if (!input || !typing) return;
    void apply(applyMarkdownFormat(input.value, input.selectionStart, input.selectionEnd, kind, multilineField(typing)));
  }

  /** Puts a file chosen in the picker into the field, as an embed or a link around the selection. */
  function insertFile(kind: "image" | "note"): void {
    const field = input;
    if (!field || !typing) return;
    const multiline = multilineField(typing);
    const { value, selectionStart: from, selectionEnd: to } = field;
    const files =
      kind === "image"
        ? app.vault.getFiles().filter((file) => IMAGE_EXTENSIONS.includes(file.extension.toLowerCase()))
        : app.vault.getMarkdownFiles();
    const ef = I18n.t.modals.editFlashcard;
    picking = true;
    const picker = new FilePickerModal(
      app,
      files,
      (file) => {
        const path = app.metadataCache.fileToLinktext(file, card.sourceFile);
        const selected = value.slice(from, to);
        const edit =
          kind === "image"
            ? insertImage(value, from, to, `![[${path}]]`, multiline)
            : insertText(value, from, to, selected ? `[[${path}|${selected}]]` : `[[${path}]]`);
        void apply(edit);
      },
      kind === "image" ? ef.aiAddImage : s.link,
    );
    const closed = picker.onClose.bind(picker);
    picker.onClose = () => {
      closed();
      picking = false;
      window.setTimeout(() => input?.focus(), 0);
    };
    picker.open();
  }

  async function onPaste(event: ClipboardEvent): Promise<void> {
    const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith("image/"));
    const field = input;
    if (!file || !field || !typing) return;
    event.preventDefault();
    const multiline = multilineField(typing);
    const { value, selectionStart: from, selectionEnd: to } = field;
    const saved = await savePastedImage(app, card.sourceFile, file);
    if (saved) await apply(insertImage(value, from, to, `![[${saved.name}]]`, multiline));
  }

  const TOOLS: { icon: string; label: string; block?: boolean; run: () => void }[] = [
    { icon: "bold", label: s.bold, run: () => format("bold") },
    { icon: "highlighter", label: s.highlight, run: () => format("highlight") },
    { icon: "code", label: s.inlineCode, run: () => format("code") },
    { icon: "square-code", label: s.codeBlock, block: true, run: () => format("codeBlock") },
    { icon: "sigma", label: s.formula, run: () => format("formula") },
    { icon: "image", label: s.image, run: () => insertFile("image") },
    { icon: "list", label: s.list, block: true, run: () => format("list") },
    { icon: "link", label: s.link, run: () => insertFile("note") },
  ];

  function icon(node: HTMLElement, name: string) {
    setIcon(node, name);
    return { update: (next: string) => setIcon(node, next) };
  }

  // Auto-grow a textarea to fit its content. `value` is passed so the action's
  // `update` re-runs when the field changes externally (e.g. accepting an AI
  // proposal). Uses setCssProps (not node.style) per the no-static-styles rule.
  function autoResize(node: HTMLTextAreaElement, _value: string) {
    const resize = () => {
      node.setCssProps({ height: "auto" });
      node.setCssProps({ height: `${node.scrollHeight}px` });
    };
    void tick().then(resize);
    node.addEventListener("input", resize);
    return {
      update() {
        void tick().then(resize);
      },
      destroy() {
        node.removeEventListener("input", resize);
      },
    };
  }

  // Render markdown content into a node (used for AI suggestion text). Re-renders
  // on update when the proposed content changes.
  function renderMd(node: HTMLElement, content: string) {
    node.empty();
    renderMarkdown(content, node);
    return {
      update(next: string) {
        node.empty();
        renderMarkdown(next, node);
      },
    };
  }

  function bindImagePreview(node: HTMLElement, source: string) {
    void tick().then(() => {
      node.empty();
      renderMarkdown(source, node);
    });
    return { destroy() {} };
  }

  function extractImageOcclusionItem(c: Flashcard): string {
    if (c.type !== "image-occlusion" || c.clozeOrder === null) return "";
    const lines = c.back.split("\n");
    const items: string[] = [];
    for (const line of lines) {
      const m = /^\s*\d+\.\s+(.+)$/.exec(line);
      if (m) items.push(m[1]);
    }
    return items[c.clozeOrder] ?? c.clozeText ?? "";
  }

  $: typeLabel = inlineSource ? I18n.t.inlineCards.editType : labelFor(card.type);
  function labelFor(type: Flashcard["type"]): string {
    switch (type) {
      case "header-paragraph":
        return "Header-paragraph";
      case "multiple-choice":
        return "Multiple choice";
      case "table":
        return "Table";
      case "cloze":
        return "Cloze";
      case "image-occlusion":
      case "image-occlusion-v2":
        return "Image occlusion";
      case "spatial":
        return "Spatial";
    }
  }

  $: clozeValid =
    card.type !== "cloze" || hasClozeDeletion(clozeSentence);
  // A reverse card's back is its note's heading.
  $: headerValid =
    card.type !== "header-paragraph" ||
    (isReverseCard(card) ? headerBody : headerFront).trim().length > 0;
  $: itemValid =
    card.type !== "image-occlusion" || itemText.trim().length > 0;
  $: spatialValid =
    card.type !== "spatial" ||
    (spatialFront.trim().length > 0 && spatialBack.trim().length > 0);
  // A table row with an empty first or second cell is dropped on the next sync.
  $: columnValid =
    !isTemplateMode ||
    ((columns[0] ?? "").trim().length > 0 && (columns[1] ?? "").trim().length > 0);
  $: tableValid =
    card.type !== "table" ||
    isTemplateMode ||
    (tableFront.trim().length > 0 && tableBack.trim().length > 0);
  // The line as it will be written, in the note's own orientation, and why it can't be.
  $: inlineEdit = inlineSource ? currentInlineEdit(tableFront, tableBack, tableNotes, clozeFront, clozeSentence, inlineNotes, bothDirections) : null;
  $: inlineRefusal = inlineSource && inlineEdit ? validateInlineEdit(inlineEdit, inlineSource.delimiters) : null;
  $: inlinePreview = inlineSource && inlineEdit ? buildInlineLine(inlineSource.line, inlineEdit, inlineSource.delimiters, null) : "";
  // The direction switch, as an Obsidian setting row.
  function bothDirectionsSetting(node: HTMLElement, twoWay: string) {
    const t = I18n.t.inlineCards;
    const setting = new Setting(node).setName(t.bothDirections);
    setCodeText(setting.descEl, t.bothDirectionsDesc, { twoWay });
    setting.addToggle((toggle) => toggle.setValue(bothDirections).onChange((value) => (bothDirections = value)));
  }

  function currentInlineEdit(
    front: string, back: string, notes: string, cFront: string, cSentence: string, cNotes: string, both: boolean,
  ): InlineCardEdit {
    if (card.type === "cloze") return { question: cFront, answer: cSentence, notes: cNotes, bidirectional: both };
    const reverse = isReverseCard(card);
    return { question: reverse ? back : front, answer: reverse ? front : back, notes, bidirectional: both };
  }

  $: canSave =
    changed &&
    !inlineRefusal &&
    saveState !== "saving" &&
    clozeValid &&
    headerValid &&
    itemValid &&
    spatialValid &&
    columnValid &&
    tableValid;

  // A map Svelte tracks, so a field written by an AI suggestion shows at once.
  $: fieldValues = {
    headerFront,
    headerBody,
    tableFront,
    tableBack,
    tableNotes,
    clozeFront,
    clozeSentence,
    inlineNotes,
    itemText,
    spatialFront,
    spatialBack,
    spatialHint,
  } as Record<string, string>;

  /** What a save would write, to know whether anything was typed. */
  $: written = JSON.stringify([fieldValues, columns, bothDirections]);
  const initial = JSON.stringify([
    { headerFront, headerBody, tableFront, tableBack, tableNotes, clozeFront, clozeSentence, inlineNotes, itemText, spatialFront, spatialBack, spatialHint },
    columns,
    bothDirections,
  ]);
  $: changed = written !== initial;

  export function hasChanges(): boolean {
    return changed;
  }

  async function handleSave() {
    if (!canSave) return;
    saveState = "saving";
    errorMessage = "";
    try {
      const edits = buildEdits();
      const result = await setup.onSave(edits);
      if (result.ok) {
        await onSaved("front" in edits ? edits.front : card.front);
        saveState = "idle";
        return;
      }
      saveState = "error";
      errorMessage = result.failure.message;
    } catch (e) {
      saveState = "error";
      errorMessage = e instanceof Error ? e.message : String(e);
    }
  }

  function buildEdits(): FlashcardEdits {
    if (card.type === "header-paragraph") {
      return { type: "header-paragraph", front: headerFront, back: headerBody };
    }
    if (card.type === "multiple-choice") {
      return { type: "multiple-choice", front: headerFront, back: headerBody };
    }
    if (card.type === "table") {
      if (isTemplateMode) {
        return {
          type: "table",
          front: columns[0] ?? "",
          back: columns[1] ?? "",
          notes: columns[2] ?? "",
          columns,
        };
      }
      if (inlineSource) {
        return { type: "table", front: tableFront, back: tableBack, notes: tableNotes, bidirectional: bothDirections };
      }
      return { type: "table", front: tableFront, back: tableBack, notes: tableNotes };
    }
    if (card.type === "cloze") {
      if (inlineSource) {
        return { type: "cloze", front: clozeFront, sentence: clozeSentence, notes: inlineNotes, bidirectional: bothDirections };
      }
      return { type: "cloze", front: clozeFront, sentence: clozeSentence };
    }
    if (card.type === "spatial") {
      return { type: "spatial", front: spatialFront, back: spatialBack, hint: spatialHint };
    }
    return { type: "image-occlusion", listItem: itemText };
  }

  interface FieldDef {
    key: string;
    label: string;
    isFront?: boolean;
    // Corresponding key in the core RefactorFieldSet for this card type.
    refKey: string;
  }
  $: fields = isReverseCard(card) ? reverseFieldDefs(computeFields(card)) : computeFields(card);
  function computeFields(c: Flashcard): FieldDef[] {
    const ef = I18n.t.modals.editFlashcard;
    if (c.type === "header-paragraph" || c.type === "multiple-choice") {
      return [
        { key: "headerFront", label: ef.fieldHeader, isFront: true, refKey: "front" },
        { key: "headerBody", label: ef.fieldBody, refKey: "back" },
      ];
    }
    if (c.type === "table") {
      return [
        { key: "tableFront", label: ef.fieldFront, isFront: true, refKey: "front" },
        { key: "tableBack", label: ef.fieldBack, refKey: "back" },
        { key: "tableNotes", label: ef.fieldNotes, refKey: "notes" },
      ];
    }
    if (c.type === "cloze" && inlineSource) {
      return [
        { key: "clozeFront", label: ef.fieldFront, isFront: true, refKey: "front" },
        { key: "clozeSentence", label: ef.fieldBack, refKey: "sentence" },
        { key: "inlineNotes", label: ef.fieldNotes, refKey: "notes" },
      ];
    }
    if (c.type === "cloze") {
      return [
        { key: "clozeFront", label: ef.fieldHeader, isFront: true, refKey: "front" },
        { key: "clozeSentence", label: ef.fieldBody, refKey: "sentence" },
      ];
    }
    if (c.type === "spatial") {
      return [
        { key: "spatialFront", label: ef.fieldFront, isFront: true, refKey: "front" },
        { key: "spatialBack", label: ef.fieldBack, refKey: "back" },
        { key: "spatialHint", label: ef.fieldHint, refKey: "hint" },
      ];
    }
    return [{ key: "itemText", label: ef.fieldBody, refKey: "listItem" }];
  }

  function currentFieldSet(): RefactorFieldSet {
    if (card.type === "header-paragraph" || card.type === "multiple-choice") {
      // The AI refactor layer has no question shape; the raw task-list body
      // refactors like any header card body.
      return { type: "header-paragraph", front: headerFront, back: headerBody };
    }
    if (card.type === "table") {
      return { type: "table", front: tableFront, back: tableBack, notes: tableNotes };
    }
    if (card.type === "cloze") {
      return { type: "cloze", front: clozeFront, sentence: clozeSentence };
    }
    if (card.type === "spatial") {
      return { type: "spatial", front: spatialFront, back: spatialBack, hint: spatialHint };
    }
    return { type: "image-occlusion", listItem: itemText };
  }

  async function handleRefactor() {
    if (refactorState === "running") return;
    refactorState = "running";
    refactorError = "";
    try {
      const { instructions, sourceContext, images } = await buildComposerRequest(
        app,
        card,
        prompt,
        contexts,
        activeMentions,
      );
      const result = await onRefactor(currentFieldSet(), {
        instructions,
        sourceContext,
        images,
        split: splitOn,
        model: selectedModel,
      });
      lastDebug = result.debug ?? null;
      refactorState = "idle";
      if (splitOn) {
        const cards = result.splitCards ?? [];
        if (cards.length === 0) {
          refactorError = I18n.t.modals.editFlashcard.aiNoChanges;
          refactorState = "error";
          return;
        }
        suggestions = [
          ...suggestions,
          { id: ++suggestionSeq, kind: "split", cards },
        ];
        return;
      }
      if (result.proposals.length === 0) {
        refactorError = I18n.t.modals.editFlashcard.aiNoChanges;
        refactorState = "error";
        return;
      }
      suggestions = [
        ...suggestions,
        {
          id: ++suggestionSeq,
          kind: "refactor",
          proposed: result.proposed,
          changed: result.proposals.map((p) => p.key),
        },
      ];
    } catch (e) {
      lastDebug = (e as { debug?: RefactorDebugInfo }).debug ?? lastDebug;
      refactorState = "error";
      refactorError = e instanceof Error ? e.message : String(e);
    }
  }

  function dismissSuggestion(id: number) {
    suggestions = suggestions.filter((s) => s.id !== id);
  }

  function acceptSuggestion(
    suggestion: Extract<Suggestion, { kind: "refactor" }>,
  ) {
    for (const refKey of suggestion.changed) {
      const field = fields.find((f) => f.refKey === refKey);
      if (field) setFieldValue(field.key, proposedValueFor(suggestion.proposed, refKey));
    }
    dismissSuggestion(suggestion.id);
  }

  function toggleSplit() {
    splitOn = !splitOn;
  }

  async function acceptSplit(
    suggestion: Extract<Suggestion, { kind: "split" }>,
  ) {
    if (refactorState === "running") return;
    refactorState = "running";
    refactorError = "";
    try {
      const result = await onSplit(suggestion.cards);
      refactorState = "idle";
      if (result.ok) {
        await onSaved(card.front);
      } else {
        refactorState = "error";
        refactorError = result.failure.message;
      }
    } catch (e) {
      refactorState = "error";
      refactorError = e instanceof Error ? e.message : String(e);
    }
  }

  /** Read a proposed field value by its refactor key, type-safely. */
  function proposedValueFor(p: RefactorFieldSet, refKey: string): string {
    switch (p.type) {
      case "header-paragraph":
        return refKey === "front" ? p.front : refKey === "back" ? p.back : "";
      case "table":
        return refKey === "front"
          ? p.front
          : refKey === "back"
            ? p.back
            : refKey === "notes"
              ? p.notes
              : "";
      case "cloze":
        return refKey === "front" ? p.front : refKey === "sentence" ? p.sentence : "";
      case "spatial":
        return refKey === "front"
          ? p.front
          : refKey === "back"
            ? p.back
            : refKey === "hint"
              ? p.hint
              : "";
      case "image-occlusion":
        return refKey === "listItem" ? p.listItem : "";
    }
  }

  function setFieldValue(key: string, value: string) {
    switch (key) {
      case "headerFront": headerFront = value; break;
      case "headerBody": headerBody = value; break;
      case "tableFront": tableFront = value; break;
      case "tableBack": tableBack = value; break;
      case "tableNotes": tableNotes = value; break;
      case "clozeFront": clozeFront = value; break;
      case "clozeSentence": clozeSentence = value; break;
      case "inlineNotes": inlineNotes = value; break;
      case "itemText": itemText = value; break;
      case "spatialFront": spatialFront = value; break;
      case "spatialBack": spatialBack = value; break;
      case "spatialHint": spatialHint = value; break;
    }
  }

  function onTextareaInput(e: Event, key: string, isFront?: boolean) {
    const target = e.target as HTMLTextAreaElement;
    let v = target.value;
    // Front fields must remain single-line (markdown headers and table
    // front cells both break on newlines). Collapse on input so paste of
    // multi-line content lands as a single line instead of being rejected.
    if (isFront && v.includes("\n")) {
      v = v.replace(/\n+/g, " ");
      target.value = v;
    }
    setFieldValue(key, v);
  }

  function onTextareaKeydown(e: KeyboardEvent, isFront?: boolean) {
    if (isFront && e.key === "Enter") {
      e.preventDefault();
    }
  }

  // Zones for the editor card: each field, plus an image preview zone first
  // for image-occlusion cards.
  $: editorZones = [
    ...(card.type === "image-occlusion"
      ? [{ key: "image", label: I18n.t.modals.editFlashcard.fieldImage }]
      : []),
    ...fields
      .filter((f) => f.key !== "tableNotes" || notesOpen || tableNotes.trim() !== "")
      .map((f) => ({ key: f.key, label: f.label, isFront: f.isFront })),
  ];
  $: canAddNotes = card.type === "table" && !isTemplateMode && !notesOpen && tableNotes.trim() === "";
  // Zones for one proposed card: its non-empty fields, keyed by refKey.
  function cardZones(p: RefactorFieldSet) {
    return fields
      .filter((f) => proposedValueFor(p, f.refKey).trim() !== "")
      .map((f) => ({ key: f.refKey, isFront: f.isFront }));
  }
</script>

<section class="decks-edit" aria-label={I18n.t.manager.cardDetail}>
  <header class="decks-edit-head">
    <button type="button" class="clickable-icon decks-edit-back" aria-label={m.backToCards} on:click={onClose} use:icon={"arrow-left"}></button>
    <span class="decks-edit-position">{position > 0 ? I18n.format(s.position, { at: position, total }) : ""}</span>
    <button type="button" class="clickable-icon" aria-label={s.previousCard} disabled={position <= 1} on:click={onPrevious} use:icon={"chevron-up"}></button>
    <button
      type="button"
      class="clickable-icon"
      aria-label={s.nextCard}
      disabled={position === 0 || position >= total}
      on:click={onNext}
      use:icon={"chevron-down"}
    ></button>
    <button type="button" class="clickable-icon" aria-label={s.openNote} on:click={onOpenNote} use:icon={"external-link"}></button>
    <button type="button" class="clickable-icon" aria-label={m.cardActions} aria-haspopup="menu" on:click={onMenu} use:icon={"more-vertical"}></button>
    <button type="button" class="clickable-icon decks-edit-close" aria-label={I18n.t.review.close} on:click={onClose} use:icon={"x"}></button>
  </header>
  <div class="decks-edit-content">
    {#if isTemplateMode}
      <div class="decks-edit-template-hint">
        {I18n.t.modals.editFlashcard.templateColumnsHint}
      </div>
      <div class="decks-edit-columns">
        {#each columns as _cell, i (i)}
          <label class="decks-edit-column">
            <span class="decks-edit-column-label"
              >{columnLabels[i] || I18n.format(I18n.t.modals.editFlashcard.templateColumnFallback, { n: i + 1 })}</span
            >
            <input
              type="text"
              class="decks-edit-column-input"
              bind:value={columns[i]}
              disabled={saveState === "saving"}
            />
          </label>
        {/each}
      </div>
    {:else}
    <FieldStack zones={editorZones} let:z>
      {#if z.key === "image"}
        <div class="decks-edit-image-preview" use:renderMd={card.front}></div>
      {:else if typing === z.key}
        <div class="decks-edit-typing" on:focusout={onFieldFocusOut}>
          <div class="decks-edit-bar" role="toolbar" aria-label={z.label}>
            {#each TOOLS.filter((tool) => !tool.block || multilineField(z.key)) as tool (tool.icon)}
              <button
                type="button"
                class="clickable-icon"
                aria-label={tool.label}
                on:mousedown|preventDefault
                on:click={tool.run}
                use:icon={tool.icon}
              ></button>
            {/each}
          </div>
          <textarea
            class="decks-edit-zone-input"
            aria-label={z.label}
            wrap="soft"
            value={fieldValues[z.key] ?? ""}
            use:autoResize={fieldValues[z.key] ?? ""}
            use:focusInput
            on:input={(e) => onTextareaInput(e, z.key, z.isFront)}
            on:keydown={(e) => onTextareaKeydown(e, z.isFront)}
            on:paste={onPaste}
          ></textarea>
        </div>
      {:else}
        <div
          class="decks-edit-zone-preview markdown-rendered"
          class:decks-edit-front-card={z.isFront}
          role="textbox"
          tabindex="0"
          aria-label={z.label}
          on:click={() => startTyping(z.key)}
          on:keydown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            startTyping(z.key);
          }}
          use:renderMd={fieldValues[z.key] ?? ""}
        ></div>
      {/if}
    </FieldStack>
    {#if canAddNotes}
      <button type="button" class="decks-edit-add-notes" on:click={() => startTyping("tableNotes")}>
        <span use:icon={"plus"}></span>{s.addNotes}
      </button>
    {/if}

    {#each suggestions as s (s.id)}
      {#if s.kind === "split"}
        <div class="decks-edit-suggestion">
          <div class="decks-edit-suggestion-header">
            <span class="decks-edit-suggestion-spark">✨</span>
            <span class="decks-edit-suggestion-title">
              {I18n.format(I18n.t.modals.editFlashcard.aiSplitTitle, { count: s.cards.length })}
            </span>
          </div>
          <div class="decks-edit-split-list">
            {#each s.cards as splitCard, i (i)}
              <div class="decks-edit-split-card">
                <FieldStack zones={cardZones(splitCard)} let:z>
                  <div
                    class="decks-edit-proposed"
                    class:is-front={z.isFront}
                    use:renderMd={proposedValueFor(splitCard, z.key)}
                  ></div>
                </FieldStack>
              </div>
            {/each}
          </div>
          <div class="decks-edit-suggestion-actions">
            <button type="button" on:click={() => dismissSuggestion(s.id)}>
              {I18n.t.modals.editFlashcard.aiDismiss}
            </button>
            <button type="button" class="mod-cta" on:click={() => acceptSplit(s)}>
              {I18n.t.modals.editFlashcard.aiAcceptSplit}
            </button>
          </div>
        </div>
      {:else}
        <div class="decks-edit-suggestion">
          <div class="decks-edit-suggestion-header">
            <span class="decks-edit-suggestion-spark">✨</span>
            <span class="decks-edit-suggestion-title">{I18n.t.modals.editFlashcard.aiSuggestion}</span>
          </div>
          <FieldStack zones={cardZones(s.proposed)} let:z>
            <div
              class="decks-edit-proposed"
              class:is-front={z.isFront}
              use:renderMd={proposedValueFor(s.proposed, z.key)}
            ></div>
          </FieldStack>
          <div class="decks-edit-suggestion-actions">
            <button type="button" on:click={() => dismissSuggestion(s.id)}>
              {I18n.t.modals.editFlashcard.aiDismiss}
            </button>
            <button type="button" class="mod-cta" on:click={() => acceptSuggestion(s)}>
              {I18n.t.modals.editFlashcard.aiAcceptVersion}
            </button>
          </div>
        </div>
      {/if}
    {/each}

    {#if inlineSource}
      {#if card.type !== "cloze"}
        <div class="decks-edit-inline-toggle" use:bothDirectionsSetting={inlineSource.delimiters.twoWay}></div>
      {/if}
      <div class="decks-edit-inline-line">
        <span class="decks-edit-inline-label">{I18n.t.inlineCards.lineInNote}</span>
        <div class="decks-edit-inline-preview">{inlinePreview}</div>
      </div>
      {#if inlineRefusal && inlineEdit}
        <div class="decks-edit-inline-refusal" role="alert">
          {#each inlineRefusalSegments(inlineRefusal, inlineEdit.question, inlineSource.delimiters) as segment, i (i)}{#if segment.name === "delimiter"}<code class="decks-code">{segment.text}</code>{:else}{segment.text}{/if}{/each}
        </div>
      {/if}
    {/if}

    {#if card.type === "cloze"}
      <div class="decks-edit-hint">
        At least one <code>==span==</code> is required. Changing the header, or
        reordering / replacing spans, will reset FSRS progress for affected cards.
      </div>
    {/if}
    {#if card.type === "image-occlusion"}
      <div class="decks-edit-hint">Editing the item resets FSRS progress for this card.</div>
    {/if}
    {/if}

    <div class="decks-edit-tags">
      <h4 class="decks-edit-label">{s.tags}</h4>
      <div class="decks-edit-tag-row">
        {#each card.tags as tag (tag)}
          <span class="decks-ctag" dir="auto">#{tag}</span>
        {/each}
        {#each card.ownTags ?? [] as tag (tag)}
          <span class="decks-ctag decks-ctag-own" dir="auto">
            #{tag}
            <button type="button" aria-label={I18n.format(s.removeTag, { tag: `#${tag}` })} on:click={() => void onTag({ remove: [tag] })} use:icon={"x"}></button>
          </span>
        {/each}
        <span class="decks-edit-tag-add decks-pop-anchor">
          <button type="button" class="decks-ctag decks-ctag-add" aria-expanded={tagging} on:click={() => (tagging = !tagging)}>+ {s.tag}</button>
          {#if tagging}
            <CardTagPicker
              cards={[card]}
              {tags}
              onSave={async (change) => {
                tagging = false;
                await onTag(change);
              }}
              onClose={() => (tagging = false)}
            />
          {/if}
        </span>
      </div>
      <p class="decks-edit-hint">{s.tagSources}</p>
    </div>

    <dl class="decks-edit-facts">
      <dt>{m.columnDeck}</dt>
      <dd dir="auto">{deckName}</dd>
      <dt>{m.colFile}</dt>
      <dd dir="auto">{card.sourceFile}</dd>
      {#if card.breadcrumb}
        <dt>{m.colBreadcrumb}</dt>
        <dd dir="auto">
          {#each splitBreadcrumb(card.breadcrumb) as part, i (i)}{i > 0 ? " › " : ""}<span
              use:titleText={{ text: part, render: renderMarkdown }}
            ></span>{/each}
        </dd>
      {/if}
      <dt>{m.colDue}</dt>
      <dd class="decks-fm-due-{dueTone || 'later'}">{due}</dd>
      <dt>{I18n.t.statistics.reviewsLabel}</dt>
      <dd>{card.repetitions}</dd>
      <dt>{m.columnLapses}</dt>
      <dd>{card.lapses}</dd>
    </dl>
  </div>

  {#if aiEnabled && aiOpen && !isTemplateMode}
    <div class="decks-ai-input">
      <AiPromptComposer
        bind:prompt
        {contexts}
        submitting={refactorState === "running"}
        {splitOn}
        {splitAvailable}
        {modelOptions}
        bind:selectedModel
        {mentionItems}
        {mentionLabels}
        onAddNote={addNote}
        onAddImage={addImage}
        onRemoveContext={removeContext}
        onToggleSplit={toggleSplit}
        onMention={addMention}
        onPasteImages={pasteImages}
        onSubmit={handleRefactor}
      />

      {#if refactorState === "error"}
        <div class="decks-edit-error">{refactorError}</div>
      {/if}

      {#if lastDebug}
        <details class="decks-ai-debug">
          <summary>{I18n.t.modals.editFlashcard.aiDebugTitle}</summary>
          <div class="decks-ai-debug-label">{I18n.t.modals.editFlashcard.aiDebugSystem}</div>
          <pre class="decks-ai-debug-pre">{lastDebug.system}</pre>
          <div class="decks-ai-debug-label">{I18n.t.modals.editFlashcard.aiDebugPrompt}</div>
          <pre class="decks-ai-debug-pre">{lastDebug.user}</pre>
          <div class="decks-ai-debug-label">{I18n.t.modals.editFlashcard.aiDebugResponse}</div>
          <pre class="decks-ai-debug-pre">{lastDebug.raw}</pre>
        </details>
      {/if}
    </div>
  {/if}

  {#if saveState === "error"}
    <div class="decks-edit-error">{errorMessage}</div>
  {/if}
  <footer class="decks-edit-footer">
    {#if aiEnabled && !isTemplateMode}
      <button type="button" aria-expanded={aiOpen} disabled={saveState === "saving"} on:click={() => (aiOpen = !aiOpen)}>
        {I18n.t.modals.editFlashcard.aiRefactor}
      </button>
    {/if}
    <span class="decks-edit-footer-spacer"></span>
    <button type="button" class="mod-cta" disabled={!canSave} on:click={handleSave}>
      {saveState === "saving" ? I18n.t.modals.editFlashcard.saving : I18n.t.modals.editFlashcard.save}
    </button>
  </footer>
</section>

<style>
  .decks-edit {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    min-height: 0;
    min-width: 0;
    box-sizing: border-box;
    background: var(--background-secondary);
  }
  .decks-edit-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: var(--size-2-1);
    padding: var(--size-4-2) var(--size-4-4);
  }
  .decks-edit-back {
    display: none;
  }
  .decks-edit-position {
    flex: 1;
    font-size: var(--font-ui-small);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }
  .decks-edit-head button:disabled {
    opacity: 0.35;
  }
  .decks-edit :global(.decks-field-stack) {
    flex: none;
    border: 1px solid var(--background-modifier-border);
    box-shadow: none;
  }
  .decks-edit :global(.decks-field-zone) {
    padding: var(--size-4-3);
    gap: var(--size-2-2);
  }
  .decks-edit-typing {
    display: flex;
    flex-direction: column;
    gap: var(--size-4-2);
  }
  .decks-edit-bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--size-2-1);
    margin-top: calc(-1 * var(--size-4-5));
  }
  .decks-edit-label {
    margin: 0;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-faint);
  }
  .decks-edit .decks-edit-add-notes {
    align-self: flex-start;
    gap: var(--size-2-2);
    background: none;
    box-shadow: none;
    color: var(--text-muted);
  }
  .decks-edit-tags {
    display: flex;
    flex-direction: column;
    gap: var(--size-4-2);
  }
  .decks-edit-tag-row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--size-2-3);
  }
  .decks-edit-facts {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--size-2-2) var(--size-4-4);
    margin: 0;
    font-size: var(--font-ui-small);
  }
  .decks-edit-facts dt {
    color: var(--text-muted);
  }
  .decks-edit-facts dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .decks-edit-inline-toggle :global(.setting-item) {
    border-top: none;
    padding: 4px 2px;
  }
  .decks-edit-inline-line {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .decks-edit-inline-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-faint);
  }
  .decks-edit-inline-preview {
    font-family: var(--font-monospace);
    font-size: var(--font-ui-small);
    line-height: 1.5;
    background: var(--code-background);
    border-radius: var(--radius-s);
    padding: 10px 12px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .decks-edit-inline-refusal {
    font-size: var(--font-ui-small);
    background: rgba(var(--color-red-rgb), 0.12);
    border-radius: var(--radius-s);
    padding: 8px 12px;
  }
  /* Single scrollable column holding, top to bottom: the original card, the
   * AI suggestion stream, and the AI input block. min-width: 0 is
   * non-negotiable — without it, textarea content's intrinsic width overflows
   * the flex parent horizontally. */
  .decks-edit-content {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: var(--size-2-1) var(--size-4-4) var(--size-4-4);
    min-height: 0;
    min-width: 0;
    width: 100%;
    overflow-y: auto;
    overflow-x: hidden;
  }
  /* Field bodies inside the shared FieldStack card are transparent/borderless
   * so the whole stack reads as one activeDocument. */
  .decks-edit-zone-input {
    width: 100%;
    box-sizing: border-box;
    background: transparent;
    border: none;
    outline: none;
    box-shadow: none;
    padding: 0;
    margin: 0;
    resize: none;
    overflow: hidden;
    min-height: 1.65em;
    font-family: var(--font-monospace);
    font-size: var(--font-ui-small);
    line-height: 1.55;
    color: var(--text-normal);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .decks-edit-zone-input:focus {
    outline: none;
    box-shadow: none;
  }
  .decks-edit-zone-preview {
    font-size: var(--font-text-size);
    line-height: 1.55;
    min-height: 1.55em;
    overflow-wrap: anywhere;
    cursor: text;
  }
  .decks-edit-zone-preview :global(p:first-child) {
    margin-top: 0;
  }
  .decks-edit-zone-preview :global(p:last-child) {
    margin-bottom: 0;
  }
  /* Front fields (Header / table Front): emphasized but left-aligned so they
   * sit naturally at the top of the single activeDocument. */
  .decks-edit-front-card {
    font-size: 1.15em;
    font-weight: 600;
    line-height: 1.3;
  }
  .decks-edit-image-preview {
    display: flex;
    justify-content: center;
    align-items: center;
  }
  .decks-edit-hint {
    flex: 0 0 auto;
    font-size: 12px;
    color: var(--text-muted);
  }
  .decks-edit-error {
    flex: 0 0 auto;
    color: var(--text-normal);
    background: var(--background-modifier-error);
    padding: 6px 10px;
    border-radius: var(--radius-s);
    font-size: 12px;
  }
  .decks-edit-footer {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: var(--size-4-3) var(--size-4-4);
    border-top: 1px solid var(--background-modifier-border);
  }
  .decks-edit-footer-spacer {
    flex: 1 1 auto;
  }
  /* AI input block: a fixed band above the footer (not part of the scroll
   * area), shown only when opened. */
  .decks-ai-input {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    /* No overflow clip here: the textarea is height-capped instead, so the
     * @-mention dropdown can float above the box without being clipped. */
    overflow: visible;
    padding: 12px 16px;
    border-top: 1px solid var(--background-modifier-border);
  }
  /* AI suggestion: a self-contained card. The header and action footer live
   * inside the card border; the inner FieldStack is stripped of its own chrome
   * so it reads as one widget. */
  .decks-edit-suggestion {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 0;
    overflow: hidden;
    background: var(--background-primary);
    border: 2px solid var(--background-modifier-border-hover);
    border-left: 4px solid var(--interactive-accent);
    border-radius: var(--radius-m);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.08),
      0 2px 8px rgba(0, 0, 0, 0.12);
  }
  .decks-edit-suggestion :global(.decks-field-stack) {
    border: none;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }
  .decks-edit-suggestion-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 18px 24px 0;
  }
  .decks-edit-suggestion-spark {
    font-size: 12px;
  }
  .decks-edit-suggestion-title {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-accent);
    font-weight: 600;
  }
  .decks-edit-proposed {
    font-family: var(--font-text);
    font-size: 16px;
    line-height: 1.65;
    overflow-wrap: anywhere;
    word-break: break-word;
    color: var(--text-normal);
  }
  .decks-edit-proposed :global(p:first-child) {
    margin-top: 0;
  }
  .decks-edit-proposed :global(p:last-child) {
    margin-bottom: 0;
  }
  /* The FRONT prompt is emphasized; two-class selector beats the base size. */
  .decks-edit-proposed.is-front {
    font-size: 20px;
    font-weight: 600;
    line-height: 1.3;
  }
  .decks-edit-suggestion-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 14px 24px;
    border-top: 1px solid var(--background-modifier-border-hover);
    background: var(--background-secondary);
  }
  /* Split preview: each resulting card as its own bordered mini-stack. */
  .decks-edit-split-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 16px;
  }
  .decks-edit-split-card {
    border: 1px solid var(--background-modifier-border-hover);
    border-radius: var(--radius-s);
    overflow: hidden;
  }
  .decks-edit-split-card :global(.decks-field-stack) {
    border: none;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }
  .decks-edit-split-card :global(.decks-field-zone) {
    padding: 12px 16px;
  }
  .decks-ai-debug {
    margin-top: 6px;
    font-size: 12px;
  }
  .decks-ai-debug summary {
    cursor: pointer;
    color: var(--text-muted);
    user-select: none;
  }
  .decks-ai-debug-label {
    margin-top: 6px;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-faint);
    font-weight: 600;
  }
  .decks-ai-debug-pre {
    margin: 2px 0 0 0;
    max-height: 160px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: break-word;
    user-select: text;
    font-family: var(--font-monospace);
    font-size: 11px;
    line-height: 1.45;
    background: var(--background-primary-alt);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-s);
    padding: 6px 8px;
  }
</style>
