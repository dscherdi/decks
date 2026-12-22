import { applyMarkdownFormat, insertImage, insertText } from "../utils/markdown-format";

describe("applyMarkdownFormat", () => {
  it("wraps a selection and unwraps it again", () => {
    const on = applyMarkdownFormat("no net flow", 3, 6, "highlight", true);
    expect(on).toEqual({ text: "no ==net== flow", from: 5, to: 8 });
    expect(applyMarkdownFormat(on.text, on.from, on.to, "highlight", true)).toEqual({ text: "no net flow", from: 3, to: 6 });
  });

  it("puts a code block on lines of its own", () => {
    expect(applyMarkdownFormat("a x b", 2, 3, "codeBlock", true)).toEqual({ text: "a \n```\nx\n```\n b", from: 7, to: 8 });
  });

  it("makes a formula a block only on an empty line of a field with several lines", () => {
    expect(applyMarkdownFormat("", 0, 0, "formula", true)).toEqual({ text: "$$\n\n$$", from: 3, to: 3 });
    expect(applyMarkdownFormat("", 0, 0, "formula", false)).toEqual({ text: "$$", from: 1, to: 1 });
    expect(applyMarkdownFormat("so x is", 3, 4, "formula", true).text).toBe("so $x$ is");
  });

  it("turns every selected line into a list item and back", () => {
    const on = applyMarkdownFormat("one\ntwo", 1, 5, "list", true);
    expect(on.text).toBe("- one\n- two");
    expect(applyMarkdownFormat(on.text, 0, on.text.length, "list", true).text).toBe("one\ntwo");
  });

  it("replaces the selection with inserted text", () => {
    expect(insertText("ab", 1, 2, "![[x.png]]")).toEqual({ text: "a![[x.png]]", from: 11, to: 11 });
  });

  it("adds an image without taking the selected words away", () => {
    expect(insertImage("a b", 0, 1, "![[x.png]]", true).text).toBe("a\n![[x.png]]\n b");
    expect(insertImage("a b", 0, 1, "![[x.png]]", false).text).toBe("a![[x.png]] b");
  });
});
