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

export type RenderMarkdown = (source: string, el: HTMLElement) => void;

/** An action that renders markdown into the element with the given renderer. */
export function markdownAction(render: RenderMarkdown) {
  return (node: HTMLElement, content: string) => {
    node.addClass("decks-nb-md");
    node.empty();
    render(content, node);
    return {
      update(next: string) {
        node.empty();
        render(next, node);
      },
    };
  };
}

/** Plain text of a markdown line, for one-line previews. */
export function plainLine(text: string): string {
  return text
    .replace(/==([^=]+)==/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
