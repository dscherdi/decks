import { CODE_CLOZE_CLOSE, CODE_CLOZE_OPEN } from "@decks/core";

/** The range between two offsets of an element's text, which may cross coloured tokens. */
function textRange(root: Element, start: number, end: number): Range {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  let passed = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.nodeValue?.length ?? 0;
    if (start >= passed && start <= passed + length) range.setStart(node, start - passed);
    if (end <= passed + length) {
      range.setEnd(node, end - passed);
      break;
    }
    passed += length;
  }
  return range;
}

/** Makes a `<mark>` of each cloze in a code block, where markdown makes none. */
export function markCodeClozes(root: Element): void {
  for (;;) {
    const text = root.textContent ?? "";
    const start = text.indexOf(CODE_CLOZE_OPEN);
    const end = text.indexOf(CODE_CLOZE_CLOSE, start);
    if (start < 0 || end < 0) return;
    const range = textRange(root, start, end + CODE_CLOZE_CLOSE.length);
    const mark = root.ownerDocument.createElement("mark");
    mark.appendChild(range.extractContents());
    range.insertNode(mark);
    textRange(mark, end - start, end - start + CODE_CLOZE_CLOSE.length).deleteContents();
    textRange(mark, 0, CODE_CLOZE_OPEN.length).deleteContents();
  }
}

/** Puts `el` where `marker` stands in the text; `onPlaced` runs each time it lands there. */
export function replaceMarker(root: Element, marker: string, el: HTMLElement, onPlaced: () => void): void {
  const at = (root.textContent ?? "").indexOf(marker);
  if (at < 0) return;
  const range = textRange(root, at, at + marker.length);
  range.deleteContents();
  range.insertNode(el);
  keepInCode(el, onPlaced);
  onPlaced();
}

/** Obsidian colours a code block after it is rendered, from its text alone; this puts `el` back in its place then. */
export function keepInCode(el: HTMLElement, onReturn?: () => void): void {
  const code = el.closest("code[class*='language-']");
  if (!code) return;
  const text = code.textContent ?? "";
  const before = el.ownerDocument.createRange();
  before.setStart(code, 0);
  before.setEndBefore(el);
  const start = before.toString().length;
  const observer = new MutationObserver(() => {
    observer.disconnect();
    if (code.contains(el) || code.textContent !== text) return;
    const range = textRange(code, start, start + (el.textContent ?? "").length);
    range.deleteContents();
    range.insertNode(el);
    onReturn?.();
  });
  observer.observe(code, { childList: true });
}
