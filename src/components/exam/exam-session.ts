import { App, TFile } from "obsidian";
import type { ExamAttempt, ExamSession, Flashcard } from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import { AnchorStamper } from "../../services/AnchorStamper";
import { ObsidianNoteAccess } from "../../services/ObsidianNoteAccess";
import { ConfirmModal } from "../ConfirmModal";
import { parsingSettings } from "../../utils/parsing-settings";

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
