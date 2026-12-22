import type { Database } from "sql.js";
import { CREATE_TABLES_SQL, mergeCardTags } from "@decks/core";
import { createRealDatabase, setupRealSqlJs } from "./setup-real-sql";

const rows = (db: Database) =>
  db.exec("SELECT flashcard_id, tag, present FROM card_tags ORDER BY flashcard_id, tag")[0]?.values ?? [];

describe("merging another device's card tags", () => {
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

  const put = (db: Database, tag: string, present: number, modified: string) =>
    db.run("INSERT INTO card_tags (flashcard_id, tag, present, modified) VALUES ('c', ?, ?, ?)", [tag, present, modified]);

  it("keeps the tags both devices added, and the newer change to the same tag", () => {
    remote.run(CREATE_TABLES_SQL);
    put(local, "mine", 1, "2026-01-01");
    put(remote, "theirs", 1, "2026-01-01");
    put(local, "gone", 1, "2026-01-01");
    put(remote, "gone", 0, "2026-01-02");
    mergeCardTags(local, remote);
    expect(rows(local)).toEqual([
      ["c", "gone", 0],
      ["c", "mine", 1],
      ["c", "theirs", 1],
    ]);
  });

  it("leaves its own tags alone when the other copy has no such table", () => {
    put(local, "mine", 1, "2026-01-01");
    mergeCardTags(local, remote);
    expect(rows(local)).toEqual([["c", "mine", 1]]);
  });
});
