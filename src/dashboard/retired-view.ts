import { ItemView, type WorkspaceLeaf } from "obsidian";
import { I18n } from "@decks/core";
import { HOME_ROUTE, type DashboardRoute } from "./route";

/** Tab kinds earlier versions opened, and the Decks tab screen each now is. */
export const RETIRED_VIEWS: ReadonlyArray<{ type: string; route: DashboardRoute }> = [
  { type: "flashcard-review-view", route: HOME_ROUTE },
  { type: "flashcard-exam-view", route: HOME_ROUTE },
  { type: "flashcard-manager-view", route: { screen: "cards" } },
  { type: "ai-workbench-view", route: { screen: "ai" } },
];

/** A retired tab restored from a saved layout: it hands its place over to the Decks tab. */
export class RetiredView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly viewType: string,
    private readonly route: DashboardRoute,
    private readonly handOver: (leaf: WorkspaceLeaf, route: DashboardRoute) => Promise<void>
  ) {
    super(leaf);
  }

  getViewType(): string {
    return this.viewType;
  }

  getDisplayText(): string {
    return I18n.t.views.decks;
  }

  getIcon(): string {
    return "brain";
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- Obsidian's ItemView onOpen is async by contract; the hand-over runs after it returns.
  async onOpen(): Promise<void> {
    // A leaf cannot change its view while that view is still opening.
    activeWindow.setTimeout(() => void this.handOver(this.leaf, this.route).catch(console.error), 0);
  }
}
