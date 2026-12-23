import type { App } from "obsidian";
import {
  goalCover,
  goalPlans,
  GoalRecall,
  loadGoalScopes,
  loadPlannedGoals,
  refreshGoalPlans,
  studyDayKey,
  type DeckGroup,
  type DeckProfile,
  type GoalDayPlan,
  type GoalEntry,
  type GoalPlans,
  type GoalTerms,
  type PlanStorage,
} from "@decks/core";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { DecksSettings } from "../settings";
import type { VaultLocalStorage } from "../utils/device-marks";
import { GoalModal } from "../components/goals/GoalModal";

const FOLD_KEY = "decks-goals-folded";

/** Left to the screen before anything is worked out in the background. */
const REST_MS = 800;

/** Goal plans in Obsidian's storage, which stays on this device and belongs to this vault. */
export function vaultGoalPlans(storage: VaultLocalStorage): GoalPlans {
  const store: PlanStorage = {
    getItem: (key) => storage.loadLocalStorage(key),
    setItem: (key, value) => storage.saveLocalStorage(key, value),
  };
  return goalPlans(null, store);
}

/** Whether the goals on the Decks tab were left folded away on this device. */
export const goalsFold = {
  read: (storage: VaultLocalStorage): boolean => storage.loadLocalStorage(FOLD_KEY) === "1",
  write: (storage: VaultLocalStorage, folded: boolean): void => storage.saveLocalStorage(FOLD_KEY, folded ? "1" : null),
};

/** The decks a goal covers as one group, each within its own profile; `row` is their row on the deck list, if they have one. */
export function goalGroup(entry: GoalEntry, row: DeckGroup | null, profile: DeckProfile): DeckGroup {
  const base = row ?? { type: "group", tag: entry.goal.scope, name: entry.name, profile, lastReviewed: null, created: "", modified: "" };
  return { ...base, deckIds: entry.deckIds, deckLimits: true };
}

export interface GoalsHost {
  app: App;
  db: IDatabaseService;
  settings: DecksSettings;
  /** Draws the goals as they stand on the given study day. */
  show: (entries: readonly GoalEntry[], today: string) => void;
  /** Called after a goal was set, changed or removed. */
  onChanged: () => void;
}

/** The goals a Decks view shows, with plans and what each would keep worked out in the background. */
export class DashboardGoals {
  private entries: readonly GoalEntry[] = [];
  private today = "";
  private readonly plans: GoalPlans;
  private readonly recall = new GoalRecall();
  /** The goals that show what they would keep, by the part of the view that shows them. */
  private readonly wanted = new Map<string, readonly string[]>();
  private run = 0;

  constructor(private readonly host: GoalsHost) {
    this.plans = vaultGoalPlans(host.app);
  }

  of(scope: string | null): GoalEntry | null {
    return this.entries.find((entry) => entry.goal.scope === scope) ?? null;
  }

  stop(): void {
    this.run++;
  }

  async refresh(): Promise<void> {
    const run = ++this.run;
    const current = () => run === this.run;
    const now = new Date();
    await this.load(now, current);
    if (this.entries.length === 0) return;
    await new Promise((resolve) => window.setTimeout(resolve, REST_MS));
    if (!current()) return;
    const { db, settings } = this.host;
    if (await refreshGoalPlans(db, settings, this.entries, this.plans, { now, current })) await this.load(now, current);
    await this.keep();
  }

  /** Names the goals a part of the view shows in full, so what they would keep is worked out for them. */
  want(part: "list" | "detail", scopes: readonly string[]): void {
    this.wanted.set(part, scopes);
    this.keep().catch((error) => console.debug("Could not work out what a goal would keep:", error));
  }

  private async keep(): Promise<void> {
    const scopes = [...this.wanted.values()].reduce<string[]>((all, some) => [...all, ...some], []);
    const entries = this.entries.filter((entry) => scopes.includes(entry.goal.scope));
    if (entries.length === 0) return;
    const { run } = this;
    const { db, settings } = this.host;
    if (await this.recall.refresh(db, settings, entries, { current: () => run === this.run })) this.draw(this.entries, this.today);
  }

  private draw(entries: readonly GoalEntry[], today: string): void {
    this.entries = this.recall.fill(entries);
    this.today = today;
    this.host.show(this.entries, today);
  }

  private async load(now: Date, current: () => boolean): Promise<void> {
    const { db, settings } = this.host;
    const entries = await loadPlannedGoals(db, settings, this.plans, now);
    if (!current()) return;
    this.draw(entries, studyDayKey(now, settings.review.nextDayStartsAt));
  }

  /** Opens the goal of a deck, folder, tag or package, or a new one; without a scope, one is picked there. */
  async open(scope: string | null): Promise<void> {
    const { app, db, settings } = this.host;
    const scopes = await loadGoalScopes(db, settings);
    new GoalModal(app, {
      scopes,
      cover: scope ? goalCover(scopes, scope) : null,
      goalOf: (picked) => this.of(picked)?.goal ?? null,
      db,
      settings,
      onSave: (picked, terms, plan) => this.set(picked, terms, plan),
      onRemove: (picked) => this.set(picked, null),
    }).open();
  }

  /** The learner has seen how the plan changed. */
  accept(entry: GoalEntry): void {
    this.plans.accept(entry.goal);
    this.host.onChanged();
  }

  /** Gives the late cards their whole time again, from today. */
  async takeLonger(entry: GoalEntry): Promise<void> {
    await this.set(entry.goal.scope, entry.goal);
  }

  async set(scope: string, terms: GoalTerms | null, plan: GoalDayPlan | null = null): Promise<void> {
    const { db, settings, onChanged } = this.host;
    const modified = await db.setStudyGoal(scope, terms);
    if (terms && plan) this.plans.write({ scope, modified }, studyDayKey(new Date(), settings.review.nextDayStartsAt), plan);
    await db.save();
    onChanged();
  }
}
