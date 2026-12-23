import { titleText } from "../utils/title-text";

/** The few element members the action uses; jest runs in Node here. */
class FakeElement {
  classes: string[] = [];
  children: FakeElement[] = [];
  text = "";
  classList = { add: (name: string) => void this.classes.push(name) };
  ownerDocument = { createElement: () => new FakeElement() };

  get textContent(): string {
    return this.children.map((child) => child.textContent).join("") + this.text;
  }
  set textContent(value: string) {
    this.children = [];
    this.text = value;
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children = nodes;
    this.text = "";
  }
}

const element = (): HTMLElement => new FakeElement() as Partial<HTMLElement> as HTMLElement;

function setup(text: string) {
  const el = element();
  const render = jest.fn((source: string, slot: HTMLElement) => {
    slot.textContent = `rendered: ${source}`;
  });
  const action = titleText(el, { text, render });
  return { el, render, show: (next: string) => action.update({ text: next, render }) };
}

describe("titleText", () => {
  it("renders a title that holds a formula or code", () => {
    const { el, render } = setup("Case $n > 0$");
    expect(render).toHaveBeenCalledTimes(1);
    expect(el.textContent).toBe("rendered: Case $n > 0$");
    expect((el as Partial<FakeElement> as FakeElement).classes.includes("decks-title-text")).toBe(true);
  });

  it("shows plain words without the renderer", () => {
    const { el, render } = setup("Binary search trees");
    expect(render).not.toHaveBeenCalled();
    expect(el.textContent).toBe("Binary search trees");
  });

  it("follows a changed title and ignores the same one", () => {
    const { el, render, show } = setup("The `map` function");
    show("The `map` function");
    expect(render).toHaveBeenCalledTimes(1);
    show("Plain");
    expect(el.textContent).toBe("Plain");
  });

  it("drops what an earlier title renders late", () => {
    const slots: HTMLElement[] = [];
    const render = (_source: string, slot: HTMLElement): void => void slots.push(slot);
    const el = element();
    const action = titleText(el, { text: "**One**", render });
    action.update({ text: "**Two**", render });
    slots[0].textContent = "One";
    slots[1].textContent = "Two";
    expect(el.textContent).toBe("Two");
  });
});
