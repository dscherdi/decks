import type { Database } from "sql.js";
import { CREATE_TABLES_SQL, ensureAddedColumns, restoreLostProfileSwitches } from "@decks/core";
import { createRealDatabase, setupRealSqlJs } from "./setup-real-sql";

const EDITED = "2026-12-20T10:00:00.000Z";
const EARLIER = "2026-12-01T10:00:00.000Z";

describe("restoring profile switches an older version dropped", () => {
  let local: Database;
  let remote: Database;

  beforeEach(async () => {
    await setupRealSqlJs();
    local = createRealDatabase();
    remote = createRealDatabase();
    for (const db of [local, remote]) {
      db.run(CREATE_TABLES_SQL);
      ensureAddedColumns(db);
    }
  });
  afterEach(() => {
    local.close();
    remote.close();
  });

  const put = (db: Database, id: string, group: number, bury: number, modified: string, deleted: string | null = null) =>
    db.run(
      `INSERT INTO deckprofiles (id, name, group_daily_limits, bury_related_cards, created, modified, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, id, group, bury, EARLIER, modified, deleted]
    );
  const switches = (db: Database, id: string) =>
    db.exec("SELECT group_daily_limits, bury_related_cards, modified FROM deckprofiles WHERE id = ?", [id])[0].values[0];

  it("turns a switch on where both copies hold the same edit", () => {
    put(local, "p", 0, 0, EDITED);
    put(remote, "p", 1, 1, EDITED);
    restoreLostProfileSwitches(local, remote);
    expect(switches(local, "p")).toEqual([1, 1, EDITED]);
  });

  it("ends the same whichever side merges", () => {
    put(local, "p", 1, 0, EDITED);
    put(remote, "p", 0, 1, EDITED);
    restoreLostProfileSwitches(local, remote);
    restoreLostProfileSwitches(remote, local);
    expect(switches(local, "p")).toEqual([1, 1, EDITED]);
    expect(switches(remote, "p")).toEqual([1, 1, EDITED]);
  });

  it("keeps a switch turned off in a later edit, and leaves deleted profiles alone", () => {
    put(local, "off", 0, 0, EDITED);
    put(remote, "off", 1, 1, EARLIER);
    put(local, "gone", 0, 0, EDITED);
    put(remote, "gone", 1, 1, EDITED, EDITED);
    restoreLostProfileSwitches(local, remote);
    expect(switches(local, "off")).toEqual([0, 0, EDITED]);
    expect(switches(local, "gone")).toEqual([0, 0, EDITED]);
  });

  it("changes nothing when the other copy predates the columns", () => {
    const old = createRealDatabase();
    old.run("CREATE TABLE deckprofiles (id TEXT, modified TEXT, deleted_at TEXT)");
    old.run("INSERT INTO deckprofiles VALUES ('p', ?, NULL)", [EDITED]);
    put(local, "p", 0, 1, EDITED);
    restoreLostProfileSwitches(local, old);
    expect(switches(local, "p")).toEqual([0, 1, EDITED]);
    old.close();
  });
});
