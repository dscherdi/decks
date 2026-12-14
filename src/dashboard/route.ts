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
  "cards",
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
  /** The screen's own place: the selected deck list row on Decks, the picked scope on Statistics. */
  key?: string;
}

/** A route as the layout stores it: anything may be missing or stale. */
export interface SavedRoute {
  screen?: string;
  scope?: { kind?: string; id?: string } | null;
  key?: string | null;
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

const MAX_KEY_LENGTH = 1024;

function stringField(value: object, name: string): string | undefined {
  const field: unknown = Reflect.get(value, name);
  return typeof field === "string" ? field : undefined;
}

/** Reads a route out of whatever state the workspace layout hands back. */
export function savedRouteOf(state: unknown): SavedRoute | null {
  if (typeof state !== "object" || state === null) return null;
  const scope: unknown = Reflect.get(state, "scope");
  return {
    screen: stringField(state, "screen"),
    key: stringField(state, "key"),
    scope:
      typeof scope === "object" && scope !== null ? { kind: stringField(scope, "kind"), id: stringField(scope, "id") } : null,
  };
}

/** A saved route made safe: unknown screens, and scoped screens without a scope, fall back home. */
export function parseRoute(saved: SavedRoute | null | undefined): DashboardRoute {
  if (!saved || !isScreen(saved.screen)) return HOME_ROUTE;
  const scope = parseScope(saved.scope);
  if (SCOPED_SCREENS.has(saved.screen) && !scope) return HOME_ROUTE;
  const route: DashboardRoute = { screen: saved.screen };
  if (scope) route.scope = scope;
  if (typeof saved.key === "string" && saved.key.length > 0 && saved.key.length <= MAX_KEY_LENGTH) route.key = saved.key;
  return route;
}

/** The route as the layout should store it. */
export function saveRoute(route: DashboardRoute): SavedRoute {
  const saved: SavedRoute = { screen: route.screen };
  if (route.scope) saved.scope = { kind: route.scope.kind, id: route.scope.id };
  if (route.key) saved.key = route.key;
  return saved;
}

export function sameRoute(a: DashboardRoute, b: DashboardRoute): boolean {
  return a.screen === b.screen && a.scope?.kind === b.scope?.kind && a.scope?.id === b.scope?.id && a.key === b.key;
}
