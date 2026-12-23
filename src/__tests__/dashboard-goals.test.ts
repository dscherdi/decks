import { DEFAULT_DECK_PROFILE, type DeckGroup, type DeckProfile, type GoalDayPlan, type GoalEntry } from "@decks/core";
import type { VaultLocalStorage } from "../utils/device-marks";
import { goalGroup, goalsFold, vaultGoalPlans } from "../dashboard/goals";

const profile: DeckProfile = { ...DEFAULT_DECK_PROFILE, id: "p", created: "", modified: "" };

function entry(fields: Partial<GoalEntry> = {}): GoalEntry {
  return {
    goal: { scope: "folder:University", targetDate: "2027-02-12", studyDays: [1], minutes: null, cards: null, modified: "2026-12-22T10:00:00.000Z" },
    name: "University",
    kind: "folder",
    course: null,
    deckIds: ["a", "b"],
    decksToday: [],
    daysLeft: 52,
    total: 480,
    cards: 480,
    seen: 170,
    newPerDay: 10,
    newLeft: 10,
    due: 22,
    late: 5,
    studiedToday: false,
    done: 0,
    today: 37,
    day: "open",
    status: "onTrack",
    missed: 0,
    paceBefore: 10,
    unseen: 0,
    minutesForAll: 7,
    minutes: 9,
    remembered: 0.94,
    kept: null,
    next: null,
    ...fields,
  };
}

function row(fields: Partial<DeckGroup> = {}): DeckGroup {
  return { type: "group", tag: "#decks/university", name: "University", deckIds: ["a", "b", "exam"], profile, lastReviewed: null, created: "", modified: "", ...fields };
}

describe("a session started from a goal", () => {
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

function deviceStorage(store: Map<string, string>): VaultLocalStorage {
  return {
    loadLocalStorage: (key) => store.get(key) ?? null,
    saveLocalStorage: (key, value) => {
      if (value === null) store.delete(key);
      else store.set(key, value);
    },
  };
}

it("keeps the goals folded away on this device until they are opened again", () => {
  const store = new Map<string, string>();
  const storage = deviceStorage(store);
  expect(goalsFold.read(storage)).toBe(false);
  goalsFold.write(storage, true);
  expect(goalsFold.read(storage)).toBe(true);
  goalsFold.write(storage, false);
  expect(goalsFold.read(storage)).toBe(false);
  expect(store.size).toBe(0);
});

it("keeps goal plans in the vault's device storage", () => {
  const store = new Map<string, string>();
  const plans = vaultGoalPlans(deviceStorage(store));
  const goal = entry().goal;
  const plan: GoalDayPlan = {
    pace: 10,
    unseen: 0,
    secondsPerAnswer: 6,
    secondsPerCard: 17,
    secondsPerReviewCard: 9,
    secondsPerNewCard: 21,
    remembered: 0.94,
    date: "2027-02-12",
    averageMinutes: 24,
    lastNew: "2027-02-02",
    caughtUp: "",
    total: 240,
  };
  plans.write(goal, "2026-12-22", plan);
  expect(store.size).toBe(1);
  expect(plans.read([goal]).get(goal.scope)).toMatchObject(plan);
  expect(plans.read([{ ...goal, modified: "2026-12-23T10:00:00.000Z" }]).size).toBe(0);
});
