import {
  I18n,
  freeCreditsLow,
  isShortOf,
  lecturesFor,
  type CreditBalance,
  type CreditEstimates,
} from "@decks/core";
import type { ProAccount } from "../services/DecksProAuth";

export interface ProCreditsDeps {
  fetchAccount: () => Promise<ProAccount | null>;
  isSignedIn: () => Promise<boolean>;
  /** Opens the page credits are bought on. */
  openStore: () => void;
  openHistory: () => void;
  offerDismissed: () => boolean;
  dismissOffer: () => void;
}

/** Paying can take a few looks back at the vault. */
const STORE_VISIT_MS = 30 * 60_000;

/** The signed-in account's credits, shared by every screen that spends or shows them. */
export class ProCredits {
  account = $state<ProAccount | null>(null);
  /** False until the account was asked for once, whatever came back. */
  checked = $state(false);
  private offerGone = $state(false);
  private loading: Promise<void> | null = null;
  private next: Promise<void> | null = null;
  /** Until when a return to the window reads the balance again, after the store page was opened. */
  private storeUntil = 0;

  constructor(private readonly deps: ProCreditsDeps) {
    this.offerGone = deps.offerDismissed();
  }

  /** The account pays with credits; a subscription or an own key does not. */
  get metered(): boolean {
    const account = this.account;
    return Boolean(account && !account.entitled && account.credits && account.estimates);
  }

  get credits(): CreditBalance | null {
    return this.metered ? (this.account?.credits ?? null) : null;
  }

  get estimates(): CreditEstimates | null {
    return this.metered ? (this.account?.estimates ?? null) : null;
  }

  get balance(): number {
    return this.credits?.balance ?? 0;
  }

  get lectures(): number {
    return this.estimates ? lecturesFor(this.estimates, this.balance) : 0;
  }

  get offerPacks(): boolean {
    return Boolean(this.credits && this.estimates && !this.offerGone && freeCreditsLow(this.estimates, this.credits));
  }

  /** Whether the balance is too small for a run of this size. */
  short(need: number | null): boolean {
    return this.metered && need !== null && isShortOf(need, this.balance);
  }

  refresh(): Promise<void> {
    this.loading ??= this.load().finally(() => (this.loading = null));
    return this.loading;
  }

  /** Read the balance after something changed it: a request already on its way may have missed that. */
  reload(): Promise<void> {
    if (!this.loading) return this.refresh();
    this.next ??= this.loading
      .catch(() => {})
      .then(() => {
        this.next = null;
        return this.refresh();
      });
    return this.next;
  }

  private async load(): Promise<void> {
    try {
      const account = await this.deps.fetchAccount();
      // A failed check keeps the last balance rather than hiding it.
      if (account || !(await this.deps.isSignedIn())) this.account = account;
    } finally {
      this.checked = true;
    }
  }

  buy(): void {
    this.storeUntil = Date.now() + STORE_VISIT_MS;
    this.deps.openStore();
  }

  /** The window is in front again: a pack bought meanwhile belongs in the balance. */
  returned(): void {
    if (Date.now() < this.storeUntil) void this.reload();
  }

  showHistory(): void {
    this.deps.openHistory();
  }

  dismissOffer(): void {
    this.offerGone = true;
    this.deps.dismissOffer();
  }
}

/** A number the way the display language writes it: 1,146 or 1.146. */
export function creditNumber(value: number): string {
  return value.toLocaleString(I18n.code);
}
