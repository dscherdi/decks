import type { DecksSettings } from "../settings";

let source: () => DecksSettings | undefined = () => undefined;

/** Point every reader at the plugin's live settings. */
export function setParsingSettingsSource(read: () => DecksSettings | undefined): void {
  source = read;
}

/** The parsing settings now in force (deck tag, inline card delimiters). */
export function parsingSettings(): DecksSettings["parsing"] | undefined {
  return source()?.parsing;
}

/** Whether canvas edges make spatial cards, so their nodes aren't read as notes. */
export function canvasSpatialCards(): boolean {
  return source()?.canvasDecks?.spatialCards !== false;
}
