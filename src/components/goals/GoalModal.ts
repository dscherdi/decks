import { Modal, Notice, Scope, type App } from "obsidian";
import { mount, unmount } from "svelte";
import { I18n, type GoalCover, type GoalTerms, type ScopeNode, type SolvedGoal, type StudyGoal } from "@decks/core";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import type { DecksSettings } from "../../settings";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";
import GoalForm from "./GoalForm.svelte";

export interface GoalModalOptions {
  /** Everything a goal can cover. */
  scopes: ScopeNode;
  /** What the goal is for, or null while that is still to be picked. */
  cover: GoalCover | null;
  goalOf: (scope: string) => StudyGoal | null;
  db: IDatabaseService;
  settings: DecksSettings;
  /** The chosen terms, with their plan when it was worked out. */
  onSave: (scope: string, terms: GoalTerms, solved: SolvedGoal | null) => Promise<void>;
  onRemove: (scope: string) => Promise<void>;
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
    const { scopes, cover, goalOf, db, settings, onSave, onRemove } = this.options;
    this.responsiveHandle = makeModalResponsive(this, ["decks-goal-modal"]);
    this.form = mount(GoalForm, {
      target: this.contentEl,
      props: {
        scopes,
        cover,
        goalOf,
        db,
        settings,
        holdEscape: (onEscape: () => void) => this.holdEscape(onEscape),
        onName: (name: string | null) => this.setTitle(name === null ? I18n.t.goals.row : I18n.format(I18n.t.goals.title, { name })),
        onSave: (scope: string, terms: GoalTerms, solved: SolvedGoal | null) => this.finish(onSave(scope, terms, solved)),
        onRemove: (scope: string) => this.finish(onRemove(scope)),
        onCancel: () => this.close(),
      },
    });
  }

  /** Escape goes to `onEscape` instead of closing the dialog, until the returned release is called. */
  private holdEscape(onEscape: () => void): () => void {
    const scope = new Scope(this.scope);
    scope.register([], "Escape", () => {
      onEscape();
      return false;
    });
    this.app.keymap.pushScope(scope);
    return () => this.app.keymap.popScope(scope);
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
