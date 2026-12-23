import { Modal, Setting, setIcon, type App } from "obsidian";
import {
  I18n,
  choiceCounts,
  choiceServes,
  lengthChoices,
  SESSION_STEPS,
  sessionStart,
  typedNumber,
  type ReviewOrder,
  type SessionCardCounts,
  type SessionCards,
  type SessionLimits,
  type SessionNumbers,
  type SessionOptions,
} from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";

/** What the dialog needs about a deck or group: its cards by kind, today's offer and the profile behind it. */
export interface SessionChoiceInfo extends SessionCardCounts, SessionLimits {
  title: string;
  /** The one profile the decks share, if they share one. */
  profileName: string | null;
  order: ReviewOrder;
  minutes: number;
}

type NumberKey = keyof SessionNumbers;

const NUMBER_KEYS: readonly NumberKey[] = ["newCards", "dueCards", "lateCards"];

interface NumberRow {
  setting: Setting;
  input: HTMLInputElement;
  less: HTMLButtonElement;
  more: HTMLButtonElement;
}

/** One review session's own cards, numbers, order and length; the profile keeps its settings. */
export class SessionOptionsModal extends Modal {
  private cards: SessionCards = "all";
  private numbers: SessionNumbers;
  private order: ReviewOrder;
  private minutes: number;
  private handle: ResponsiveModalHandle | null = null;
  private kindButtons = new Map<SessionCards, HTMLButtonElement>();
  private numberRows = new Map<NumberKey, NumberRow>();
  private startButton: HTMLButtonElement | null = null;

  constructor(
    app: App,
    private readonly choice: SessionChoiceInfo,
    private readonly onStart: (options: SessionOptions) => void
  ) {
    super(app);
    this.numbers = sessionStart(choice);
    this.order = choice.order;
    this.minutes = choice.minutes;
  }

  onOpen(): void {
    this.handle = makeModalResponsive(this, ["decks-so-modal"]);
    this.build();
    this.update();
  }

  onClose(): void {
    this.handle?.dispose();
    this.handle = null;
    this.contentEl.empty();
  }

  private kindLabel(kind: SessionCards): string {
    const so = I18n.t.sessionOptions;
    return kind === "late" ? so.lateOnly : kind === "today" ? so.todayOnly : kind === "new" ? so.newOnly : so.everything;
  }

  private build(): void {
    const so = I18n.t.sessionOptions;
    const { contentEl, choice } = this;
    contentEl.empty();
    this.titleEl.setText(so.open);
    const sub = choice.profileName ? I18n.format(so.sub, { name: choice.profileName }) : so.subPlain;
    contentEl.createEl("p", { cls: "decks-so-sub", text: `${choice.title} · ${sub}` });

    const kinds = contentEl.createDiv({ cls: "decks-so-kinds", attr: { role: "radiogroup", "aria-label": so.cards } });
    for (const kind of ["all", "late", "today", "new"] as const) {
      const button = kinds.createEl("button", { cls: "decks-so-kind", text: this.kindLabel(kind), attr: { type: "button", role: "radio" } });
      button.addEventListener("click", () => {
        this.cards = kind;
        this.update();
      });
      this.kindButtons.set(kind, button);
    }
    const names: Record<NumberKey, string> = { newCards: so.newCards, dueCards: so.dueToday, lateCards: so.lateCards };
    for (const key of NUMBER_KEYS) this.numberRows.set(key, this.numberRow(key, names[key]));

    const config = I18n.t.config;
    const orderLabel = (order: ReviewOrder): string => (order === "random" ? config.reviewOrderRandomLabel : config.reviewOrderOldestDue);
    new Setting(contentEl)
      .setName(so.order)
      .setDesc(I18n.format(so.profileValue, { count: orderLabel(choice.order) }))
      .addDropdown((dropdown) => {
        dropdown.addOption("due-date", config.reviewOrderOldestDue);
        dropdown.addOption("random", config.reviewOrderRandomLabel);
        dropdown.setValue(this.order).onChange((value) => {
          this.order = value === "random" ? "random" : "due-date";
        });
      });

    const minutesText = (minutes: number): string => I18n.format(so.minutesValue, { minutes });
    new Setting(contentEl)
      .setName(so.length)
      .setDesc(I18n.format(so.settingsValue, { value: minutesText(choice.minutes) }))
      .addDropdown((dropdown) => {
        for (const minutes of lengthChoices(choice.minutes)) dropdown.addOption(String(minutes), minutesText(minutes));
        dropdown.setValue(String(this.minutes)).onChange((value) => {
          this.minutes = Number(value);
        });
      });

    const footer = contentEl.createDiv({ cls: "decks-so-footer" });
    const cancel = footer.createEl("button", { text: config.cancel, attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    this.startButton = footer.createEl("button", { cls: "mod-cta", attr: { type: "button" } });
    this.startButton.addEventListener("click", () => this.start());
  }

  /** Cards of a kind there are to study, which no number needs to pass. */
  private waiting(key: NumberKey): number {
    const { fresh, today, late } = this.choice;
    return { newCards: fresh, dueCards: today, lateCards: late }[key];
  }

  private setNumber(key: NumberKey, value: number): void {
    this.numbers = { ...this.numbers, [key]: Math.max(0, Math.min(this.waiting(key), value)) };
    this.update();
  }

  private numberRow(key: NumberKey, name: string): NumberRow {
    const so = I18n.t.sessionOptions;
    const setting = new Setting(this.contentEl).setName(name);
    const group = setting.controlEl.createDiv({ cls: "decks-so-stepper", attr: { role: "group", "aria-label": name } });
    const step = (icon: string, label: string, by: number): HTMLButtonElement => {
      const button = group.createEl("button", { cls: "decks-so-step", attr: { type: "button", "aria-label": I18n.format(label, { name }) } });
      setIcon(button, icon);
      button.addEventListener("click", () => this.setNumber(key, this.numbers[key] + by));
      return button;
    };
    const less = step("minus", so.fewer, -SESSION_STEPS[key]);
    const input = group.createEl("input", { cls: "decks-so-value", attr: { type: "text", inputmode: "numeric", "aria-label": name } });
    const more = step("plus", so.more, SESSION_STEPS[key]);
    input.addEventListener("focus", () => input.select());
    input.addEventListener("input", () => {
      const typed = typedNumber(input.value);
      if (typed !== null) this.setNumber(key, typed);
    });
    input.addEventListener("blur", () => this.showNumber(input, key));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") input.blur();
    });
    return { setting, input, less, more };
  }

  private showNumber(input: HTMLInputElement, key: NumberKey): void {
    input.value = this.numbers[key].toLocaleString(I18n.code);
  }

  private update(): void {
    const so = I18n.t.sessionOptions;
    const counts = choiceCounts(this.choice, this.numbers);
    const serves = choiceServes(this.cards);
    for (const [kind, button] of this.kindButtons) {
      const on = kind === this.cards;
      button.toggleClass("is-active", on);
      button.setAttr("aria-checked", on ? "true" : "false");
      button.disabled = kind !== "all" && counts[kind] === 0;
    }
    for (const [key, { setting, input, less, more }] of this.numberRows) {
      const on = serves[key];
      const waiting = this.waiting(key);
      setting.setDesc(on ? I18n.format(key === "lateCards" ? so.lateWaiting : so.waiting, { count: waiting.toLocaleString(I18n.code) }) : so.notServed);
      setting.settingEl.toggleClass("decks-so-off", !on);
      input.disabled = !on;
      less.disabled = !on || this.numbers[key] === 0;
      more.disabled = !on || this.numbers[key] >= waiting;
      if (input !== input.doc.activeElement) this.showNumber(input, key);
    }
    if (this.startButton) {
      this.startButton.setText(I18n.format(so.start, { count: counts[this.cards] }));
      this.startButton.disabled = counts[this.cards] === 0;
    }
  }

  private start(): void {
    const options: SessionOptions = {
      cards: this.cards,
      ...this.numbers,
      reviewOrder: this.order,
      minutes: this.minutes,
    };
    this.close();
    this.onStart(options);
  }
}
