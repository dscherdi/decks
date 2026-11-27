import type { DataAdapter } from "obsidian";
import { recoverInterruptedWrite, type AtomicWriteAdapter } from "./atomic-write";

/** The database file is there but could not be read; an empty database in its place would replace it on the next save. */
export class DatabaseUnreadableError extends Error {
  constructor(
    readonly path: string,
    readonly reason: string
  ) {
    super(`The database at ${path} could not be read: ${reason}`);
    this.name = "DatabaseUnreadableError";
  }
}

export type DatabaseFileAdapter = AtomicWriteAdapter & Pick<DataAdapter, "exists" | "readBinary">;

/** The database file's bytes; null only when there is no file. */
export async function readDatabaseFile(
  adapter: DatabaseFileAdapter,
  path: string,
  log: (message: string) => void = () => {}
): Promise<Uint8Array | null> {
  // Finish or discard a save that was cut short, so an interrupted write is never mistaken for "no database yet".
  if (await recoverInterruptedWrite(adapter, path)) log("Recovered a database write that was interrupted");
  if (!(await adapter.exists(path))) {
    log("Database file doesn't exist yet, will create new one");
    return null;
  }
  try {
    return new Uint8Array(await adapter.readBinary(path));
  } catch (error) {
    throw new DatabaseUnreadableError(path, error instanceof Error ? error.message : String(error));
  }
}
