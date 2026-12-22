import { Modal, Notice, type App } from "obsidian";
import { mount, unmount } from "svelte";
import { I18n, type GoalTerms, type SolvedGoal, type StudyGoal } from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import type { DecksSettings } from "../../settings";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";
import GoalForm from "./GoalForm.svelte";

/** What a goal is set for, with the goal it has already. */
export interface GoalTarget {
  name: string;
  /** The decks to plan, exam and archived ones left out. */
  deckIds: string[];
  goal: StudyGoal | null;
}

export interface GoalModalOptions {
  target: GoalTarget;
  db: IDatabaseService;
  settings: DecksSettings;
  /** The chosen terms, with their plan when it was worked out. */
  onSave: (terms: GoalTerms, solved: SolvedGoal | null) => Promise<void>;
  onRemove: () => Promise<void>;
}

/** Sets, changes or removes a goal. */
export class GoalModal extends Modal {
  private responsiveHandle?: ResponsiveModalHandle;
  private form: ReturnType<typeof mount> | null = null;

  constructor(
    app: App,
    private readonly options: GoalModalOptions
  ) {
    super(app);
  }

  onOpen(): void {
    const { target, db, settings, onSave, onRemove } = this.options;
    this.responsiveHandle = makeModalResponsive(this, ["decks-goal-modal"]);
    this.setTitle(I18n.format(I18n.t.goals.title, { name: target.name }));
    this.form = mount(GoalForm, {
      target: this.contentEl,
      props: {
        target,
        db,
        settings,
        onSave: (terms: GoalTerms, solved: SolvedGoal | null) => this.finish(onSave(terms, solved)),
        onRemove: () => this.finish(onRemove()),
        onCancel: () => this.close(),
      },
    });
  }

  private finish(change: Promise<void>): void {
    this.close();
    change.catch((error) => {
      console.error("Could not store the goal:", error);
      new Notice(I18n.t.goals.notStored);
    });
  }

  onClose(): void {
    if (this.form) void unmount(this.form);
    this.form = null;
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    this.contentEl.empty();
  }
}
