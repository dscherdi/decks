import { Modal, setIcon, type App } from "obsidian";
import {
  I18n,
  creditDays,
  formatSegments,
  type CreditGrant,
  type CreditHistory,
  type CreditSpend,
  type CreditSpendKind,
} from "@decks/core";
import { creditNumber, type ProCredits } from "../ai-notebook/credits.svelte";
import { makeModalResponsive, type ResponsiveModalHandle } from "../utils/responsive-modal";
import { addExternalIcon } from "../utils/external-icon";

const SPEND_ICONS: Record<CreditSpendKind, string> = {
  cards: "layers",
  exam: "list-checks",
  pages: "file-text",
  chat: "message-square",
  other: "sparkles",
};

const GRANT_PLACES: Record<Exclude<CreditGrant["source"], "free">, string> = {
  apple: "App Store",
  google: "Google Play",
  web: "decksmd.app",
  admin: "",
};

interface HistoryRow {
  icon: string;
  name: string;
  sub?: string;
  amount: string;
}

/** What the account's credits were spent on, day by day, and where they came from. */
export class CreditHistoryModal extends Modal {
  private responsiveHandle?: ResponsiveModalHandle;
  private shown = false;

  constructor(
    app: App,
    private readonly credits: ProCredits,
    private readonly fetchHistory: () => Promise<CreditHistory | null>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.shown = true;
    this.setTitle(I18n.t.credits.title);
    this.responsiveHandle = makeModalResponsive(this, ["decks-credits-modal"]);
    this.load().catch(console.error);
  }

  onClose(): void {
    this.shown = false;
    this.responsiveHandle?.dispose();
    this.responsiveHandle = undefined;
    this.contentEl.empty();
  }

  private async load(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.createEl("p", { cls: "decks-credits-foot", text: I18n.t.statistics.loading });
    const [history] = await Promise.all([this.fetchHistory(), this.credits.refresh()]);
    if (this.shown) this.render(history);
  }

  private render(history: CreditHistory | null): void {
    const t = I18n.t.credits;
    const { contentEl } = this;
    contentEl.empty();
    if (this.credits.metered) this.renderBalance(contentEl);
    if (!history) {
      const foot = contentEl.createDiv({ cls: "decks-credits-foot" });
      foot.createEl("p", { text: I18n.t.settings.ai.accountError });
      foot
        .createEl("button", { text: I18n.t.statistics.tryAgain })
        .addEventListener("click", () => void this.load().catch(console.error));
      return;
    }
    for (const day of creditDays(history)) {
      contentEl.createEl("h3", { cls: "decks-credits-day", text: dayName(day.day) });
      const group = contentEl.createDiv({ cls: "decks-credits-group" });
      for (const spend of day.spent) this.renderRow(group, spendRow(spend));
      for (const grant of day.grants) this.renderRow(group, grantRow(grant));
    }
    contentEl.createEl("p", {
      cls: "decks-credits-foot",
      text: history.spent.length === 0 ? t.historyEmpty : t.historyNote,
    });
  }

  private renderBalance(parent: HTMLElement): void {
    const t = I18n.t.credits;
    const top = parent.createDiv({ cls: "decks-credits-top" });
    const text = top.createDiv({ cls: "decks-credits-grow" });
    const balance = text.createDiv({ cls: "decks-credits-balance" });
    for (const part of formatSegments(t.balance, { count: creditNumber(this.credits.balance) }, I18n.code)) {
      balance.createSpan({ cls: part.value ? "decks-credits-num" : "", text: part.text });
    }
    text.createDiv({ cls: "decks-credits-sub", text: t.neverExpire });
    const buy = top.createEl("button", { cls: "mod-cta", text: t.buy });
    addExternalIcon(buy);
    buy.addEventListener("click", () => this.credits.buy());
  }

  private renderRow(parent: HTMLElement, row: HistoryRow): void {
    const el = parent.createDiv({ cls: "decks-credits-row" });
    setIcon(el.createSpan({ cls: "decks-credits-row-icon" }), row.icon);
    const text = el.createDiv({ cls: "decks-credits-grow" });
    text.createDiv({ text: row.name });
    if (row.sub) text.createDiv({ cls: "decks-credits-sub", text: row.sub });
    el.createSpan({ cls: "decks-credits-num", text: row.amount });
  }
}

function spendRow(spend: CreditSpend): HistoryRow {
  const t = I18n.t.credits;
  const names: Record<CreditSpendKind, string> = {
    cards: t.kindCards,
    exam: t.kindExam,
    pages: t.kindPages,
    chat: I18n.format(t.kindChat, { count: spend.requests }),
    other: t.kindOther,
  };
  return {
    icon: SPEND_ICONS[spend.kind] ?? "sparkles",
    name: names[spend.kind] ?? t.kindOther,
    amount: taken(spend.credits),
  };
}

function grantRow(grant: CreditGrant): HistoryRow {
  const t = I18n.t.credits;
  const refunded = grant.refunded_at !== null;
  const names: Record<CreditGrant["source"], string> = {
    free: t.free,
    admin: t.added,
    apple: I18n.format(t.bought, { count: creditNumber(grant.credits) }),
    google: I18n.format(t.bought, { count: creditNumber(grant.credits) }),
    web: I18n.format(t.bought, { count: creditNumber(grant.credits) }),
  };
  const place = grant.source === "free" ? (refunded ? "" : t.freeWhen) : GRANT_PLACES[grant.source];
  return {
    icon: refunded ? "undo-2" : grant.source === "free" ? "gift" : "plus",
    name: refunded ? t.refunded : names[grant.source],
    sub: place || undefined,
    amount: refunded ? taken(grant.clawed_back) : `+${creditNumber(grant.credits)}`,
  };
}

function taken(credits: number): string {
  return `−${credits.toLocaleString(I18n.code, { maximumFractionDigits: credits < 10 ? 1 : 0 })}`;
}

function dayName(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return new Intl.RelativeTimeFormat(I18n.code, { numeric: "auto" }).format(0, "day");
  }
  return date.toLocaleDateString(I18n.code, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
