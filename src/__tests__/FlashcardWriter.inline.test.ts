import { FlashcardWriter, type FlashcardEdits } from "../services/FlashcardWriter";
import {
  decodeAnchorValue,
  encodeAnchorValue,
  FlashcardParser,
  generateClozeFlashcardId,
  generateFlashcardId,
  generateReverseFlashcardId,
  type ParseOptions,
  type ParsedFlashcard,
} from "@decks/core";
import type { Flashcard } from "../database/types";

jest.mock("obsidian", () => jest.requireActual("../__mocks__/obsidian"));

const options: ParseOptions = { headerLevels: 2, cloze: true, inline: { oneWay: "::", twoWay: ":::" } };

function mockApp(path: string, content: string) {
  let stored = content;
  const { TFile } = jest.requireActual("../__mocks__/obsidian");
  const file = Object.setPrototypeOf({ path, extension: path.split(".").pop() }, TFile.prototype);
  return {
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => (p === path ? file : null),
        process: async (_file: unknown, fn: (c: string) => string) => {
          stored = fn(stored);
          return stored;
        },
      },
    },
    current: () => stored,
  };
}

function toCard(parsed: ParsedFlashcard, extra: Partial<Flashcard> = {}): Flashcard {
  const id =
    parsed.type === "cloze"
      ? generateClozeFlashcardId(parsed.front, parsed.clozeText ?? "", parsed.clozeOrder ?? 0)
      : generateFlashcardId(parsed.front);
  return {
    id,
    deckId: "deck_1",
    front: parsed.front,
    back: parsed.back,
    type: parsed.type,
    sourceFile: "note.md",
    contentHash: "h",
    breadcrumb: parsed.breadcrumb,
    notes: parsed.notes,
    tags: parsed.tags,
    clozeText: parsed.clozeText ?? null,
    clozeOrder: parsed.clozeOrder ?? null,
    sourceNodeId: parsed.sourceNodeId ?? null,
    state: "new",
    dueDate: "",
    interval: 0,
    repetitions: 0,
    difficulty: 5,
    stability: 0,
    lapses: 0,
    lastReviewed: null,
    created: "",
    modified: "",
    ...extra,
  };
}

async function edit(source: string, pick: number, edits: FlashcardEdits | ((card: Flashcard) => FlashcardEdits), path = "note.md") {
  const { app, current } = mockApp(path, source);
  const writer = new FlashcardWriter(app as never, async () => options);
  const card = toCard(FlashcardParser.parseFlashcardsFromContent(source, options)[pick], { sourceFile: path });
  const result = await writer.editFlashcard(card, typeof edits === "function" ? edits(card) : edits);
  return { result, content: current(), card };
}

const tokenOf = (text: string): string | undefined => /%%dk:t:([0-9a-z]+)%%/.exec(text)?.[1];

describe("FlashcardWriter inline cards", () => {
  it("rewrites the question, answer and notes, keeping indent, marker, tags and token", async () => {
    const value = encodeAnchorValue("a", [generateFlashcardId("Where?")])!;
    const source = `## S\nprose\n  - Where? #geo::Here %%old%% %%dk:t:${value}%%\n`;
    const { result, content } = await edit(source, 0, { type: "table", front: "Where now?", back: "There", notes: "new" });
    expect(result).toEqual({ ok: true });
    expect(content).toBe(`## S\nprose\n  - Where now?::There %%new%% #geo %%dk:t:${value}%%\n`);
  });

  it("refits a cloze line's packed token to the remaining deletions", async () => {
    const packed = encodeAnchorValue("p", ["ccard_one", "ccard_two"])!;
    const source = `## S\nCity::==Paris== and ==Rome== %%dk:t:${packed}%%\n`;
    const { result, content } = await edit(source, 1, { type: "cloze", front: "City", sentence: "==Rome== only" });
    expect(result).toEqual({ ok: true });
    expect(decodeAnchorValue(tokenOf(content)!)?.ids).toEqual(["ccard_two"]);
    expect(content).toContain("City::==Rome== only");
  });

  it("edits a cloze whose deletions are in the question, keeping the answer", async () => {
    const source = "## S\nThe ==cell== is::alive\n";
    const { result, content } = await edit(source, 0, { type: "cloze", front: "The ==nucleus== is", sentence: "alive" });
    expect(result).toEqual({ ok: true });
    expect(content).toBe("## S\nThe ==nucleus== is::alive\n");
  });

  it("switches direction, turning an `a` token into `b` and back", async () => {
    const id = generateFlashcardId("Q");
    const a = encodeAnchorValue("a", [id])!;
    const toTwoWay = await edit(`## S\nQ::A %%dk:t:${a}%%\n`, 0, { type: "table", front: "Q", back: "A", notes: "", bidirectional: true });
    expect(toTwoWay.content).toMatch(/^Q:::A %%dk:t:/m);
    expect(decodeAnchorValue(tokenOf(toTwoWay.content)!)).toEqual({ kind: "b", ids: [id, null] });

    const b = encodeAnchorValue("b", [id, generateReverseFlashcardId("Q")])!;
    const toOneWay = await edit(`## S\nQ:::A %%dk:t:${b}%%\n`, 0, { type: "table", front: "Q", back: "A", notes: "", bidirectional: false });
    expect(toOneWay.content).toMatch(/^Q::A %%dk:t:/m);
    expect(decodeAnchorValue(tokenOf(toOneWay.content)!)).toEqual({ kind: "a", ids: [id] });
  });

  it.each([
    [{ front: "C3::C4?", back: "A" }, "::"],
    [{ front: "Q", back: "" }, "empty"],
    [{ front: "", back: "A" }, "empty"],
  ])("refuses %j", async (fields, _why) => {
    const source = "## S\nQ::A\n";
    const { result, content } = await edit(source, 0, { type: "table", notes: "", ...fields });
    expect(result.ok).toBe(false);
    expect(content).toBe(source);
  });

  it("refuses when the line changed since the card was loaded", async () => {
    const source = "## S\nQ::A\n";
    const { app, current } = mockApp("note.md", "## S\nQ::Changed\n");
    const writer = new FlashcardWriter(app as never, async () => options);
    const card = toCard(FlashcardParser.parseFlashcardsFromContent(source, options)[0]);
    const result = await writer.editFlashcard(card, { type: "table", front: "Q", back: "B", notes: "" });
    expect(result.ok === false && result.failure.code).toBe("file_changed");
    expect(current()).toBe("## S\nQ::Changed\n");
  });

  it("splits into one line per card, the token on the first only", async () => {
    const value = encodeAnchorValue("a", [generateFlashcardId("Q")])!;
    const source = `## S\n- Q::A and B %%dk:t:${value}%%\nnext\n`;
    const { app, current } = mockApp("note.md", source);
    const writer = new FlashcardWriter(app as never, async () => options);
    const card = toCard(FlashcardParser.parseFlashcardsFromContent(source, options)[0]);
    const result = await writer.splitFlashcard(card, [
      { type: "table", front: "Q", back: "A", notes: "" },
      { type: "table", front: "Q2", back: "B", notes: "" },
    ]);
    expect(result).toEqual({ ok: true });
    expect(current()).toBe(`## S\n- Q::A %%dk:t:${value}%%\n- Q2::B\nnext\n`);
  });

  it("edits a reverse card through its note card", async () => {
    const source = "## S\nQ:::A\n";
    const forward = FlashcardParser.parseFlashcardsFromContent(source, options)[0];
    const { app, current } = mockApp("note.md", source);
    const writer = new FlashcardWriter(app as never, async () => options);
    const reverse = toCard(forward, { id: generateReverseFlashcardId("Q"), front: "A", back: "Q" });
    const result = await writer.editFlashcard(reverse, { type: "table", front: "A2", back: "Q", notes: "" });
    expect(result).toEqual({ ok: true });
    expect(current()).toBe("## S\nQ:::A2\n");
  });

  it("edits an inline card inside a canvas node", async () => {
    const canvas = JSON.stringify({ nodes: [{ id: "n1", type: "text", text: "Capital?::Paris", x: 0, y: 0, width: 1, height: 1 }], edges: [] });
    const { app, current } = mockApp("board.canvas", canvas);
    const writer = new FlashcardWriter(app as never, async () => options);
    const parsed = FlashcardParser.wholeTextInlineCards("Capital?::Paris", options.inline!, true, false).cards[0];
    const card = toCard(parsed, { sourceFile: "board.canvas", sourceNodeId: "n1" });
    const result = await writer.editFlashcard(card, { type: "table", front: "Capital?", back: "Paris, France", notes: "" });
    expect(result).toEqual({ ok: true });
    expect((JSON.parse(current()) as { nodes: { text: string }[] }).nodes[0].text).toBe("Capital?::Paris, France");
  });

  it("leaves table rows to the table path", async () => {
    const source = "## T\n| Front | Back |\n| --- | --- |\n| Q | A |\n";
    const { result, content } = await edit(source, 0, { type: "table", front: "Q", back: "B", notes: "" });
    expect(result).toEqual({ ok: true });
    expect(content).toContain("| Q | B |");
  });
});

describe("inline card ids after edits without a token", () => {
  const ids = (content: string) => FlashcardParser.parseFlashcardsFromContent(content, options).map((c) => generateFlashcardId(c.front));

  it("keeps the front-based id on an answer-only edit", async () => {
    const { content } = await edit("## S\nQ::A\n", 0, { type: "table", front: "Q", back: "B", notes: "" });
    expect(ids(content)).toEqual([generateFlashcardId("Q")]);
  });

  it("changes the derived id on a question edit, which rename detection then follows", async () => {
    const { content } = await edit("## S\nQ::A\n", 0, { type: "table", front: "Q2", back: "A", notes: "" });
    expect(ids(content)).toEqual([generateFlashcardId("Q2")]);
  });
});
