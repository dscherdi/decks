import type { ProAccount } from "../services/DecksProAuth";
import type { ProCreditsDeps } from "../ai-notebook/credits.svelte";

// The rune is a compiler macro; here a field simply holds its value.
(globalThis as { $state?: <T>(value: T) => T }).$state = (value) => value;
const { ProCredits } = jest.requireActual<
  typeof import("../ai-notebook/credits.svelte")
>("../ai-notebook/credits.svelte.ts");

const ESTIMATES = { read_page: 0.25, cards_page: 0.9, question: 1.1 };

function account(patch: Partial<ProAccount> = {}): ProAccount {
  return {
    user: { id: "u1", email: "a@b.test" },
    entitled: false,
    subscription: null,
    devices: [],
    credits: { balance: 100, free: 100, paid: 0 },
    estimates: ESTIMATES,
    ...patch,
  } as ProAccount;
}

function setup(first: ProAccount | null, signedIn = true) {
  const state = { account: first, signedIn, asked: 0, dismissed: false, stores: 0 };
  const deps: ProCreditsDeps = {
    fetchAccount: async () => {
      state.asked += 1;
      return state.account;
    },
    isSignedIn: async () => state.signedIn,
    openStore: () => void (state.stores += 1),
    openHistory: () => undefined,
    offerDismissed: () => state.dismissed,
    dismissOffer: () => void (state.dismissed = true),
  };
  return { credits: new ProCredits(deps), state };
}

describe("ProCredits", () => {
  it("counts credits only for an account without a subscription", async () => {
    const { credits, state } = setup(account());
    expect(credits.checked).toBe(false);
    await credits.refresh();
    expect(credits.checked).toBe(true);
    expect(credits.metered).toBe(true);
    expect(credits.balance).toBe(100);

    state.account = account({ entitled: true });
    await credits.refresh();
    expect(credits.metered).toBe(false);
    expect(credits.short(5_000)).toBe(false);
  });

  it("does not count credits against a backend that sends none", async () => {
    const { credits } = setup(account({ credits: undefined, estimates: undefined }));
    await credits.refresh();
    expect(credits.metered).toBe(false);
  });

  it("keeps the last balance when the check fails, and drops it on sign-out", async () => {
    const { credits, state } = setup(account());
    await credits.refresh();
    state.account = null;
    await credits.refresh();
    expect(credits.balance).toBe(100);
    state.signedIn = false;
    await credits.refresh();
    expect(credits.account).toBeNull();
  });

  it("asks once when several screens refresh together", async () => {
    const { credits, state } = setup(account());
    await Promise.all([credits.refresh(), credits.refresh(), credits.refresh()]);
    expect(state.asked).toBe(1);
  });

  it("reads the balance on every return for a while after the store was opened", async () => {
    const { credits, state } = setup(account());
    credits.returned();
    expect(state.asked).toBe(0);
    const opened = Date.now();
    const now = jest.spyOn(Date, "now").mockReturnValue(opened);
    credits.buy();
    expect(state.stores).toBe(1);
    // A look back at the vault before paying, then the return from the payment.
    for (const asked of [1, 2]) {
      now.mockReturnValue(opened + asked * 60_000);
      credits.returned();
      await credits.refresh();
      expect(state.asked).toBe(asked);
    }
    now.mockReturnValue(opened + 60 * 60_000);
    credits.returned();
    expect(state.asked).toBe(2);
    now.mockRestore();
  });

  it("reads the balance once more when it changed during a request", async () => {
    const { credits, state } = setup(account());
    const first = credits.refresh();
    state.account = account({ credits: { balance: 1200, free: 100, paid: 1100 } });
    await Promise.all([first, credits.reload(), credits.reload()]);
    expect(state.asked).toBe(2);
    expect(credits.balance).toBe(1200);
  });

  it("offers packs when the free credits run low, until that is put away", async () => {
    const { credits, state } = setup(account());
    await credits.refresh();
    expect(credits.offerPacks).toBe(false);
    state.account = account({ credits: { balance: 8, free: 8, paid: 0 } });
    await credits.refresh();
    expect(credits.offerPacks).toBe(true);
    credits.dismissOffer();
    expect(credits.offerPacks).toBe(false);
    expect(state.dismissed).toBe(true);
  });
});
