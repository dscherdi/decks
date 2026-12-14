import { HOME_ROUTE, parseRoute, savedRouteOf, sameRoute, saveRoute, type DashboardRoute } from "../dashboard/route";

describe("the Decks tab's saved route", () => {
  it("comes back as it was saved", () => {
    const routes: DashboardRoute[] = [
      { screen: "decks" },
      { screen: "review", scope: { kind: "deck", id: "deck_abc" } },
      { screen: "statistics", scope: { kind: "group", id: "#biology" } },
      { screen: "browse", scope: { kind: "all", id: "" } },
      { screen: "profiles" },
      { screen: "decks", key: "dir:Biology/Cells" },
      { screen: "statistics", key: "tag:#languages" },
      { screen: "cards" },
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

  it("reads a route out of the layout's state, whatever it holds", () => {
    expect(parseRoute(savedRouteOf({ screen: "cards", key: 5, other: true }))).toEqual({ screen: "cards" });
    expect(parseRoute(savedRouteOf({ screen: "review", scope: { kind: "deck", id: "d1" } }))).toEqual({
      screen: "review",
      scope: { kind: "deck", id: "d1" },
    });
    expect(parseRoute(savedRouteOf("decks"))).toEqual(HOME_ROUTE);
    expect(parseRoute(savedRouteOf(null))).toEqual(HOME_ROUTE);
  });

  it("drops a key it cannot use", () => {
    expect(parseRoute({ screen: "decks", key: "" })).toEqual({ screen: "decks" });
    expect(parseRoute({ screen: "decks", key: "x".repeat(2000) })).toEqual({ screen: "decks" });
  });

  it("compares routes by screen, deck and key", () => {
    expect(sameRoute({ screen: "decks", key: "a" }, { screen: "decks", key: "b" })).toBe(false);
    expect(sameRoute({ screen: "review", scope: { kind: "deck", id: "a" } }, { screen: "review", scope: { kind: "deck", id: "a" } })).toBe(true);
    expect(sameRoute({ screen: "review", scope: { kind: "deck", id: "a" } }, { screen: "review", scope: { kind: "deck", id: "b" } })).toBe(false);
    expect(sameRoute({ screen: "decks" }, { screen: "statistics" })).toBe(false);
  });
});
