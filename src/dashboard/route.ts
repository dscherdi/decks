/**
 * Where the Decks tab is: a screen and, for screens about some cards, which
 * deck. It is plain data so the workspace layout can save it and a restart can
 * bring the tab back to the same place.
 */

export const DASHBOARD_SCREENS = [
  "decks",
  "review",
  "cram",
  "exam",
  "browse",
  "statistics",
  "profiles",
  "ai",
  "import",
  "export",
  "directory",
  "migrate",
] as const;

export type DashboardScreen = (typeof DASHBOARD_SCREENS)[number];

export const SCOPE_KINDS = ["deck", "group", "custom", "all"] as const;

export type ScopeKind = (typeof SCOPE_KINDS)[number];

/** A deck, tag group or custom deck by id; `all` means every deck and ignores the id. */
export interface DashboardScope {
  kind: ScopeKind;
  id: string;
}

export interface DashboardRoute {
  screen: DashboardScreen;
  scope?: DashboardScope;
}

/** A route as the layout stores it: anything may be missing or stale. */
export interface SavedRoute {
  screen?: string;
  scope?: { kind?: string; id?: string } | null;
}

export const HOME_ROUTE: DashboardRoute = { screen: "decks" };

/** Screens that are about some cards and open nothing without a scope. */
const SCOPED_SCREENS: ReadonlySet<DashboardScreen> = new Set(["review", "cram", "exam", "browse", "export"]);

function isScreen(value: string | undefined): value is DashboardScreen {
  return DASHBOARD_SCREENS.some((screen) => screen === value);
}

function isScopeKind(value: string | undefined): value is ScopeKind {
  return SCOPE_KINDS.some((kind) => kind === value);
}

function parseScope(saved: SavedRoute["scope"]): DashboardScope | undefined {
  if (!saved || !isScopeKind(saved.kind)) return undefined;
  if (saved.kind === "all") return { kind: "all", id: "" };
  return typeof saved.id === "string" && saved.id.length > 0 ? { kind: saved.kind, id: saved.id } : undefined;
}

/** A saved route made safe: unknown screens, and scoped screens without a scope, fall back home. */
export function parseRoute(saved: SavedRoute | null | undefined): DashboardRoute {
  if (!saved || !isScreen(saved.screen)) return HOME_ROUTE;
  const scope = parseScope(saved.scope);
  if (SCOPED_SCREENS.has(saved.screen) && !scope) return HOME_ROUTE;
  return scope ? { screen: saved.screen, scope } : { screen: saved.screen };
}

/** The route as the layout should store it. */
export function saveRoute(route: DashboardRoute): SavedRoute {
  return route.scope ? { screen: route.screen, scope: { kind: route.scope.kind, id: route.scope.id } } : { screen: route.screen };
}

export function sameRoute(a: DashboardRoute, b: DashboardRoute): boolean {
  return a.screen === b.screen && a.scope?.kind === b.scope?.kind && a.scope?.id === b.scope?.id;
}
