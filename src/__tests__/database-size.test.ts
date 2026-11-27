import type { Stat } from "obsidian";
import {
  PHONE_DATABASE_LIMIT_BYTES,
  databaseTooLargeHere,
  formatDatabaseSize,
  openLargeDatabaseAnyway,
} from "../utils/database-size";
import type { VaultLocalStorage } from "../utils/device-marks";

const PATH = ".obsidian/plugins/decks/flashcards.db";

class Storage implements VaultLocalStorage {
  readonly values = new Map<string, string>();
  loadLocalStorage(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  saveLocalStorage(key: string, data: string | null): void {
    if (data === null) this.values.delete(key);
    else this.values.set(key, data);
  }
}

const sized = (size: number | null) => ({
  stat: (): Promise<Stat | null> => Promise.resolve(size === null ? null : { type: "file", ctime: 0, mtime: 0, size }),
});

const large = PHONE_DATABASE_LIMIT_BYTES + 1;

describe("databaseTooLargeHere", () => {
  it("never holds a database back on the desktop", async () => {
    expect(await databaseTooLargeHere(sized(large * 10), PATH, new Storage(), false)).toBeNull();
  });

  it("holds back a database past the limit on a phone, with its size", async () => {
    expect(await databaseTooLargeHere(sized(large), PATH, new Storage(), true)).toBe(large);
  });

  it("opens a database at or under the limit, or none at all", async () => {
    expect(await databaseTooLargeHere(sized(PHONE_DATABASE_LIMIT_BYTES), PATH, new Storage(), true)).toBeNull();
    expect(await databaseTooLargeHere(sized(null), PATH, new Storage(), true)).toBeNull();
  });

  it("opens it anyway once asked, until it shrinks back under the limit", async () => {
    const storage = new Storage();
    openLargeDatabaseAnyway(storage);
    expect(await databaseTooLargeHere(sized(large), PATH, storage, true)).toBeNull();
    expect(await databaseTooLargeHere(sized(1024), PATH, storage, true)).toBeNull();
    expect(await databaseTooLargeHere(sized(large), PATH, storage, true)).toBe(large);
  });

  it("names the size in MB", () => {
    expect(formatDatabaseSize(412 * 1024 * 1024)).toBe("412 MB");
  });
});
