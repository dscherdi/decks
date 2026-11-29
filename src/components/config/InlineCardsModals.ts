import { Modal, type App } from "obsidian";
import { I18n, type InlineDelimiters } from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";
import { richText } from "../../utils/rich-text";
import type { DeckDelimiterChange, DeckInlineCount } from "../../services/inline-counts";

/** A yes/no modal that settles its promise once, a close counting as no. */
abstract class AnswerModal extends Modal {
  private settled = false;
  private responsive?: ResponsiveModalHandle;
  constructor(app: App, private answer: (yes: boolean) => void) {
    super(app);
  }

  protected settle(yes: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.answer(yes);
    this.close();
  }

  protected buttons(confirmText: string, danger: boolean): void {
    const row = this.contentEl.createDiv({ cls: "decks-modal-button-container" });
    row.createEl("button", { text: I18n.t.modals.confirm.cancel }).onclick = () => this.settle(false);
    const confirm = row.createEl("button", {
      text: confirmText,
      cls: danger ? "mod-cta decks-confirm-danger" : "mod-cta",
    });
    confirm.onclick = () => this.settle(true);
  }

  protected abstract render(): void;

  onOpen(): void {
    this.contentEl.empty();
    this.responsive = makeModalResponsive(this, ["decks-inline-confirm-modal"]);
    this.render();
  }

  onClose(): void {
    this.responsive?.dispose();
    this.responsive = undefined;
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.answer(false);
    }
  }
}

class TurnOnModal extends AnswerModal {
  constructor(
    app: App,
    private decks: DeckInlineCount[],
    private delimiter: string,
    answer: (yes: boolean) => void,
  ) {
    super(app, answer);
  }

  protected render(): void {
    const t = I18n.t.inlineCards;
    const el = this.contentEl;
    this.setTitle(t.turnOnTitle);
    const sum = (pick: (d: DeckInlineCount) => number) => this.decks.reduce((n, d) => n + pick(d), 0);
    richText(
      el.createEl("p", { cls: "decks-inline-confirm-body" }),
      t.turnOnBody,
      {
        sections: sum((d) => d.sections),
        decks: this.decks.length,
        delimiter: this.delimiter,
        cards: sum((d) => d.cards),
        headingCards: sum((d) => d.headingCards),
      },
      { code: ["delimiter"] },
    );
    const list = el.createDiv({ cls: "decks-inline-confirm-decks" });
    for (const deck of this.decks) {
      const row = list.createDiv({ cls: "decks-inline-confirm-deck" });
      row.createSpan({ text: deck.name });
      row.createSpan({
        cls: "decks-inline-confirm-muted",
        text: I18n.format(t.turnOnDeck, { sections: deck.sections, cards: deck.cards }),
      });
    }
    el.createEl("p", { cls: "decks-inline-confirm-note", text: t.turnOnHistory });
    this.buttons(t.turnOn, false);
  }
}

class DelimiterChangeModal extends AnswerModal {
  constructor(
    app: App,
    private before: InlineDelimiters,
    private after: InlineDelimiters,
    private decks: DeckDelimiterChange[],
    answer: (yes: boolean) => void,
  ) {
    super(app, answer);
  }

  protected render(): void {
    const t = I18n.t.inlineCards;
    const el = this.contentEl;
    const oneChanged = this.before.oneWay !== this.after.oneWay;
    const twoChanged = this.before.twoWay !== this.after.twoWay;
    this.setTitle(oneChanged && twoChanged ? t.confirmBothTitle : oneChanged ? t.confirmOneWayTitle : t.confirmTwoWayTitle);
    const pairs: Array<[string, string]> = [];
    if (oneChanged) pairs.push([this.before.oneWay, this.after.oneWay]);
    if (twoChanged) pairs.push([this.before.twoWay, this.after.twoWay]);
    for (const [from, to] of pairs) {
      const change = el.createDiv({ cls: "decks-inline-confirm-change" });
      change.createEl("code", { text: from, cls: "decks-code" });
      change.createSpan({ cls: "decks-inline-confirm-muted", text: "→", attr: { "aria-hidden": "true" } });
      change.createSpan({ cls: "decks-visually-hidden", text: t.confirmTo });
      change.createEl("code", { text: to, cls: "decks-code" });
    }
    const old = pairs.map(([from]) => from).join(" ");
    const next = pairs.map(([, to]) => to).join(" ");
    const stop = this.decks.reduce((n, d) => n + d.stop, 0);
    const start = this.decks.reduce((n, d) => n + d.start, 0);
    const list = el.createEl("ul", { cls: "decks-inline-confirm-list" });
    richText(list.createEl("li"), t.confirmStop, { cards: stop, decks: this.decks.filter((d) => d.stop > 0).length, old }, { code: ["old"], strong: ["cards"] });
    richText(list.createEl("li"), t.confirmStart, { lines: start, new: next }, { code: ["new"], strong: ["lines"] });
    if (this.decks.length > 0) {
      const table = el.createEl("table", { cls: "decks-inline-confirm-table" });
      const head = table.createEl("thead").createEl("tr");
      head.createEl("th", { text: t.columnDeck, attr: { scope: "col" } });
      head.createEl("th", { text: t.columnStop, cls: "decks-inline-confirm-num", attr: { scope: "col" } });
      head.createEl("th", { text: t.columnStart, cls: "decks-inline-confirm-num", attr: { scope: "col" } });
      const body = table.createEl("tbody");
      for (const deck of this.decks) {
        const row = body.createEl("tr");
        row.createEl("td", { text: deck.name });
        row.createEl("td", { text: String(deck.stop), cls: "decks-inline-confirm-num" });
        row.createEl("td", { text: String(deck.start), cls: "decks-inline-confirm-num" });
      }
    }
    richText(el.createEl("p", { cls: "decks-inline-confirm-note" }), t.confirmHistory, { new: next }, { code: ["new"] });
    this.buttons(t.changeButton, true);
  }
}

/** Asks before inline cards replace heading cards; true means go ahead. */
export function confirmInlineCardsOn(app: App, decks: DeckInlineCount[], delimiter: string): Promise<boolean> {
  return new Promise((resolve) => new TurnOnModal(app, decks, delimiter, resolve).open());
}

/** Asks before a delimiter change stops the cards written with the old one. */
export function confirmDelimiterChange(
  app: App,
  before: InlineDelimiters,
  after: InlineDelimiters,
  decks: DeckDelimiterChange[],
): Promise<boolean> {
  return new Promise((resolve) => new DelimiterChangeModal(app, before, after, decks, resolve).open());
}
