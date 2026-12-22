import { citedNumber, splitPageCitations, type AiCitedCard } from "@decks/core";
import { setIcon } from "obsidian";

/** Where a citation is never turned into a link: code, maths and existing links. */
const SKIP = "code, pre, a, button, mjx-container, .math";

export interface PageLinks {
  label: (page: number) => string;
  title: (page: number) => string;
  onOpen: (page: number, anchor: HTMLElement) => void;
}

export interface CardLinks {
  /** The cards the answer cites, by the number its text uses. */
  cards: readonly AiCitedCard[];
  /** A card's name by its number in its own deck. */
  title: (n: number) => string;
  onOpen: (card: AiCitedCard, anchor: HTMLElement) => void;
}

function pageButton(doc: Document, page: number, links: PageLinks): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "decks-nb-page-link decks-nb-page-inline";
  button.textContent = links.label(page);
  button.setAttribute("aria-label", links.title(page));
  button.addEventListener("click", () => links.onOpen(page, button));
  return button;
}

/** A cited card's chip; a number no card has stays as words. */
function cardButton(doc: Document, n: number, links: CardLinks): HTMLButtonElement | string {
  const card = links.cards.find((c) => c.n === n);
  if (!card) return links.title(n);
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "decks-nb-page-link decks-nb-card-inline";
  const glyph = doc.createElement("span");
  glyph.className = "decks-nb-icon";
  setIcon(glyph, "layers");
  button.append(glyph, String(citedNumber(card)));
  button.setAttribute("aria-label", links.title(citedNumber(card)));
  button.addEventListener("click", () => links.onOpen(card, button));
  return button;
}

/** Turns "[p. N]" and "[card N]" in rendered text into buttons that open that page or card. */
export function linkCitations(root: HTMLElement, pages: PageLinks, cards: CardLinks): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (/\[(?:p|card)/i.test(text.data) && !text.parentElement?.closest(SKIP)) nodes.push(text);
  }
  for (const node of nodes) {
    const parts = splitPageCitations(node.data);
    if (parts.every((p) => "text" in p)) continue;
    const fragment = doc.createDocumentFragment();
    for (const part of parts) {
      if ("text" in part) {
        fragment.append(part.text);
        continue;
      }
      const buttons =
        "pages" in part
          ? part.pages.map((page) => pageButton(doc, page, pages))
          : part.cards.map((n) => cardButton(doc, n, cards));
      buttons.forEach((button, i) => {
        if (i > 0) fragment.append(" ");
        fragment.append(button);
      });
    }
    node.replaceWith(fragment);
  }
}
