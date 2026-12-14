/**
 * The window and document a screen is drawn in. A tab dragged into its own
 * window lives in that window's document, so listeners and popups on the main
 * window would miss it.
 */

/** Something that can sit in a window: an element, or anything with an owner document. */
export interface WindowBound {
  ownerDocument: Document | null;
  onWindowMigrated?: (listener: (win: Window) => unknown) => () => void;
}

/** Window listeners by event name, each typed with its own event. */
export type HostListeners = { [K in keyof WindowEventMap]?: (event: WindowEventMap[K]) => void };

export function windowOf(el: WindowBound | null | undefined): Window {
  return el?.ownerDocument?.defaultView ?? activeWindow;
}

export function documentOf(el: WindowBound | null | undefined): Document {
  return el?.ownerDocument ?? activeDocument;
}

/** The window an event happened in. `instanceof Node` fails across windows, so this reads the target's document. */
export function windowOfEvent(event: Event): Window {
  const target = event.target;
  return target && "ownerDocument" in target ? windowOf(target as WindowBound) : activeWindow;
}

function eachListener(listeners: HostListeners, run: (type: string, listener: EventListener) => void): void {
  for (const [type, listener] of Object.entries(listeners)) {
    // Each entry was typed against its own event name above.
    if (listener) run(type, listener as EventListener);
  }
}

/**
 * Adds listeners to the window `el` is drawn in and moves them along when its
 * tab moves to another window. Returns the function that removes them.
 */
export function listenOnHostWindow(
  el: WindowBound,
  listeners: HostListeners,
  options?: boolean | AddEventListenerOptions
): () => void {
  let win = windowOf(el);
  const add = (target: Window): void =>
    eachListener(listeners, (type, listener) => target.addEventListener(type, listener, options));
  const remove = (target: Window): void =>
    eachListener(listeners, (type, listener) => target.removeEventListener(type, listener, options));
  add(win);
  const stopFollowing =
    typeof el.onWindowMigrated === "function"
      ? el.onWindowMigrated((next) => {
          remove(win);
          win = next;
          add(win);
        })
      : () => {};
  return () => {
    stopFollowing();
    remove(win);
  };
}

/** `listenOnHostWindow` as a Svelte action, for markup that used `<svelte:window>`. */
export function hostWindowListeners(el: HTMLElement, listeners: HostListeners): { destroy: () => void } {
  return { destroy: listenOnHostWindow(el, listeners) };
}
