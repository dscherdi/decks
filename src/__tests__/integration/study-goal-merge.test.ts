jest.unmock("sql.js");

import { CREATE_TABLES_SQL, loadStudyGoals, mergeStudyGoals, type GoalTerms } from "@decks/core";
import type { Database } from "sql.js";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { BackupService } from "../../services/BackupService";
import { DatabaseTestUtils, InMemoryAdapter } from "./database-test-utils";
import { createRealDatabase, setupRealSqlJs } from "./setup-real-sql";

const terms = (targetDate: string): GoalTerms => ({ targetDate, studyDays: [1, 2, 3], minutes: 10, cards: null });

/** Reports a chosen modification time, so a test can make the file on disk look newer. */
class MtimeAdapter extends InMemoryAdapter {
  public mtime = 0;
  async stat(_path: string): Promise<{ type: string; size: number; mtime: number; ctime: number }> {
    return { type: "file", size: 0, mtime: this.mtime, ctime: 0 };
  }
}

async function openDatabase(adapter: InMemoryAdapter): Promise<MainDatabaseService> {
  await setupRealSqlJs();
  const db = new MainDatabaseService("test.db", adapter, () => {});
  await db.initialize();
  return db;
}

describe("merging another device's study goals", () => {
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

  const put = (db: Database, scope: string, date: string | null, modified: string) =>
    db.run("INSERT INTO study_goals (scope, target_date, study_days, minutes, cards, modified) VALUES (?, ?, '123', 10, NULL, ?)", [
      scope,
      date,
      modified,
    ]);
  const rows = () => local.exec("SELECT scope, target_date, modified FROM study_goals ORDER BY scope")[0]?.values ?? [];

  it("takes the newer change per goal, set or removed", () => {
    remote.run(CREATE_TABLES_SQL);
    put(local, "deck:a", "2027-02-12", "2026-12-01");
    put(remote, "deck:a", null, "2026-12-02");
    put(local, "folder:Maths", "2027-03-01", "2026-12-05");
    put(remote, "folder:Maths", "2027-01-01", "2026-12-03");
    put(remote, "tag:#decks", "2027-04-01", "2026-12-04");
    mergeStudyGoals(local, remote);
    expect(rows()).toEqual([
      ["deck:a", null, "2026-12-02"],
      ["folder:Maths", "2027-03-01", "2026-12-05"],
      ["tag:#decks", "2027-04-01", "2026-12-04"],
    ]);
  });

  it("leaves its own goals alone when the other copy has no such table", () => {
    put(local, "deck:a", "2027-02-12", "2026-12-01");
    mergeStudyGoals(local, remote);
    expect(rows()).toEqual([["deck:a", "2027-02-12", "2026-12-01"]]);
  });
});

describe("study goals in the database file", () => {
  let adapter: MtimeAdapter;
  let db: MainDatabaseService;

  beforeEach(async () => {
    adapter = new MtimeAdapter();
    db = await openDatabase(adapter);
  });
  afterEach(async () => {
    await db.close();
  });

  const scopes = async (store = db) => (await loadStudyGoals(store)).map((goal) => [goal.scope, goal.targetDate]);

  it("brings back a goal only the file holds, and never one removed since", async () => {
    await db.setStudyGoal("deck:a", terms("2027-02-12"));
    await db.setStudyGoal("deck:b", terms("2027-03-12"));
    await db.save();
    await db.executeSql("DELETE FROM study_goals WHERE scope = 'deck:a'", []);
    await db.setStudyGoal("deck:b", null);
    adapter.mtime = 1;
    await db.syncWithDisk();
    expect(await scopes()).toEqual([["deck:a", "2027-02-12"]]);
  });

  it("moves with a renamed deck", async () => {
    const deck = DatabaseTestUtils.createTestDeck({ id: "deck_a" });
    await db.createDeck(deck);
    await db.setStudyGoal("deck:deck_a", terms("2027-02-12"));
    await db.renameDeck("deck_a", "deck_b", "B", "B.md");
    expect(await scopes()).toEqual([["deck:deck_b", "2027-02-12"]]);
  });

  it("comes back with a restored backup", async () => {
    await db.setStudyGoal("deck:a", terms("2027-02-12"));
    const bytes = await db.exportDatabaseToBuffer();
    const other = await openDatabase(new InMemoryAdapter());
    await new BackupService(new InMemoryAdapter(), "/unused", () => {}).restoreFromFile(bytes, other);
    expect(await scopes(other)).toEqual([["deck:a", "2027-02-12"]]);
    await other.close();
  });
});
