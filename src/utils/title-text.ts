import { titleMarkdown } from "@decks/core";

export interface TitleText {
  /** A heading or card front as the note writes it. */
  text: string;
  render: (source: string, el: HTMLElement) => void;
}

/** Without any of these the renderer would only return the same words. */
const MARKUP = /[$`*_~<\\&]|==|%%/;

/** Shows a heading or card front as a title, its Markdown rendered instead of printed. */
export function titleText(node: HTMLElement, title: TitleText): { update: (title: TitleText) => void } {
  let shown: string | null = null;

  function show({ text, render }: TitleText): void {
    const source = titleMarkdown(text);
    if (source === shown) return;
    shown = source;
    if (!MARKUP.test(source)) {
      node.textContent = source;
      return;
    }
    // Rendering can finish late, so each title gets an element of its own.
    const slot = node.ownerDocument.createElement("span");
    node.replaceChildren(slot);
    render(source, slot);
  }

  node.classList.add("decks-title-text");
  show(title);
  return { update: show };
}
