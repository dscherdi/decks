import { App, Modal } from "obsidian";
import { I18n } from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";
import { daysIn, quickSpan, QUICK_PICKS, type DaySpan, type QuickPick } from "./period";
import { fill } from "./format";

/** Picks the days the statistics show: a quick pick or a From/To pair. */
export class StatisticsDatesModal extends Modal {
  private from: string;
  private to: string;
  private responsiveHandle?: ResponsiveModalHandle;
  private noteEl: HTMLElement | null = null;
  private showButton: HTMLButtonElement | null = null;
  private fromInput: HTMLInputElement | null = null;
  private toInput: HTMLInputElement | null = null;
  private pickButtons = new Map<QuickPick, HTMLButtonElement>();

  constructor(
    app: App,
    initial: DaySpan,
    private readonly onPick: (span: DaySpan) => void
  ) {
    super(app);
    this.from = initial.from;
    this.to = initial.to;
  }

  onOpen(): void {
    const t = I18n.t;
    const s = t.statistics.screen;
    this.responsiveHandle = makeModalResponsive(this, ["decks-stats-dates-modal"]);
    this.setTitle(s.datesTitle);
    const { contentEl } = this;
    contentEl.empty();

    const labels: Record<QuickPick, string> = {
      thisWeek: t.statistics.thisWeek,
      lastWeek: s.lastWeek,
      thisMonth: t.statistics.thisMonth,
      lastMonth: s.lastMonth,
      thisYear: t.statistics.thisYear,
      lastYear: s.lastYear,
    };
    const picks = contentEl.createDiv({ cls: "decks-stats-dates-picks" });
    for (const pick of QUICK_PICKS) {
      const button = picks.createEl("button", { cls: "decks-stats-dates-pick", text: labels[pick] });
      button.type = "button";
      button.addEventListener("click", () => {
        const span = quickSpan(pick, new Date());
        this.from = span.from;
        this.to = span.to;
        this.sync();
      });
      this.pickButtons.set(pick, button);
    }

    const fields = contentEl.createDiv({ cls: "decks-stats-dates-fields" });
    this.fromInput = this.dateField(fields, s.dateFrom, this.from, (value) => (this.from = value));
    this.toInput = this.dateField(fields, s.dateTo, this.to, (value) => (this.to = value));

    this.noteEl = contentEl.createEl("p", { cls: "decks-stats-dates-note" });

    const actions = contentEl.createDiv({ cls: "decks-stats-dates-actions" });
    const cancel = actions.createEl("button", { text: s.cancel });
    cancel.type = "button";
    cancel.addEventListener("click", () => this.close());
    this.showButton = actions.createEl("button", { cls: "mod-cta", text: s.showDates });
    this.showButton.type = "button";
    this.showButton.addEventListener("click", () => {
      if (!this.valid()) return;
      this.close();
      this.onPick({ from: this.from, to: this.to });
    });
    this.sync();
  }

  onClose(): void {
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    this.pickButtons.clear();
    this.contentEl.empty();
  }

  private dateField(parent: HTMLElement, label: string, value: string, set: (value: string) => void): HTMLInputElement {
    const field = parent.createEl("label", { cls: "decks-stats-dates-field" });
    field.createSpan({ text: label });
    const input = field.createEl("input", { type: "date" });
    input.value = value;
    input.addEventListener("input", () => {
      set(input.value);
      this.sync();
    });
    return input;
  }

  private valid(): boolean {
    return this.from !== "" && this.to !== "" && this.from <= this.to;
  }

  private sync(): void {
    const s = I18n.t.statistics.screen;
    if (this.fromInput) {
      this.fromInput.value = this.from;
      this.fromInput.max = this.to;
    }
    if (this.toInput) {
      this.toInput.value = this.to;
      this.toInput.min = this.from;
    }
    const now = new Date();
    for (const [pick, button] of this.pickButtons) {
      const span = quickSpan(pick, now);
      button.toggleClass("decks-stats-dates-pick-on", span.from === this.from && span.to === this.to);
    }
    const valid = this.valid();
    if (this.noteEl) {
      this.noteEl.setText(valid ? fill(s.datesNote, { days: daysIn({ from: this.from, to: this.to }) }) : s.datesBackwards);
      this.noteEl.toggleClass("decks-stats-dates-error", !valid);
    }
    if (this.showButton) this.showButton.disabled = !valid;
  }
}
