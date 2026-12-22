import { setIcon } from "obsidian";

/** Draws an Obsidian icon into the element, and again when the name changes. */
export function icon(node: HTMLElement, name: string) {
  node.addClass("decks-nb-icon");
  setIcon(node, name);
  return {
    update(next: string) {
      node.empty();
      setIcon(node, next);
    },
  };
}

/** Whatever opens over a notebook and closes on Escape before the notebook itself is left. */
export const NOTEBOOK_LAYERS =
  ".decks-nb-scrim, .decks-nb-peek, .decks-nb-answers-layer, .decks-nb-cardview, .decks-nb-one, .decks-nb-reader";

export type RenderMarkdown = (source: string, el: HTMLElement) => Promise<void>;

/** An action that renders markdown into the element, then runs `after` on what it drew. */
export function markdownAction(render: RenderMarkdown, after?: (el: HTMLElement) => void) {
  return (node: HTMLElement, content: string) => {
    let drawn = 0;
    const draw = (source: string): void => {
      const run = ++drawn;
      node.empty();
      void render(source, node).then(() => {
        if (after && run === drawn) after(node);
      });
    };
    node.addClass("decks-nb-md");
    draw(content);
    return { update: draw };
  };
}

/** A card's markdown as one plain line, for chips and labels. */
export function plainLine(text: string): string {
  return text
    .replace(/\{\{c\d+::(.*?)(::.*?)?\}\}/g, "$1")
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/[*_`~=#>$\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether a card's front holds a cloze deletion. */
export function isCloze(front: string): boolean {
  return /\{\{c\d+::/.test(front);
}
