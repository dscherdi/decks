import { Component, MarkdownRenderer, Notice, type App } from "obsidian";
import { mount, unmount } from "svelte";
import { I18n, type ExamAttempt, type RatingLabel, type ResolvedRender, type Scheduler, type SessionOptions, type SessionReport } from "@decks/core";
import type { DeckOrGroup, Flashcard } from "../database/types";
import type { DecksSettings } from "../settings";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DeckSynchronizer } from "../services/DeckSynchronizer";
import type { CompleteEventDetail, FlashcardReviewComponent } from "../types/svelte-components";
import FlashcardReviewModal from "../components/review/FlashcardReviewModal.svelte";
import ReviewSessionReport from "../components/review/ReviewSessionReport.svelte";
import FlashcardExamModal from "../components/exam/FlashcardExamModal.svelte";
import { reviewRepairProps, type ReviewRepairHooks } from "../components/review/review-repair-props";
import { examMissProps, type ExamMissHooks } from "../components/exam/exam-miss-props";
import { confirmDialog, persistExamAttempt } from "../components/exam/exam-session";
import { ConfirmModal } from "../components/ConfirmModal";
import { loadTemplateCache, makeTemplateResolver } from "../utils/template-resolver";
import { navigateToFlashcardSource } from "../utils/flashcard-navigator";
import { wireInternalLinks } from "../utils/internal-links";
import { directoryEmbedUrl, renderableCardMarkdown, renderSourcePath } from "../services/directory-render";
import { AnchorStamper } from "../services/AnchorStamper";
import { ObsidianNoteAccess } from "../services/ObsidianNoteAccess";
import { ttsService } from "../services/TtsService";
import { parsingSettings } from "../utils/parsing-settings";
import { openFigureLightbox } from "../components/ImageLightbox";

export type StudyMode = "review" | "browse" | "cram";

/** A study session handed to the Decks tab: its cards are gathered before the screen opens. */
export interface StudySession {
  mode: StudyMode;
  selection: DeckOrGroup;
  cards: Flashcard[];
  /** One review session's own cards, numbers, order and length; the profile keeps its settings. */
  options?: SessionOptions;
}

export interface StudyHost {
  app: App;
  scheduler: Scheduler;
  settings: DecksSettings;
  db: IDatabaseService;
  deckSynchronizer: DeckSynchronizer;
  /** Whether keys should reach the screen: its tab is active and no dialog is open. */
  isActive: () => boolean;
  /** The screen has finished and the tab should go back to Decks. */
  onDone: () => void;
  refreshStats: () => Promise<void>;
}

type Mounted = ReturnType<typeof mount>;

/** Markdown rendered into a study screen, unloaded with it. */
class MarkdownHost {
  private components: Component[] = [];

  constructor(private app: App) {}

  render(content: string, el: HTMLElement, sourcePath: string): void {
    try {
      const component = new Component();
      component.load();
      this.components.push(component);
      void MarkdownRenderer.render(this.app, renderableCardMarkdown(content, sourcePath), el, renderSourcePath(sourcePath), component);
      wireInternalLinks(this.app, el, sourcePath, component);
    } catch (error) {
      console.error("Error rendering markdown:", error);
      el.textContent = content;
    }
  }

  unload(): void {
    this.components.forEach((component) => component.unload());
    this.components = [];
  }
}

/** Review, browse and cram inside the Decks tab. */
export class ReviewScreen {
  private component: Mounted | null = null;
  private markdown: MarkdownHost;
  private closing = false;
  private anchorStamper: AnchorStamper;
  private resolveTemplate: (card: Flashcard) => ResolvedRender | null = () => null;

  constructor(
    private host: StudyHost,
    private repairHooks: ReviewRepairHooks | undefined,
    /** Told a review session's id when its report shows, and null when another round starts. */
    private onSessionReport: (sessionId: string | null) => void
  ) {
    this.markdown = new MarkdownHost(host.app);
    this.anchorStamper = new AnchorStamper(new ObsidianNoteAccess(host.app), host.db, undefined, parsingSettings);
  }

  async open(target: HTMLElement, session: StudySession): Promise<void> {
    const { host } = this;
    host.deckSynchronizer.isReviewing = true;
    this.resolveTemplate = makeTemplateResolver(await loadTemplateCache(host.db));
    if (this.closing) return;
    target.empty();
    target.addClass("decks-review-tab-container");
    const browseMode = session.mode === "browse";
    const cramMode = session.mode === "cram";
    this.component = mount(FlashcardReviewModal, {
      target,
      props: {
        ...reviewRepairProps(this.repairHooks),
        isActive: host.isActive,
        initialCard: session.cards[0] ?? null,
        deckOrGroup: session.selection,
        browseMode,
        cramMode,
        allCards: session.cards,
        sessionOptions: session.options ?? null,
        onReview: async (cards: Flashcard[], rating: RatingLabel, timeElapsed?: number, shownAt?: Date) => {
          if (cards.length === 0) return;
          await host.scheduler.rateGroup(cards, rating, timeElapsed, shownAt);
          await host.db.updateDeckLastReviewed(cards[0].deckId, new Date().toISOString());
          if (!cramMode && !browseMode) {
            for (const card of cards) await this.anchorStamper.ensureAnchored(card);
          }
        },
        renderMarkdown: (content: string, el: HTMLElement, sourcePath?: string) =>
          this.markdown.render(content, el, sourcePath ?? ""),
        resolveTemplate: (card: Flashcard) => this.resolveTemplate(card),
        resolveEmbed: (linkpath: string, sourcePath: string) => {
          const fromDirectory = directoryEmbedUrl(linkpath, sourcePath);
          if (fromDirectory !== undefined) return fromDirectory;
          const dest = host.app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
          return dest ? host.app.vault.getResourcePath(dest) : null;
        },
        settings: host.settings,
        scheduler: host.scheduler,
        tts: ttsService,
        onCardReviewed: undefined,
        onSessionReport: (sessionId: string | null) => {
          if (!this.closing) this.onSessionReport(sessionId);
        },
        onBack: () => host.onDone(),
        onEnlarge: (figure: HTMLElement) => openFigureLightbox(host.app, figure),
        onComplete: (event: CompleteEventDetail) => {
          if (this.closing) return;
          const ended = !browseMode && !cramMode && event.reason !== "cram-complete";
          if (ended && host.settings.ui.enableNotices !== false) {
            new Notice(I18n.format(I18n.t.notices.reviewSessionCompleteFor, { deckName: session.selection.name }));
          }
          host.onDone();
        },
        onNavigateToSource: async (card: Flashcard) => {
          await navigateToFlashcardSource(host.app, card);
        },
        onCardStateAction: (cards: Flashcard[], action: "suspend" | "bury" | "reset") => this.applyCardAction(cards, action),
      },
    }) as FlashcardReviewComponent;
  }

  /** A finished session's report, shown again after a restart. */
  showReport(
    target: HTMLElement,
    report: SessionReport,
    cards: Flashcard[],
    actions: { onAnotherRound: () => void; onCram: (cards: Flashcard[]) => void }
  ): void {
    target.empty();
    target.addClass("decks-review-tab-container");
    const box = target.createDiv({ cls: "decks-review-modal decks-dash-recap" });
    this.component = mount(ReviewSessionReport, {
      target: box,
      props: {
        report,
        stillDue: 0,
        roundMinutes: this.host.settings.review.sessionDuration,
        busy: false,
        onAnotherRound: actions.onAnotherRound,
        onCram: () => actions.onCram(cards),
        onClose: () => this.host.onDone(),
        onOpenCard: (card: Flashcard) => void navigateToFlashcardSource(this.host.app, card),
        renderTitle: (source: string, el: HTMLElement) => this.markdown.render(source, el, ""),
      },
    });
  }

  close(): void {
    if (this.closing) return;
    this.closing = true;
    this.host.deckSynchronizer.isReviewing = false;
    ttsService.stop();
    if (this.component) {
      try {
        void unmount(this.component);
      } catch (error) {
        console.warn("Error unmounting the review screen:", error);
      }
      this.component = null;
    }
    this.markdown.unload();
    this.host.refreshStats().catch(console.error);
  }

  /** Suspend and bury apply at once; reset asks first. True when applied, so the queue moves on. */
  private async applyCardAction(cards: Flashcard[], action: "suspend" | "bury" | "reset"): Promise<boolean> {
    const { scheduler, settings, db, app } = this.host;
    const r = I18n.t.review;
    const showNotice = settings.ui.enableNotices !== false;
    if (action === "suspend") {
      for (const card of cards) await scheduler.suspendCard(card.id);
      if (showNotice) new Notice(r.cardSuspended);
      return true;
    }
    if (action === "bury") {
      const until = scheduler.getBuryUntilForNextDay(new Date());
      for (const card of cards) await scheduler.buryCard(card.id, until);
      if (showNotice) new Notice(r.cardBuried);
      return true;
    }
    return new Promise<boolean>((resolve) => {
      let confirmed = false;
      const modal = new ConfirmModal(app, {
        title: r.resetCardConfirmTitle,
        message: r.resetCardConfirmMessage,
        isDanger: true,
        onConfirm: () => {
          confirmed = true;
          (async () => {
            for (const card of cards) await db.resetCard(card.id);
          })()
            .then(() => {
              if (showNotice) new Notice(r.cardReset);
              resolve(true);
            })
            .catch((error: unknown) => {
              console.error("resetCard failed:", error);
              resolve(false);
            });
        },
      });
      const originalOnClose = modal.onClose.bind(modal);
      modal.onClose = () => {
        originalOnClose();
        if (!confirmed) resolve(false);
      };
      modal.open();
    });
  }
}

/** An exam attempt inside the Decks tab. */
export class ExamScreen {
  private component: Mounted | null = null;
  private markdown: MarkdownHost;

  constructor(
    private host: StudyHost,
    private missHooks: ExamMissHooks | undefined
  ) {
    this.markdown = new MarkdownHost(host.app);
  }

  open(target: HTMLElement, attempt: ExamAttempt, deckName: string, onRetake: () => void): void {
    const { host } = this;
    const t = I18n.t.exam;
    target.empty();
    target.addClass("decks-exam-tab-container");
    this.component = mount(FlashcardExamModal, {
      target,
      props: {
        ...examMissProps(host.db, this.missHooks),
        attempt,
        deckName,
        renderMarkdown: (content: string, el: HTMLElement, sourcePath = "") => {
          this.markdown.render(content, el, sourcePath);
          return Promise.resolve();
        },
        onFinished: (result: ReturnType<ExamAttempt["finish"]>) => persistExamAttempt(host.app, host.db, attempt, result),
        confirmSubmit: (unansweredCount: number) =>
          unansweredCount > 0
            ? confirmDialog(host.app, t.submitConfirmTitle, I18n.format(t.submitConfirmUnanswered, { count: String(unansweredCount) }))
            : Promise.resolve(true),
        confirmQuit: () => confirmDialog(host.app, t.quitConfirmTitle, t.quitConfirmBody),
        onQuit: () => host.onDone(),
        showBack: true,
        onRetake: () => {
          host.onDone();
          onRetake();
        },
        onComplete: () => {
          host.refreshStats().catch(console.error);
          host.onDone();
        },
        isActive: host.isActive,
        onEnlarge: (figure: HTMLElement) => openFigureLightbox(host.app, figure),
      },
    });
  }

  close(): void {
    if (this.component) {
      try {
        void unmount(this.component);
      } catch (error) {
        console.warn("Error unmounting the exam screen:", error);
      }
      this.component = null;
    }
    this.markdown.unload();
  }
}
