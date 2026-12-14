import { HOME_ROUTE, parseRoute, sameRoute, saveRoute, type DashboardRoute } from "../dashboard/route";

describe("the Decks tab's saved route", () => {
  it("comes back as it was saved", () => {
    const routes: DashboardRoute[] = [
      { screen: "decks" },
      { screen: "review", scope: { kind: "deck", id: "deck_abc" } },
      { screen: "statistics", scope: { kind: "group", id: "#biology" } },
      { screen: "browse", scope: { kind: "all", id: "" } },
      { screen: "profiles" },
    ];
    for (const route of routes) expect(parseRoute(saveRoute(route))).toEqual(route);
  });

  it("falls back home for anything it cannot trust", () => {
    expect(parseRoute(undefined)).toEqual(HOME_ROUTE);
    expect(parseRoute({ screen: "settings" })).toEqual(HOME_ROUTE);
    expect(parseRoute({ screen: "review" })).toEqual(HOME_ROUTE);
    expect(parseRoute({ screen: "review", scope: { kind: "deck", id: "" } })).toEqual(HOME_ROUTE);
    expect(parseRoute({ screen: "exam", scope: { kind: "folder", id: "x" } })).toEqual(HOME_ROUTE);
  });

  it("keeps a screen that needs no deck when its saved deck is bad", () => {
    expect(parseRoute({ screen: "statistics", scope: { kind: "deck" } })).toEqual({ screen: "statistics" });
  });

  it("compares routes by screen and deck", () => {
    expect(sameRoute({ screen: "review", scope: { kind: "deck", id: "a" } }, { screen: "review", scope: { kind: "deck", id: "a" } })).toBe(true);
    expect(sameRoute({ screen: "review", scope: { kind: "deck", id: "a" } }, { screen: "review", scope: { kind: "deck", id: "b" } })).toBe(false);
    expect(sameRoute({ screen: "decks" }, { screen: "statistics" })).toBe(false);
  });
});
