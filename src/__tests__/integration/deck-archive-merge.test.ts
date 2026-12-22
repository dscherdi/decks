import type { Database } from "sql.js";
import { CREATE_TABLES_SQL, mergeDeckArchives } from "@decks/core";
import { createRealDatabase, setupRealSqlJs } from "./setup-real-sql";

const rows = (db: Database) =>
  db.exec("SELECT deck_id, archived_at, modified FROM deck_archives ORDER BY deck_id")[0]?.values ?? [];

describe("merging another device's archived decks", () => {
  let local: Database;
  let remote: Database;

  beforeEach(async () => {
    await setupRealSqlJs();
    local = createRealDatabase();
    remote = createRealDatabase();
    local.run(CREATE_TABLES_SQL);
  });
  afterEach(() => {
    local.close();
    remote.close();
  });

  const put = (db: Database, id: string, at: string | null, modified: string) =>
    db.run("INSERT INTO deck_archives (deck_id, archived_at, modified) VALUES (?, ?, ?)", [id, at, modified]);

  it("takes the newer change per deck, archived or not", () => {
    remote.run(CREATE_TABLES_SQL);
    put(local, "a", "2026-01-01", "2026-01-01");
    put(remote, "a", null, "2026-01-02");
    put(local, "b", null, "2026-01-05");
    put(remote, "b", "2026-01-03", "2026-01-03");
    put(remote, "c", "2026-01-04", "2026-01-04");
    mergeDeckArchives(local, remote);
    expect(rows(local)).toEqual([
      ["a", null, "2026-01-02"],
      ["b", null, "2026-01-05"],
      ["c", "2026-01-04", "2026-01-04"],
    ]);
  });

  it("leaves its own marks alone when the other copy has no such table", () => {
    put(local, "a", "2026-01-01", "2026-01-01");
    mergeDeckArchives(local, remote);
    expect(rows(local)).toEqual([["a", "2026-01-01", "2026-01-01"]]);
  });
});
