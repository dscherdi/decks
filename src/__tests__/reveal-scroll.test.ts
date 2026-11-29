import { revealScrollTarget, scrollAnswerIntoView, type ScrollBox } from "@/utils/reveal-scroll";

interface Box extends ScrollBox {
  calls: ScrollToOptions[];
}

function box(top: number, scrollTop: number, scrollHeight: number, clientHeight: number): Box {
  const calls: ScrollToOptions[] = [];
  return {
    scrollTop,
    scrollHeight,
    clientHeight,
    calls,
    getBoundingClientRect: () => ({ top }),
    scrollTo: (options: ScrollToOptions) => {
      calls.push(options);
    },
  };
}

const at = (top: number) => ({ getBoundingClientRect: () => ({ top }) });

describe("revealScrollTarget", () => {
  it("scrolls to the end when the answer fits below", () => {
    expect(revealScrollTarget(0, 120, 300)).toBe(120);
  });

  it("stops at the answer's top when the answer is taller than the view", () => {
    expect(revealScrollTarget(0, 400, 180)).toBe(180);
  });

  it("does nothing when nothing scrolls", () => {
    expect(revealScrollTarget(0, 0, 200)).toBeNull();
  });

  it("never scrolls back up", () => {
    expect(revealScrollTarget(250, 300, 180)).toBeNull();
  });

  it("ignores a sub-pixel difference", () => {
    expect(revealScrollTarget(119.5, 120, 300)).toBeNull();
  });
});

describe("scrollAnswerIntoView", () => {
  it("scrolls the stack when the stack overflows", () => {
    const area = box(0, 0, 500, 500);
    const stack = box(100, 0, 600, 330);
    scrollAnswerIntoView(area, stack, at(420), false);
    expect(stack.calls).toEqual([{ top: 270, behavior: "smooth" }]);
    expect(area.calls).toEqual([]);
  });

  it("scrolls the area when only the area overflows", () => {
    const area = box(0, 0, 900, 600);
    const stack = box(40, 0, 860, 860);
    scrollAnswerIntoView(area, stack, at(500), true);
    expect(area.calls).toEqual([{ top: 300, behavior: "auto" }]);
    expect(stack.calls).toEqual([]);
  });

  it("keeps the anchor in view when the answer is long", () => {
    const area = box(0, 0, 400, 400);
    const stack = box(100, 0, 1200, 330);
    scrollAnswerIntoView(area, stack, at(300), false);
    expect(stack.calls).toEqual([{ top: 192, behavior: "smooth" }]);
  });

  it("measures the anchor against the current scroll position", () => {
    const area = box(0, 0, 400, 400);
    const stack = box(100, 50, 1200, 330);
    scrollAnswerIntoView(area, stack, at(250), false);
    expect(stack.calls).toEqual([{ top: 192, behavior: "smooth" }]);
  });
});
