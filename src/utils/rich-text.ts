import { formatSegments, I18n, type MessageParams } from "@decks/core";

/**
 * A translated message as DOM: values named in `code` become <code>, those in
 * `strong` become <strong>, the rest stays text.
 */
export function richText(
  parent: HTMLElement | DocumentFragment,
  template: string,
  params: MessageParams,
  style: { code?: readonly string[]; strong?: readonly string[] } = {},
): void {
  for (const segment of formatSegments(template, params, I18n.code)) {
    if (segment.value && segment.name && style.code?.includes(segment.name)) {
      parent.createEl("code", { text: segment.text, cls: "decks-code" });
    } else if (segment.value && segment.name && style.strong?.includes(segment.name)) {
      parent.createEl("strong", { text: segment.text });
    } else {
      parent.appendText(segment.text);
    }
  }
}

/** Fill an element (a setting's description) with a message whose every value is shown as code. */
export function setCodeText(el: HTMLElement, template: string, params: Record<string, string>): void {
  el.empty();
  richText(el, template, params, { code: Object.keys(params) });
}
