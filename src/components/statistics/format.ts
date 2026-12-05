import { I18n, formatSegments } from "@decks/core";

export type MessageParams = Record<string, string | number>;

export interface MessagePiece {
  text: string;
  value: boolean;
  name?: string;
}

/** The filled template in pieces; numbers pick the plural form first, then show in the language's own digits. */
export function messagePieces(template: string, params: MessageParams): MessagePiece[] {
  return formatSegments(template, params, I18n.code).map((part) => {
    const raw = part.value && part.name !== undefined ? params[part.name] : undefined;
    return typeof raw === "number" ? { ...part, text: raw.toLocaleString(I18n.code) } : part;
  });
}

export function fill(template: string, params: MessageParams): string {
  return messagePieces(template, params)
    .map((piece) => piece.text)
    .join("");
}
