import { documentOf, listenOnHostWindow, windowOf, type WindowBound } from "../utils/host-window";

/** A window stand-in that records which listeners it holds. */
function fakeWindow(): Window & { held: Set<string> } {
  const target = new EventTarget();
  const held = new Set<string>();
  const win = Object.assign(target, {
    held,
    addEventListener: (type: string, listener: EventListener) => {
      held.add(type);
      EventTarget.prototype.addEventListener.call(target, type, listener);
    },
    removeEventListener: (type: string, listener: EventListener) => {
      held.delete(type);
      EventTarget.prototype.removeEventListener.call(target, type, listener);
    },
  });
  return win as unknown as Window & { held: Set<string> };
}

function element(win: Window): WindowBound & { migrate: (next: Window) => void; following: boolean } {
  let migrated: ((next: Window) => unknown) | null = null;
  const el = {
    ownerDocument: { defaultView: win } as unknown as Document,
    following: false,
    onWindowMigrated(listener: (next: Window) => unknown) {
      migrated = listener;
      el.following = true;
      return () => {
        el.following = false;
      };
    },
    migrate(next: Window) {
      el.ownerDocument = { defaultView: next } as unknown as Document;
      migrated?.(next);
    },
  };
  return el;
}

describe("listeners on a screen's own window", () => {
  it("binds to the window the element is drawn in", () => {
    const pop = fakeWindow();
    const el = element(pop);
    expect(windowOf(el)).toBe(pop);
    expect(documentOf(el)).toBe(el.ownerDocument);
    let keys = 0;
    const stop = listenOnHostWindow(el, { keydown: () => (keys += 1) });
    pop.dispatchEvent(new Event("keydown"));
    expect(keys).toBe(1);
    stop();
    pop.dispatchEvent(new Event("keydown"));
    expect(keys).toBe(1);
    expect(pop.held.size).toBe(0);
  });

  it("moves its listeners when the tab moves to another window", () => {
    const main = fakeWindow();
    const pop = fakeWindow();
    const el = element(main);
    let keys = 0;
    const stop = listenOnHostWindow(el, { keydown: () => (keys += 1) });
    el.migrate(pop);
    main.dispatchEvent(new Event("keydown"));
    pop.dispatchEvent(new Event("keydown"));
    expect(keys).toBe(1);
    expect(main.held.has("keydown")).toBe(false);
    stop();
    expect(pop.held.size).toBe(0);
    expect(el.following).toBe(false);
  });
});
