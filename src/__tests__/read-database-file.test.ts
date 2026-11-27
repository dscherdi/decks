import { DatabaseUnreadableError, readDatabaseFile, type DatabaseFileAdapter } from "../database/read-database-file";

const PATH = ".obsidian/plugins/decks/flashcards.db";

/** Files in memory; `failRead` makes reading an existing file throw, as Obsidian does past 2 GiB. */
function vault(files: Record<string, Uint8Array>, failRead: Error | null = null): DatabaseFileAdapter {
  const store = new Map(Object.entries(files));
  return {
    exists: (path) => Promise.resolve(store.has(path)),
    stat: (path) => Promise.resolve(store.has(path) ? { size: store.get(path)!.byteLength } : null),
    readBinary: (path) => {
      if (failRead) return Promise.reject(failRead);
      const bytes = store.get(path);
      return bytes ? Promise.resolve(bytes.slice().buffer) : Promise.reject(new Error("ENOENT"));
    },
    writeBinary: (path, data) => {
      store.set(path, new Uint8Array(data));
      return Promise.resolve();
    },
    remove: (path) => {
      store.delete(path);
      return Promise.resolve();
    },
    rename: (from, to) => {
      const bytes = store.get(from);
      if (!bytes) return Promise.reject(new Error("ENOENT"));
      store.delete(from);
      store.set(to, bytes);
      return Promise.resolve();
    },
  };
}

describe("readDatabaseFile", () => {
  it("is null only when there is no file", async () => {
    expect(await readDatabaseFile(vault({}), PATH)).toBeNull();
  });

  it("reads a file that is there", async () => {
    const bytes = await readDatabaseFile(vault({ [PATH]: new Uint8Array([1, 2, 3]) }), PATH);
    expect(Array.from(bytes ?? [])).toEqual([1, 2, 3]);
  });

  it("refuses a file it cannot read rather than calling it missing", async () => {
    const tooLarge = new RangeError("File size (2270195712) is greater than 2 GiB");
    const read = readDatabaseFile(vault({ [PATH]: new Uint8Array([1]) }, tooLarge), PATH);
    await expect(read).rejects.toBeInstanceOf(DatabaseUnreadableError);
    await expect(read).rejects.toMatchObject({ path: PATH, reason: tooLarge.message });
  });

  it("finishes a write that was cut short before reading", async () => {
    const log: string[] = [];
    const bytes = await readDatabaseFile(vault({ [`${PATH}.writing`]: new Uint8Array([7]) }), PATH, (m) => log.push(m));
    expect(Array.from(bytes ?? [])).toEqual([7]);
    expect(log).toEqual(["Recovered a database write that was interrupted"]);
  });
});
