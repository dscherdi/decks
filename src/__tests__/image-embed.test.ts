import { changedSpan, imageEmbedOnLine } from "../utils/image-embed";

describe("imageEmbedOnLine", () => {
  it("reads a wiki embed, without its size or anchor", () => {
    expect(imageEmbedOnLine("![[anatomy/heart.png]]")).toBe("anatomy/heart.png");
    expect(imageEmbedOnLine("  ![[heart.png|300]]  ")).toBe("heart.png");
    expect(imageEmbedOnLine("![[media/cell.svg]]")).toBe("media/cell.svg");
  });

  it("reads a markdown image, decoding its path", () => {
    expect(imageEmbedOnLine("![Heart](media/my%20heart.jpg)")).toBe("media/my heart.jpg");
    expect(imageEmbedOnLine('![](<media/a b.webp> "title")')).toBe("media/a b.webp");
  });

  it("ignores lines with other text, and non-images", () => {
    expect(imageEmbedOnLine("See ![[heart.png]] here")).toBeNull();
    expect(imageEmbedOnLine("![[notes.md]]")).toBeNull();
    expect(imageEmbedOnLine("![[slides.pdf]]")).toBeNull();
    expect(imageEmbedOnLine("## Heart")).toBeNull();
  });
});

describe("changedSpan", () => {
  it("replaces only what differs, so applying it gives the new text", () => {
    const cases: [string, string][] = [
      ["# A\n\n![[x.png]]\n\nMore.\n", "# A\n\nMore.\n\n## x\n\nblock\n"],
      ["abc", "abc"],
      ["aXa", "aa"],
      ["", "new"],
    ];
    for (const [before, after] of cases) {
      const { from, to, text } = changedSpan(before, after);
      expect(before.slice(0, from) + text + before.slice(to)).toBe(after);
    }
  });
});
