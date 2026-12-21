import { Modal, Setting, setIcon, type App } from "obsidian";
import {
  I18n,
  choiceCounts,
  choiceServes,
  type ReviewOrder,
  type SessionCardCounts,
  type SessionCards,
  type SessionOptions,
} from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";

/** What the dialog needs about a deck or group: its cards by kind, today's offer and the profile behind it. */
export interface SessionChoiceInfo extends SessionCardCounts {
  title: string;
  /** The one profile the decks share, if they share one. */
  profileName: string | null;
  newOffer: number;
  reviewOffer: number;
  newPerDay: number | null;
  reviewsPerDay: number | null;
  order: ReviewOrder;
  minutes: number;
}

const LENGTHS = [10, 15, 20, 25, 30, 45, 60, 90];
const STEP_MAX = 9999;

interface Stepper {
  setting: Setting;
  value: HTMLElement;
  less: HTMLButtonElement;
  more: HTMLButtonElement;
}

/** One review session's own cards, numbers, order and length; the profile keeps its settings. */
export class SessionOptionsModal extends Modal {
  private cards: SessionCards = "all";
  private newCards: number;
  private reviews: number;
  private order: ReviewOrder;
  private minutes: number;
  private handle: ResponsiveModalHandle | null = null;
  private kindButtons = new Map<SessionCards, HTMLButtonElement>();
  private lateLine: HTMLElement | null = null;
  private newStepper: Stepper | null = null;
  private reviewStepper: Stepper | null = null;
  private startButton: HTMLButtonElement | null = null;

  constructor(
    app: App,
    private readonly choice: SessionChoiceInfo,
    private readonly onStart: (options: SessionOptions) => void
  ) {
    super(app);
    this.newCards = choice.newOffer;
    this.reviews = choice.reviewOffer;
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

    contentEl.createDiv({ cls: "decks-so-label", text: so.cards });
    const kinds = contentEl.createDiv({ cls: "decks-so-kinds", attr: { role: "radiogroup", "aria-label": so.cards } });
    for (const kind of ["all", "late", "today", "new"] as const) {
      const button = kinds.createEl("button", { cls: "decks-so-kind", text: this.kindLabel(kind), attr: { type: "button", role: "radio" } });
      button.addEventListener("click", () => {
        this.cards = kind;
        this.update();
      });
      this.kindButtons.set(kind, button);
    }
    this.lateLine = contentEl.createDiv({ cls: "decks-so-late" });

    this.newStepper = this.stepper(so.newCards, (by) => (this.newCards = clamp(this.newCards + by * 5)));
    this.reviewStepper = this.stepper(so.reviews, (by) => (this.reviews = clamp(this.reviews + by * 10)));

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

    const lengths = [...new Set([...LENGTHS, choice.minutes])].sort((a, b) => a - b);
    const minutesText = (minutes: number): string => I18n.format(so.minutesValue, { minutes });
    new Setting(contentEl)
      .setName(so.length)
      .setDesc(I18n.format(so.settingsValue, { value: minutesText(choice.minutes) }))
      .addDropdown((dropdown) => {
        for (const minutes of lengths) dropdown.addOption(String(minutes), minutesText(minutes));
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

  private stepper(name: string, step: (by: number) => void): Stepper {
    const setting = new Setting(this.contentEl).setName(name);
    const group = setting.controlEl.createDiv({ cls: "decks-so-stepper", attr: { role: "group", "aria-label": name } });
    const less = group.createEl("button", { cls: "decks-so-step", attr: { type: "button", "aria-label": `${name} −` } });
    setIcon(less, "minus");
    const value = group.createSpan({ cls: "decks-so-value" });
    const more = group.createEl("button", { cls: "decks-so-step", attr: { type: "button", "aria-label": `${name} +` } });
    setIcon(more, "plus");
    less.addEventListener("click", () => {
      step(-1);
      this.update();
    });
    more.addEventListener("click", () => {
      step(1);
      this.update();
    });
    return { setting, value, less, more };
  }

  private update(): void {
    const so = I18n.t.sessionOptions;
    const { choice } = this;
    const counts = choiceCounts(choice, this.newCards, this.reviews);
    const serves = choiceServes(this.cards);
    for (const [kind, button] of this.kindButtons) {
      const on = kind === this.cards;
      button.toggleClass("is-active", on);
      button.setAttr("aria-checked", on ? "true" : "false");
      button.disabled = kind !== "all" && counts[kind] === 0;
    }
    if (this.lateLine) {
      this.lateLine.empty();
      this.lateLine.toggleClass("decks-so-late-none", choice.late === 0);
      if (choice.late > 0) {
        setIcon(this.lateLine.createSpan({ cls: "decks-so-late-icon" }), "clock");
        this.lateLine.createSpan({ text: I18n.format(so.lateCards, { count: choice.late }) });
      }
    }
    const kindName = this.kindLabel(this.cards);
    this.updateStepper(
      this.newStepper,
      this.newCards,
      serves.fresh,
      serves.fresh
        ? choice.newPerDay !== null
          ? I18n.format(so.profileValue, { count: choice.newPerDay })
          : ""
        : I18n.format(so.servesNoNew, { choice: kindName })
    );
    this.updateStepper(
      this.reviewStepper,
      this.reviews,
      serves.reviews,
      serves.reviews
        ? choice.reviewsPerDay !== null
          ? I18n.format(so.profileValue, { count: choice.reviewsPerDay })
          : ""
        : I18n.format(so.servesNoReviews, { choice: kindName })
    );
    if (this.startButton) {
      this.startButton.setText(I18n.format(so.start, { count: counts[this.cards] }));
      this.startButton.disabled = counts[this.cards] === 0;
    }
  }

  private updateStepper(stepper: Stepper | null, value: number, on: boolean, desc: string): void {
    if (!stepper) return;
    stepper.value.setText(value.toLocaleString(I18n.code));
    stepper.setting.setDesc(desc);
    stepper.setting.settingEl.toggleClass("decks-so-off", !on);
    stepper.less.disabled = !on || value === 0;
    stepper.more.disabled = !on || value >= STEP_MAX;
  }

  private start(): void {
    const options: SessionOptions = {
      cards: this.cards,
      newCards: this.newCards,
      reviews: this.reviews,
      reviewOrder: this.order,
      minutes: this.minutes,
    };
    this.close();
    this.onStart(options);
  }
}

function clamp(value: number): number {
  return Math.max(0, Math.min(STEP_MAX, value));
}
