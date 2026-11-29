import {
  CanvasParser,
  findFlashcardSegment,
  formatSegments,
  I18n,
  inlineDelimitersFrom,
  locateCardHost,
  maskInlineSpans,
  type InlineCardSplit,
  type InlineDelimiters,
  type InlineEditRefusal,
  type MessageSegment,
} from "@decks/core";
import type { Flashcard } from "../database/types";
import { parsingSettings } from "./parsing-settings";

/** The delimiter a question would split on, for the refusal message. */
function delimiterIn(question: string, delimiters: InlineDelimiters): string {
  return maskInlineSpans(question).includes(delimiters.twoWay) ? delimiters.twoWay : delimiters.oneWay;
}

/** The same message in pieces, so the form can show the delimiter as code. */
export function inlineRefusalSegments(
  refusal: InlineEditRefusal,
  question: string,
  delimiters: InlineDelimiters,
): MessageSegment[] {
  if (refusal !== "question_delimiter") return [{ text: inlineRefusalMessage(refusal, question, delimiters), value: false }];
  return formatSegments(I18n.t.inlineCards.refuseDelimiter, { delimiter: delimiterIn(question, delimiters) }, I18n.code);
}

/** Why an inline card can't be saved, in the language in force. */
export function inlineRefusalMessage(
  refusal: InlineEditRefusal,
  question: string,
  delimiters: InlineDelimiters,
): string {
  switch (refusal) {
    case "empty_question":
      return I18n.t.cardEdit.frontEmpty;
    case "empty_answer":
      return I18n.t.cardEdit.backEmpty;
    case "question_newline":
      return I18n.t.inlineCards.refuseNewline;
    case "question_delimiter":
      return I18n.format(I18n.t.inlineCards.refuseDelimiter, { delimiter: delimiterIn(question, delimiters) });
  }
}

/** What the edit form needs of an inline card's line. */
export interface InlineEditSource {
  line: string;
  split: InlineCardSplit;
  delimiters: InlineDelimiters;
}

/** A canvas text node's markdown, or null when the node is gone. */
export function canvasNodeText(content: string, nodeId: string | null | undefined): string | null {
  if (!nodeId) return null;
  try {
    const node = CanvasParser.parseCanvas(content).nodes.find((n) => n.id === nodeId);
    return node ? node.text : null;
  } catch {
    return null;
  }
}

/** A card's line range in its note; an inline card is looked for when no heading or row holds it. */
export function findCardRange(
  lines: string[],
  card: Pick<Flashcard, "id" | "type" | "front" | "back" | "breadcrumb" | "clozeOrder">,
): { start: number; end: number } | null {
  const segment = findFlashcardSegment(lines, card);
  if (segment || (card.type !== "table" && card.type !== "cloze")) return segment;
  const inline = inlineDelimitersFrom(parsingSettings());
  const host = locateCardHost(lines, card, { headerLevels: 0, cloze: true, inline }, { wholeText: true });
  return host ? { start: host.start, end: host.end } : null;
}
