import { blockInsertion } from "@decks/core";

export type MarkdownFormat = "bold" | "highlight" | "code" | "codeBlock" | "formula" | "list";

export interface TextEdit {
  text: string;
  from: number;
  to: number;
}

const WRAPS: Partial<Record<MarkdownFormat, string>> = { bold: "**", highlight: "==", code: "`" };

/** Puts `mark` around the selection, or takes it off when it is already there. */
function wrap(text: string, from: number, to: number, mark: string): TextEdit {
  const width = mark.length;
  if (text.slice(from - width, from) === mark && text.slice(to, to + width) === mark) {
    return { text: text.slice(0, from - width) + text.slice(from, to) + text.slice(to + width), from: from - width, to: to - width };
  }
  return { text: text.slice(0, from) + mark + text.slice(from, to) + mark + text.slice(to), from: from + width, to: to + width };
}

/** Puts a block on lines of its own around the selection, which stays selected inside it. */
function block(text: string, from: number, to: number, open: string, close: string): TextEdit {
  const before = from > 0 && text[from - 1] !== "\n" ? "\n" : "";
  const after = to < text.length && text[to] !== "\n" ? "\n" : "";
  const start = from + before.length + open.length + 1;
  const inside = text.slice(from, to);
  return {
    text: `${text.slice(0, from)}${before}${open}\n${inside}\n${close}${after}${text.slice(to)}`,
    from: start,
    to: start + inside.length,
  };
}

function toggleList(text: string, from: number, to: number): TextEdit {
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const next = text.indexOf("\n", to);
  const end = next < 0 ? text.length : next;
  const lines = text.slice(start, end).split("\n");
  const listed = lines.every((line) => line.startsWith("- "));
  const changed = lines.map((line) => (listed ? line.slice(2) : line.startsWith("- ") ? line : `- ${line}`)).join("\n");
  return { text: text.slice(0, start) + changed + text.slice(end), from: start + changed.length, to: start + changed.length };
}

/** One press of a formatting button; a one-line field only gets marks that stay on its line. */
export function applyMarkdownFormat(
  text: string,
  from: number,
  to: number,
  format: MarkdownFormat,
  multiline: boolean,
): TextEdit {
  const mark = WRAPS[format];
  if (mark) return wrap(text, from, to, mark);
  if (format === "list") return toggleList(text, from, to);
  if (format === "codeBlock") return block(text, from, to, "```", "```");
  const lineStart = text.lastIndexOf("\n", from - 1) + 1;
  const lineEnd = text.indexOf("\n", to);
  const alone = text.slice(lineStart, from).trim() === "" && text.slice(to, lineEnd < 0 ? text.length : lineEnd).trim() === "";
  return multiline && from === to && alone ? block(text, from, to, "$$", "$$") : wrap(text, from, to, "$");
}

/** Puts `inserted` in place of the selection, with the caret after it. */
export function insertText(text: string, from: number, to: number, inserted: string): TextEdit {
  const at = from + inserted.length;
  return { text: text.slice(0, from) + inserted + text.slice(to), from: at, to: at };
}

/** Puts an image on lines of its own where the field has several, else beside the selection. */
export function insertImage(text: string, from: number, to: number, embed: string, multiline: boolean): TextEdit {
  if (!multiline) return insertText(text, to, to, embed);
  const place = blockInsertion(text, to, to, embed);
  return { text: text.slice(0, place.from) + place.insert + text.slice(place.to), from: place.caret, to: place.caret };
}
