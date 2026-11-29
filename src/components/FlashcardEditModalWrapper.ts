import { Modal, Component, MarkdownRenderer } from "obsidian";
import type { App } from "obsidian";
import type {
  AiProviderId,
  RefactorFieldSet,
  RefactorImage,
  RefactorResult,
} from "@decks/core";
import type { Flashcard } from "../database/types";
import type { FlashcardEdits, EditResult } from "../services/FlashcardWriter";
import FlashcardEditModal from "./FlashcardEditModal.svelte";
import { mount, unmount } from "svelte";
import type { Svelte5MountedComponent } from "../types/svelte-components";
import { makeModalResponsive, type ResponsiveModalHandle } from "../utils/responsive-modal";
import type { InlineEditSource } from "../utils/inline-edit";

/** Per-refactor options resolved by the AI drawer (context already built). */
export interface RefactorUiOptions {
  instructions?: string;
  targetKeys?: string[];
  sourceContext?: string;
  images?: RefactorImage[];
  split?: boolean;
  model?: string;
}

export interface FlashcardEditAiOptions {
  /** Persist a tier chosen here — settings no longer offers the control. */
  onModelChange?: (id: string) => void;
  aiEnabled: boolean;
  aiProvider: AiProviderId;
  defaultModel: string;
  onRefactor: (
    current: RefactorFieldSet,
    options: RefactorUiOptions,
    signal?: AbortSignal,
  ) => Promise<RefactorResult>;
  /** Write a split: replace the card with the given new cards. */
  onSplit: (cards: RefactorFieldSet[]) => Promise<EditResult>;
}

export class FlashcardEditModalWrapper extends Modal {
  private card: Flashcard;
  private onSave: (edits: FlashcardEdits) => Promise<EditResult>;
  private onClosed?: () => void;
  private aiOptions?: FlashcardEditAiOptions;
  private templateColumns: { headers: string[]; cells: string[] } | null;
  private inlineSource: InlineEditSource | null;
  private component: Svelte5MountedComponent | null = null;
  private markdownComponents: Component[] = [];
  private responsiveHandle?: ResponsiveModalHandle;

  constructor(
    app: App,
    card: Flashcard,
    onSave: (edits: FlashcardEdits) => Promise<EditResult>,
    onClosed?: () => void,
    aiOptions?: FlashcardEditAiOptions,
    templateColumns?: { headers: string[]; cells: string[] } | null,
    inlineSource?: InlineEditSource | null,
  ) {
    super(app);
    this.card = card;
    this.onSave = onSave;
    this.onClosed = onClosed;
    this.aiOptions = aiOptions;
    this.templateColumns = templateColumns ?? null;
    this.inlineSource = inlineSource ?? null;
  }

  private renderMarkdown(content: string, el: HTMLElement): void {
    try {
      const component = new Component();
      component.load();
      this.markdownComponents.push(component);
      void MarkdownRenderer.render(
        this.app,
        content,
        el,
        this.card.sourceFile,
        component,
      );
    } catch (error) {
      console.error("Error rendering markdown:", error);
      el.textContent = content;
    }
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    this.responsiveHandle = makeModalResponsive(this, ["decks-flashcard-edit-modal"]);
    contentEl.addClass("decks-flashcard-edit-modal-content");

    this.component = mount(FlashcardEditModal, {
      target: contentEl,
      props: {
        card: this.card,
        app: this.app,
        onSave: this.onSave,
        onClose: () => this.close(),
        renderMarkdown: (source: string, el: HTMLElement) => {
          this.renderMarkdown(source, el);
        },
        aiEnabled: this.aiOptions?.aiEnabled ?? false,
        aiProvider: this.aiOptions?.aiProvider ?? "openai",
        defaultModel: this.aiOptions?.defaultModel ?? "",
        onModelChange: this.aiOptions?.onModelChange ?? ((): void => {}),
        onRefactor: this.aiOptions?.onRefactor,
        onSplit: this.aiOptions?.onSplit,
        templateColumns: this.templateColumns,
        inlineSource: this.inlineSource,
      },
    }) as Svelte5MountedComponent;
  }

  onClose() {
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    if (this.component) {
      void unmount(this.component);
      this.component = null;
    }
    for (const c of this.markdownComponents) {
      try {
        c.unload();
      } catch (e) {
        console.warn("Error unloading markdown component:", e);
      }
    }
    this.markdownComponents = [];
    this.contentEl.empty();
    // Notify the caller via the lifecycle hook (runs no matter how the modal
    // is closed — X button, Escape, backdrop click, programmatic .close()).
    // Guard against double-call.
    const cb = this.onClosed;
    this.onClosed = undefined;
    try {
      cb?.();
    } catch (e) {
      console.warn("FlashcardEditModalWrapper onClosed callback failed:", e);
    }
  }
}
