import { afterEach, describe, expect, it } from "vitest";

import type { TestDatabase } from "./testing";
import { eq } from "./index";
import { slot, task, project } from "./schema";
import { previewSlotRepair } from "./slot-repair";
import { createTestDatabase } from "./testing";

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.close();
});

/** The only or first row; fails the test when there is none. */
function first<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("no row");
  return row;
}

const at = (time: string) => new Date(`2026-12-01T${time}:00`);

/** A database as before migration 0006, holding `slots`. */
async function before(
  slots: { start: string; end: string | null; taskId?: number }[],
) {
  database = await createTestDatabase();
  await database.pg.exec(`
    ALTER TABLE "slot" DROP CONSTRAINT "slot_no_overlap";
    ALTER TABLE "slot" DROP CONSTRAINT "slot_end_after_start";
  `);
  await database.db.insert(slot).values(
    slots.map((s) => ({
      startedAt: at(s.start),
      endedAt: s.end === null ? null : at(s.end),
      taskId: s.taskId ?? null,
      state: s.taskId ? ("active" as const) : ("no_task" as const),
    })),
  );
  return database;
}

async function preview(db: TestDatabase) {
  const report = await previewSlotRepair(db.db);
  // The preview changes nothing.
  const rows = await db.db.select().from(slot).orderBy(slot.id);
  return { report, count: rows.length };
}

describe("migration 0006: slot integrity", () => {
  it("rejects overlapping slots and a second running slot", async () => {
    database = await createTestDatabase();
    await database.db
      .insert(slot)
      .values({ startedAt: at("10:00"), endedAt: at("11:00") });
    await expect(
      database.db
        .insert(slot)
        .values({ startedAt: at("10:30"), endedAt: at("11:30") }),
    ).rejects.toThrow();
    await database.db.insert(slot).values({ startedAt: at("12:00") });
    await expect(
      database.db.insert(slot).values({ startedAt: at("13:00") }),
    ).rejects.toThrow();
  });

  it("allows slots that touch", async () => {
    database = await createTestDatabase();
    await database.db
      .insert(slot)
      .values([
        { startedAt: at("10:00"), endedAt: at("11:00") },
        { startedAt: at("11:00") },
      ]);
    expect(await database.db.select().from(slot)).toHaveLength(2);
  });

  it("rejects a slot that ends at or before its start", async () => {
    database = await createTestDatabase();
    await expect(
      database.db
        .insert(slot)
        .values({ startedAt: at("10:00"), endedAt: at("10:00") }),
    ).rejects.toThrow();
  });

  it("lets a transaction move slots in any order", async () => {
    database = await createTestDatabase();
    const rows = await database.db
      .insert(slot)
      .values([
        { startedAt: at("10:00"), endedAt: at("11:00") },
        { startedAt: at("11:00"), endedAt: at("12:00") },
      ])
      .returning();
    await database.db.transaction(async (tx) => {
      await tx
        .update(slot)
        .set({ startedAt: at("10:30") })
        .where(eq(slot.id, first(rows.slice(1)).id));
      await tx
        .update(slot)
        .set({ endedAt: at("10:30") })
        .where(eq(slot.id, first(rows).id));
    });
  });
});

describe("previewSlotRepair", () => {
  it("reports nothing on a migrated database", async () => {
    database = await createTestDatabase();
    expect(await previewSlotRepair(database.db)).toEqual({
      alreadyApplied: true,
      deleted: [],
      shortened: [],
    });
  });

  it("reports the repair and changes nothing", async () => {
    const db = await before([
      { start: "08:00", end: "09:00" }, // 1: fine
      { start: "09:00", end: "10:00" }, // 2: kept
      { start: "09:00", end: "10:00" }, // 3: copy of 2 → deleted
      { start: "10:00", end: "10:00" }, // 4: no length → deleted
      { start: "11:00", end: "12:00" }, // 5: overlaps 6 → ends 11:30
      { start: "11:30", end: "12:30" }, // 6
      { start: "13:00", end: null }, // 7: runs, but 8 starts → ends 14:00
      { start: "14:00", end: null }, // 8: runs
    ]);
    const ids = (await db.db.select().from(slot).orderBy(slot.id)).map(
      (s) => s.id,
    );
    const { report, count } = await preview(db);
    expect(count).toBe(8);
    expect(report.alreadyApplied).toBe(false);
    expect(report.deleted.map((s) => s.id)).toEqual([ids[2], ids[3]]);
    expect(
      report.shortened.map((s) => [
        s.slot.id,
        s.endedAt.getHours(),
        s.endedAt.getMinutes(),
      ]),
    ).toEqual([
      [ids[4], 11, 30],
      [ids[6], 14, 0],
    ]);
  });

  it("names the task of a slot", async () => {
    database = await createTestDatabase();
    const p = first(
      await database.db.insert(project).values({ name: "P" }).returning(),
    );
    const t = first(
      await database.db
        .insert(task)
        .values({ name: "Write", projectId: p.id })
        .returning(),
    );
    const db = database;
    await db.pg.exec(`
      ALTER TABLE "slot" DROP CONSTRAINT "slot_no_overlap";
      ALTER TABLE "slot" DROP CONSTRAINT "slot_end_after_start";
    `);
    await db.db.insert(slot).values([
      { startedAt: at("10:00"), endedAt: at("11:00"), taskId: t.id },
      { startedAt: at("10:00"), endedAt: at("11:00"), taskId: t.id },
    ]);
    const report = await previewSlotRepair(db.db);
    expect(report.deleted.map((s) => s.task)).toEqual(["Write"]);
  });

  it("ends a slot that holds another one where the inner one starts", async () => {
    // The time after the inner slot (09:30–12:00) is lost; the user chose
    // this rule for old data.
    const db = await before([
      { start: "08:00", end: "12:00" },
      { start: "09:00", end: "09:30" },
    ]);
    const outer = first(await db.db.select().from(slot).orderBy(slot.id));
    const { report } = await preview(db);
    expect(report.deleted).toEqual([]);
    expect(report.shortened.map((s) => [s.slot.id, s.endedAt])).toEqual([
      [outer.id, at("09:00")],
    ]);
  });

  it("keeps the later slot when two start at the same time", async () => {
    const db = await before([
      { start: "10:00", end: "11:00" },
      { start: "10:00", end: "10:30" },
    ]);
    const oldest = first(await db.db.select().from(slot).orderBy(slot.id));
    const { report } = await preview(db);
    expect(report.deleted.map((s) => s.id)).toEqual([oldest.id]);
  });
});
