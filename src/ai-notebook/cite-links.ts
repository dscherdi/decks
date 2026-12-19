import { splitPageCitations } from "@decks/core";

/** Where a citation is never turned into a link: code, maths and existing links. */
const SKIP = "code, pre, a, button, mjx-container, .math";

/** Turns "[p. N]" citations in rendered text into buttons that open that page. */
export function linkCitations(
  root: HTMLElement,
  label: (page: number) => string,
  title: (page: number) => string,
  onOpen: (page: number, anchor: HTMLElement) => void
): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (text.data.includes("[p") && !text.parentElement?.closest(SKIP)) nodes.push(text);
  }
  for (const node of nodes) {
    const parts = splitPageCitations(node.data);
    if (!parts.some((p) => "pages" in p)) continue;
    const fragment = doc.createDocumentFragment();
    for (const part of parts) {
      if ("text" in part) {
        fragment.append(part.text);
        continue;
      }
      part.pages.forEach((page, i) => {
        if (i > 0) fragment.append(" ");
        const button = doc.createElement("button");
        button.type = "button";
        button.className = "decks-nb-page-link decks-nb-page-inline";
        button.textContent = label(page);
        button.setAttribute("aria-label", title(page));
        button.addEventListener("click", () => onOpen(page, button));
        fragment.append(button);
      });
    }
    node.replaceWith(fragment);
  }
}
