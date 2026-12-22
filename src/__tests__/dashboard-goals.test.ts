import { DEFAULT_DECK_PROFILE, type DeckGroup, type DeckProfile, type GoalEntry } from "@decks/core";
import { goalGroup, goalSessionOptions, vaultGoalPlans } from "../dashboard/goals";

const profile: DeckProfile = { ...DEFAULT_DECK_PROFILE, id: "p", created: "", modified: "" };

function entry(fields: Partial<GoalEntry> = {}): GoalEntry {
  return {
    goal: { scope: "folder:University", targetDate: "2027-02-12", studyDays: [1], minutes: null, cards: null, modified: "2026-12-22T10:00:00.000Z" },
    name: "University",
    kind: "folder",
    deckIds: ["a", "b"],
    daysLeft: 52,
    total: 480,
    cards: 480,
    seen: 170,
    newPerDay: 10,
    newLeft: 10,
    due: 22,
    late: 5,
    studiedToday: false,
    day: "open",
    status: "onTrack",
    missed: 0,
    paceBefore: 10,
    unseen: 0,
    minutesForAll: 7,
    minutes: 9,
    remembered: 0.94,
    ...fields,
  };
}

function row(fields: Partial<DeckGroup> = {}): DeckGroup {
  return { type: "group", tag: "#decks/university", name: "University", deckIds: ["a", "b", "exam"], profile, lastReviewed: null, created: "", modified: "", ...fields };
}

describe("a session started from a goal", () => {
  it("takes the goal's own new cards and every card due now", () => {
    expect(goalSessionOptions(entry())).toEqual({ newCards: 10, reviews: 27 });
  });

  it("covers the goal's decks only, even when their row holds more", () => {
    const group = goalGroup(entry(), row(), profile);
    expect(group.tag).toBe("#decks/university");
    expect(group.deckIds).toEqual(["a", "b"]);
  });

  it("works for decks whose row the list does not show", () => {
    const group = goalGroup(entry(), null, profile);
    expect(group).toMatchObject({ type: "group", tag: "folder:University", name: "University", deckIds: ["a", "b"], deckLimits: true });
  });
});

it("keeps goal plans in the vault's device storage", () => {
  const store = new Map<string, string>();
  const plans = vaultGoalPlans({
    loadLocalStorage: (key) => store.get(key) ?? null,
    saveLocalStorage: (key, value) => {
      if (value === null) store.delete(key);
      else store.set(key, value);
    },
  });
  const goal = entry().goal;
  const plan = { pace: 10, unseen: 0, minutesForAll: 7, secondsPerCard: 17, remembered: 0.94 };
  plans.write(goal, "2026-12-22", plan);
  expect(store.size).toBe(1);
  expect(plans.read([goal]).get(goal.scope)).toMatchObject(plan);
  expect(plans.read([{ ...goal, modified: "2026-12-23T10:00:00.000Z" }]).size).toBe(0);
});
