// A notebook left while something still runs: the result reaches the copy in use,
// and the screen that was left never writes over what was done after it.
import { type App, TFile } from "obsidian";
import type { CardOutcome, ChatRequest, ChatResult, GeneratedCard, QualityFinding, RubricCode } from "@decks/core";
import type { AiGeneratorOptions } from "../../components/ai-generator-types";
import type { MainDatabaseService } from "../../database/MainDatabaseService";
import { setupTestDatabase, teardownTestDatabase } from "./database-test-utils";

jest.mock("svelte/reactivity", () => ({ SvelteMap: Map }));
jest.mock("../../utils/pdf", () => ({}));

// The rune is a compiler macro; here a field simply holds its value.
const plain = <T>(value: T): T => value;
(globalThis as { $state?: typeof plain & { raw: typeof plain; snapshot: typeof plain } }).$state = Object.assign(plain, {
  raw: plain,
  snapshot: plain,
});
const { NotebookController } = jest.requireActual<typeof import("../../ai-notebook/notebook.svelte")>(
  "../../ai-notebook/notebook.svelte.ts",
);
const { AiSession } = jest.requireActual<typeof import("../../ai-notebook/session.svelte")>(
  "../../ai-notebook/session.svelte.ts",
);
type Controller = InstanceType<typeof NotebookController>;
type Session = InstanceType<typeof AiSession>;

const card = (front: string): GeneratedCard => ({ front, back: `Answer to ${front}`, notes: "" });
const marked = (id: string, codes: RubricCode[], fix: string): CardOutcome => ({ id, verdict: { id, verdict: "flagged", codes, fix } });

let db: MainDatabaseService;
let checks: Array<(wrong: string) => void>;
let questions: Array<(answer: string) => void>;
/** What the check of wording and worth says, by the card's question. */
let quality: Record<string, Omit<QualityFinding, "id">>;
/** The corrected text of a card, by its question. */
let corrected: Record<string, GeneratedCard>;
/** Reports a card as through before the whole check is done. */
let through: (front: string) => void;
const open: Controller[] = [];

const services: Partial<AiGeneratorOptions> = {
  aiProvider: "decks-pro",
  defaultModel: "",
  deckTag: "#decks",
  scopeTree: () => Promise.reject(new Error("no decks here")),
  generate: async (_options, handlers) => {
    const cards = [card("Q1"), card("Q2")];
    for (const one of cards) handlers.onCard?.(one);
    return { cards, truncated: false };
  },
  critique: async () => null,
  checkCards: async ({ cards }, onThrough): Promise<CardOutcome[]> => {
    through = (front) => onThrough(cards.filter((c) => c.card.front === front).map((c) => c.id));
    const wrong = await new Promise<string>((answer) => checks.push(answer));
    return cards.flatMap(({ id, card: { front } }) => {
      if (corrected[front]) return [{ id, card: corrected[front] }];
      const said = quality[front];
      if (front === wrong) return [marked(id, ["wrong_fact", ...(said ? [said.code] : [])], "WRONG: Not what the note says")];
      return said ? [marked(id, [said.code], `WHY: ${said.why}${said.front ? `\nFRONT: ${said.front}` : ""}`)] : [];
    });
  },
  ask: async (_request: ChatRequest): Promise<ChatResult> => {
    const text = await new Promise<string>((answer) => questions.push(answer));
    return { answer: { text, pages: [], gaps: [] } } as ChatResult;
  },
};

function screen(): Controller {
  const note = Object.assign(new TFile(), { path: "Bio.md" });
  const app = {
    vault: { getAbstractFileByPath: () => note, cachedRead: async () => "The text of the note." },
  };
  const made = new NotebookController(app as Partial<App> as App, db, services as AiGeneratorOptions, () => undefined);
  open.push(made);
  return made;
}

async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await done()) return;
    await new Promise((go) => setTimeout(go, 10));
  }
  throw new Error("It did not happen in time");
}

/** A notebook over one note, with a set whose cards are being compared with it. */
async function checkingNotebook(): Promise<{ first: Controller; id: string }> {
  const first = screen();
  await first.addNote("Bio.md");
  await until(() => first.session.id !== null);
  first.start({ id: "flashcards", amount: "standard", sources: first.sources.map((s) => s.key) });
  await until(() => checks.length === 1 && first.run === null);
  return { first, id: first.session.id as string };
}

async function stored(id: string): Promise<Session> {
  const session = new AiSession();
  await session.restore(db, id);
  return session;
}

const held = (session: Session) => session.rows.filter((r) => r.verdict).map((r) => r.card.front);
const chat = (session: Session) =>
  session.blocks.flatMap((b) => ((b.kind === "prompt" || b.kind === "answer") && /^(First|Second)/.test(b.text) ? [b.text] : []));

beforeEach(async () => {
  checks = [];
  questions = [];
  quality = {};
  corrected = {};
  db = await setupTestDatabase();
});

afterEach(async () => {
  for (const one of open.splice(0)) one.release();
  await teardownTestDatabase(db);
});

describe("a check that outlives its screen", () => {
  it("still holds back the wrong card when nobody opened the notebook again", async () => {
    const { first, id } = await checkingNotebook();
    first.release();
    checks[0]("Q2");
    await until(async () => held(await stored(id)).join() === "Q2");
  });

  it("keeps a reopened notebook waiting, then tells it, without undoing what it did", async () => {
    const { first, id } = await checkingNotebook();
    first.release();
    const second = screen();
    await second.open(id);
    expect(second.isChecking(second.sets[0])).toBe(true);
    second.setKeep(second.session.rows[0].id, false);
    checks[0]("Q2");
    await until(() => held(second.session).join() === "Q2" && !second.isChecking(second.sets[0]));
    await until(async () => held(await stored(id)).join() === "Q2");
    expect((await stored(id)).rows.map((r) => r.keep)).toEqual([false, true]);
  });

  it("says nothing about a card that was changed meanwhile", async () => {
    const { first } = await checkingNotebook();
    first.edit(first.session.rows[1], "Q2", "A better answer");
    checks[0]("Q2");
    await until(() => !first.isChecking(first.sets[0]));
    expect(held(first.session)).toEqual([]);
  });
});

describe("a card the check corrected", () => {
  const better: GeneratedCard = { front: "Q2, asked better", back: "The right answer", notes: "" };

  it("stands among the ready cards with its new text and no mark", async () => {
    corrected.Q2 = better;
    const { first, id } = await checkingNotebook();
    checks[0]("nobody");
    await until(() => !first.isChecking(first.sets[0]));
    const { check, worth, ready } = first.listRows(first.sets[0]);
    expect([check, worth, ready.map((r) => r.card)]).toEqual([[], [], [card("Q1"), better]]);
    expect(first.saveable(first.sets[0])).toHaveLength(2);
    await until(async () => (await stored(id)).rows.some((r) => r.card.front === better.front));
  });

  it("keeps what the person wrote while it was being corrected", async () => {
    corrected.Q2 = better;
    const { first } = await checkingNotebook();
    first.edit(first.session.rows[1], "Q2", "My own answer");
    checks[0]("nobody");
    await until(() => !first.isChecking(first.sets[0]));
    expect(first.session.rows[1].card.back).toBe("My own answer");
  });

  it("counts the cards that are through, and shows no mark before the check is done", async () => {
    const { first } = await checkingNotebook();
    const set = first.sets[0];
    expect(first.checkProgress(set)).toEqual({ done: 0, total: 2 });
    through("Q1");
    expect(first.checkProgress(set)).toEqual({ done: 1, total: 2 });
    expect(first.listRows(set).check).toEqual([]);
    checks[0]("Q2");
    await until(() => first.checkProgress(set) === null);
    expect(first.listRows(set).check.map((r) => r.card.front)).toEqual(["Q2"]);
  });
});

describe("a card whose question or worth is in doubt", () => {
  async function judgedNotebook(wrong = "nobody"): Promise<Controller> {
    const { first } = await checkingNotebook();
    checks[0](wrong);
    await until(() => !first.isChecking(first.sets[0]));
    return first;
  }
  const fronts = (nb: Controller, group: "check" | "worth" | "ready" | "skipped"): string[] =>
    nb.listRows(nb.sets[0])[group].map((r) => r.card.front);

  it("stands in its own group, still kept, and only the risky wording asks for a look", async () => {
    quality = {
      Q1: { code: "side_detail", why: "An anecdote." },
      Q2: { code: "ambiguous", why: "Another answer fits.", front: "Q2, for discrete ones" },
    };
    const nb = await judgedNotebook();
    expect([fronts(nb, "check"), fronts(nb, "worth"), fronts(nb, "ready")]).toEqual([["Q2"], ["Q1"], []]);
    expect(nb.saveable(nb.sets[0])).toHaveLength(2);
    expect((await db.getAiSessionCounts())[nb.session.id as string]).toMatchObject({ staged: 2, flagged: 1 });
    expect((await db.getFlaggedAiStagedCards()).map((c) => c.front)).toEqual(["Q2"]);
  });

  it("takes the suggested question with the old answer, and can go back", async () => {
    quality = { Q2: { code: "unclear", why: "No subject.", front: "Q2 about cells" } };
    const nb = await judgedNotebook();
    await nb.useSuggestion(nb.session.rows[1]);
    expect(fronts(nb, "ready")).toEqual(["Q1", "Q2 about cells"]);
    const child = nb.session.rows.find((r) => r.card.front === "Q2 about cells");
    expect(child?.card.back).toBe(card("Q2").back);
    if (child) nb.undoFix(child);
    expect(fronts(nb, "check")).toEqual(["Q2"]);
  });

  it("is first of all a possible mistake when it is that too", async () => {
    quality = {
      Q1: { code: "unclear", why: "No subject." },
      Q2: { code: "ambiguous", why: "Another answer fits.", front: "Better?" },
    };
    const nb = await judgedNotebook("Q2");
    expect(fronts(nb, "check")).toEqual(["Q2", "Q1"]);
    expect(nb.findingFor(nb.session.rows[1])?.wrong).toBe("Not what the note says");
    expect(nb.wordingFor(nb.session.rows[1])).toBeNull();
    expect(nb.saveable(nb.sets[0]).map((r) => r.card.front)).toEqual(["Q1"]);
  });
});

describe("an answer that outlives its screen", () => {
  it("is added after what was asked since, and nothing is lost", async () => {
    const { first, id } = await checkingNotebook();
    void first.ask("First?");
    await until(() => questions.length === 1);
    first.release();
    const second = screen();
    await second.open(id);
    void second.ask("Second?");
    await until(() => questions.length === 2);
    questions[1]("Second answer");
    await until(() => !second.asking);
    questions[0]("First answer");
    const thread = ["Second?", "Second answer", "First?", "First answer"];
    await until(() => chat(second.session).length === 4);
    expect(chat(second.session)).toEqual(thread);
    await until(async () => chat(await stored(id)).length === 4);
    expect(chat(await stored(id))).toEqual(thread);
    checks[0]("none");
  });
});
