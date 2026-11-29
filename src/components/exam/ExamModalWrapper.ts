import { App, Component, MarkdownRenderer, Modal, TFile } from "obsidian";
import { mount, unmount } from "svelte";
import { I18n, type ExamAttempt, type ExamSession, type Flashcard } from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import { AnchorStamper } from "../../services/AnchorStamper";
import { ObsidianNoteAccess } from "../../services/ObsidianNoteAccess";
import { ConfirmModal } from "../ConfirmModal";
import { wireInternalLinks } from "../../utils/internal-links";
import { renderableCardMarkdown, renderSourcePath } from "../../services/directory-render";
import {
  makeModalResponsive,
  type ResponsiveModalHandle,
} from "../../utils/responsive-modal";
import FlashcardExamModal from "./FlashcardExamModal.svelte";
import { examMissProps, type ExamMissHooks } from "./exam-miss-props";
import { parsingSettings } from "../../utils/parsing-settings";

type ExamComponent = ReturnType<typeof mount>;

/**
 * Persist a finished attempt and lazily stamp answered, unanchored cards
 * (batched per markdown file). Shared by the modal and tab hosts.
 */
export async function persistExamAttempt(
  app: App,
  db: IDatabaseService,
  attempt: ExamAttempt,
  result: ReturnType<ExamAttempt["finish"]>
): Promise<ExamSession[]> {
  await db.completeExamSession(result.session, result.answers);

  const stamper = new AnchorStamper(new ObsidianNoteAccess(app), db, undefined, parsingSettings);
  const byFile = new Map<string, Flashcard[]>();
  const loose: Flashcard[] = [];
  // An exercise's questions share one card, stamped once.
  const seen = new Set<string>();
  for (const answer of result.answers) {
    if (answer.givenAnswer === "") continue;
    const card = attempt.questions[answer.ordinal]?.card;
    if (!card || card.anchor || seen.has(card.id)) continue;
    seen.add(card.id);
    if (card.sourceFile.toLowerCase().endsWith(".md")) {
      const cards = byFile.get(card.sourceFile) ?? [];
      cards.push(card);
      byFile.set(card.sourceFile, cards);
    } else {
      loose.push(card);
    }
  }
  for (const [path, cards] of byFile) {
    const file = app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      await stamper.stampFileBatch(path, cards).catch(() => undefined);
    }
  }
  for (const card of loose) {
    await stamper.ensureAnchored(card).catch(() => undefined);
  }

  return db.getExamSessionsForDeckKey(result.session.deckKey);
}

export function confirmDialog(
  app: App,
  title: string,
  message: string
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const settle = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const modal = new ConfirmModal(app, {
      title,
      message,
      isDanger: true,
      onConfirm: () => settle(true),
    });
    const originalOnClose = modal.onClose.bind(modal);
    modal.onClose = () => {
      originalOnClose();
      // Deferred one tick, so a confirmation always settles first.
      window.setTimeout(() => settle(false), 0);
    };
    modal.open();
  });
}

export class ExamModalWrapper extends Modal {
  private component: ExamComponent | null = null;
  private markdownComponents: Component[] = [];
  private responsiveHandle?: ResponsiveModalHandle;

  constructor(
    app: App,
    private attempt: ExamAttempt,
    private deckName: string,
    private db: IDatabaseService,
    private onRetake: () => void,
    private refreshStats: () => Promise<void>,
    private missHooks?: ExamMissHooks
  ) {
    super(app);
  }

  private renderMarkdown = async (
    content: string,
    el: HTMLElement,
    sourcePath = ""
  ): Promise<void> => {
    try {
      const component = new Component();
      component.load();
      this.markdownComponents.push(component);
      await MarkdownRenderer.render(
        this.app,
        renderableCardMarkdown(content, sourcePath),
        el,
        renderSourcePath(sourcePath),
        component
      );
      wireInternalLinks(this.app, el, sourcePath, component);
    } catch (error) {
      console.error("Error rendering markdown:", error);
      el.textContent = content;
    }
  };

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    // An exercise's text sits beside its questions, which wants the room.
    const withText = this.attempt.questions.some((q) => (q.material?.body.trim() ?? "") !== "");
    this.responsiveHandle = makeModalResponsive(this, ["decks-exam-modal", ...(withText ? ["decks-exam-modal-wide"] : [])]);
    contentEl.addClass("decks-exam-container");

    const t = I18n.t.exam;
    this.component = mount(FlashcardExamModal, {
      target: contentEl,
      props: {
        ...examMissProps(this.db, this.missHooks),
        attempt: this.attempt,
        deckName: this.deckName,
        renderMarkdown: this.renderMarkdown,
        onFinished: (result: ReturnType<ExamAttempt["finish"]>) =>
          persistExamAttempt(this.app, this.db, this.attempt, result),
        confirmSubmit: (unansweredCount: number) =>
          unansweredCount > 0
            ? confirmDialog(
                this.app,
                t.submitConfirmTitle,
                I18n.format(t.submitConfirmUnanswered, {
                  count: String(unansweredCount),
                })
              )
            : Promise.resolve(true),
        confirmQuit: () =>
          confirmDialog(this.app, t.quitConfirmTitle, t.quitConfirmBody),
        onQuit: () => this.close(),
        onRetake: () => {
          this.close();
          this.onRetake();
        },
        onComplete: () => this.close(),
      },
    });
  }

  onClose() {
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    if (this.component) {
      try {
        void unmount(this.component);
      } catch (e) {
        console.warn("Error unmounting exam component:", e);
      }
      this.component = null;
    }
    this.markdownComponents.forEach((comp) => comp.unload());
    this.markdownComponents = [];
    this.refreshStats().catch(console.error);
  }
}
