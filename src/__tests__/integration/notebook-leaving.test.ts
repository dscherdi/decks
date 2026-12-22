// A notebook left while something still runs: the result reaches the copy in use,
// and the screen that was left never writes over what was done after it.
import { type App, TFile } from "obsidian";
import type { CardFinding, ChatRequest, ChatResult, CheckBatch, GeneratedCard } from "@decks/core";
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

let db: MainDatabaseService;
let checks: Array<(wrong: string) => void>;
let questions: Array<(answer: string) => void>;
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
  checkCards: async (batches: CheckBatch[]): Promise<CardFinding[]> => {
    const wrong = await new Promise<string>((answer) => checks.push(answer));
    return batches
      .flatMap((b) => b.cards)
      .filter((c) => c.card.front === wrong)
      .map((c) => ({ id: c.id, wrong: "Not what the note says" }));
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
