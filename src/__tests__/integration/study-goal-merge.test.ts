jest.unmock("sql.js");

import { CREATE_TABLES_SQL, DEFAULT_GOAL_FILL, loadStudyGoals, mergeStudyGoals, type GoalFill, type GoalTerms } from "@decks/core";
import type { Database } from "sql.js";
import { MainDatabaseService } from "../../database/MainDatabaseService";
import { BackupService } from "../../services/BackupService";
import { DatabaseTestUtils, InMemoryAdapter } from "./database-test-utils";
import { createRealDatabase, setupRealSqlJs } from "./setup-real-sql";

const terms = (targetDate: string): GoalTerms => ({
  targetDate,
  studyDays: [1, 2, 3],
  minutes: 10,
  cards: null,
  level: null,
  levelShare: 0.9,
  fill: DEFAULT_GOAL_FILL,
});
const OWN_FILL: GoalFill = { ...DEFAULT_GOAL_FILL, newCards: 12, lateDays: 0 };
/** The table as it was before goals had levels. */
const WITHOUT_LEVELS = ["ALTER TABLE study_goals DROP COLUMN level", "ALTER TABLE study_goals DROP COLUMN fill"];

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

  it("takes a goal from a copy without levels, and keeps how the days are filled", () => {
    remote.run(CREATE_TABLES_SQL);
    for (const sql of WITHOUT_LEVELS) remote.run(sql);
    put(local, "deck:a", "2027-02-12", "2026-12-01");
    local.run("UPDATE study_goals SET level = 'mature', fill = '{\"new\":12}'");
    put(remote, "deck:a", "2027-04-01", "2026-12-02");
    mergeStudyGoals(local, remote);
    expect(local.exec("SELECT target_date, level, fill FROM study_goals")[0].values).toEqual([["2027-04-01", null, '{"new":12}']]);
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

  it("merges levels and fills, from a file with them or without", async () => {
    await db.setStudyGoal("deck:a", { ...terms("2027-02-12"), level: "strong", levelShare: 0.7, fill: OWN_FILL });
    await db.save();
    await db.executeSql("DELETE FROM study_goals", []);
    adapter.mtime = 1;
    await db.syncWithDisk();
    expect((await loadStudyGoals(db))[0]).toMatchObject({ level: "strong", levelShare: 0.7, fill: OWN_FILL });

    const old = new MtimeAdapter();
    const before = await openDatabase(old);
    await before.setStudyGoal("deck:b", terms("2027-03-12"));
    for (const sql of WITHOUT_LEVELS) await before.executeSql(sql, []);
    const bytes = await before.exportDatabaseToBuffer();
    await before.close();
    await adapter.writeBinary("test.db", bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    adapter.mtime = 2;
    await db.syncWithDisk();
    expect((await loadStudyGoals(db)).map((goal) => [goal.scope, goal.level])).toEqual([
      ["deck:a", "strong"],
      ["deck:b", null],
    ]);
  });

  it("moves with a renamed deck", async () => {
    const deck = DatabaseTestUtils.createTestDeck({ id: "deck_a" });
    await db.createDeck(deck);
    await db.setStudyGoal("deck:deck_a", terms("2027-02-12"));
    await db.renameDeck("deck_a", "deck_b", "B", "B.md");
    expect(await scopes()).toEqual([["deck:deck_b", "2027-02-12"]]);
  });

  it("comes back with a restored backup", async () => {
    await db.setStudyGoal("deck:a", { ...terms("2027-02-12"), level: "mature", fill: OWN_FILL });
    const bytes = await db.exportDatabaseToBuffer();
    const other = await openDatabase(new InMemoryAdapter());
    await new BackupService(new InMemoryAdapter(), "/unused", () => {}).restoreFromFile(bytes, other);
    expect((await loadStudyGoals(other))[0]).toMatchObject({ scope: "deck:a", targetDate: "2027-02-12", level: "mature", fill: OWN_FILL });
    await other.close();
  });
});
