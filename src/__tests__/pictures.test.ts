import { answerFromDraft, emptyAnswerDraft, type InkStroke } from "@decks/core";
import { encodeDrawing, firstPicture, pictureAnswer } from "../utils/pictures";

/** The canvas calls the helpers make, kept in order. */
class FakeContext {
  globalCompositeOperation = "source-over";
  strokeStyle = "";
  fillStyle = "";
  lineWidth = 1;
  lineCap = "";
  lineJoin = "";
  inks: string[] = [];
  fills: string[] = [];
  drawn: number[][] = [];
  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  setTransform(): void {}
  stroke(): void {
    this.inks.push(this.strokeStyle);
  }
  fillRect(): void {
    this.fills.push(this.fillStyle);
  }
  drawImage(_image: object, ...box: number[]): void {
    this.drawn.push(box);
  }
}

const globals = ["createImageBitmap", "OffscreenCanvas", "activeDocument"] as const;
const saved = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));

afterEach(() => {
  globals.forEach((name, i) => {
    const before = saved[i];
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
});

function define(name: (typeof globals)[number], value: object): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function named(name: string, type: string): File {
  return new File(["bytes"], name, { type });
}

describe("a picture handed in as an exam answer", () => {
  function decodesTo(width: number, height: number) {
    const ctx = new FakeContext();
    const bitmap = { width, height, close: jest.fn() };
    const encoded: object[] = [];
    define("createImageBitmap", async () => bitmap);
    define(
      "OffscreenCanvas",
      class {
        constructor(
          readonly width: number,
          readonly height: number
        ) {}
        getContext(): FakeContext {
          return ctx;
        }
        async convertToBlob(options: { type: string; quality: number }): Promise<Blob> {
          encoded.push({ ...options, width: this.width, height: this.height });
          return new Blob(["jpeg"]);
        }
      }
    );
    return { ctx, bitmap, encoded };
  }

  it("is sent as a JPEG with its long edge scaled down", async () => {
    const { ctx, bitmap, encoded } = decodesTo(4000, 3000);
    const answer = await pictureAnswer(named("photo.png", "image/png"));
    expect(answer).toEqual({ mimeType: "image/jpeg", dataBase64: Buffer.from("jpeg").toString("base64") });
    expect(encoded).toEqual([{ type: "image/jpeg", quality: 0.85, width: 1600, height: 1200 }]);
    expect(ctx.fills).toEqual(["#ffffff"]);
    expect(ctx.drawn).toEqual([[0, 0, 1600, 1200]]);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("keeps a small picture at its size", async () => {
    const { encoded } = decodesTo(640, 480);
    await pictureAnswer(named("small.png", "image/png"));
    expect(encoded).toEqual([expect.objectContaining({ width: 640, height: 480 })]);
  });

  it("fails when the file is no picture, so the box can say so", async () => {
    define("createImageBitmap", async () => {
      throw new Error("not decodable");
    });
    await expect(pictureAnswer(named("x.png", "image/png"))).rejects.toThrow("not decodable");
  });

  it("is the first picture among what was dropped or pasted", () => {
    const list = [named("a.txt", "text/plain"), named("b.png", "image/png"), named("c.jpg", "image/jpeg")];
    const files = Object.assign(list, { item: (i: number) => list[i] ?? null });
    expect(firstPicture({ files })?.name).toBe("b.png");
    expect(firstPicture({ files: Object.assign([list[0]], { item: () => null }) })).toBeNull();
    expect(firstPicture(null)).toBeNull();
  });
});

describe("a drawn exam answer", () => {
  const stroke: InkStroke = { tool: "pen", color: "#ffffff", size: 3, points: [{ x: 10, y: 10 }, { x: 90, y: 60 }] };

  function drawsOn(ctx: FakeContext, url = "data:image/png;base64,cG5n") {
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => url };
    define("activeDocument", { createElement: () => canvas });
    return canvas;
  }

  it("is a PNG in dark ink on white, also when it was drawn in light ink", () => {
    const ctx = new FakeContext();
    const canvas = drawsOn(ctx);
    expect(encodeDrawing([stroke])).toBe("cG5n");
    expect(canvas.width).toBeGreaterThan(0);
    expect(ctx.fills).toEqual(["#ffffff"]);
    expect(ctx.inks).not.toContain("#ffffff");
  });

  it("is nothing when the pad is empty or the canvas gives no picture", () => {
    drawsOn(new FakeContext());
    expect(encodeDrawing([])).toBe("");
    drawsOn(new FakeContext(), "data:,");
    expect(encodeDrawing([stroke])).toBe("");
  });

  it("goes into the attempt as a picture under its name", () => {
    drawsOn(new FakeContext());
    const names = { drawing: "Drawing", picture: "Picture" };
    const answer = answerFromDraft({ ...emptyAnswerDraft(), way: "draw", strokes: [stroke] }, names, encodeDrawing);
    expect(answer).toMatchObject({ image: { mimeType: "image/png", dataBase64: "cG5n" } });
  });
});
