import type { DataAdapter } from "obsidian";
import type { VaultLocalStorage } from "./device-marks";

/** The largest database Decks opens in Obsidian on a phone or tablet; past it the DecksMD app is offered instead. */
export const PHONE_DATABASE_LIMIT_BYTES = 150 * 1024 * 1024;

const OPEN_ANYWAY_KEY = "decks-open-large-database";

/** The database's size when it is too large to open on this device, else null. */
export async function databaseTooLargeHere(
  adapter: Pick<DataAdapter, "stat">,
  path: string,
  storage: VaultLocalStorage,
  mobile: boolean
): Promise<number | null> {
  if (!mobile) return null;
  const size = (await adapter.stat(path).catch(() => null))?.size ?? 0;
  if (size <= PHONE_DATABASE_LIMIT_BYTES) {
    // A database that shrank back under the limit asks again if it ever grows past it.
    storage.saveLocalStorage(OPEN_ANYWAY_KEY, null);
    return null;
  }
  return storage.loadLocalStorage(OPEN_ANYWAY_KEY) === "1" ? null : size;
}

/** Remembers on this device that its database is to be opened despite its size. */
export function openLargeDatabaseAnyway(storage: VaultLocalStorage): void {
  storage.saveLocalStorage(OPEN_ANYWAY_KEY, "1");
}

export function formatDatabaseSize(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
