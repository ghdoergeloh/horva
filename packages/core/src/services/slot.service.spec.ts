import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "@horva/db/client";
import type { TestDatabase } from "@horva/db/testing";
import { createTestDatabase } from "@horva/db/testing";

import { createProjectFixture, createTaskFixture } from "../test-support/db.js";
import {
  assignTaskToSlot,
  deleteSlot,
  doneSlot,
  editSlot,
  getNextSlot,
  getOpenSlot,
  getPrevSlot,
  getSlot,
  insertSlot,
  listSlots,
  SlotDeleteNotConfirmedError,
  SlotRangeError,
  splitSlot,
  startSlot,
  stopSlot,
} from "./slot.service.js";

const DAY = new Date("2026-06-01T00:00:00.000Z");
const at = (hour: number, minute = 0) =>
  new Date(DAY.getTime() + (hour * 60 + minute) * 60_000);

// A fresh in-memory database per test (PGlite, all migrations applied).
let testDb: TestDatabase;
let db: Database;

beforeEach(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
});

afterEach(async () => {
  await testDb.close();
});

async function taskFixture() {
  const project = await createProjectFixture(db);
  return createTaskFixture(db, project.id);
}

describe("startSlot", () => {
  it("creates an active slot when no slot is open", async () => {
    const task = await taskFixture();
    const { closedSlot, newSlot } = await startSlot(db, task.id, at(9));
    expect(closedSlot).toBeNull();
    expect(newSlot).toMatchObject({ taskId: task.id, state: "active" });
  });

  it("creates a no_task slot when started without a task", async () => {
    const { newSlot } = await startSlot(db, undefined, at(9));
    expect(newSlot).toMatchObject({ taskId: null, state: "no_task" });
  });

  it("closes the previously open slot at the new start time", async () => {
    const task = await taskFixture();
    await startSlot(db, task.id, at(9));
    const { closedSlot, newSlot } = await startSlot(db, undefined, at(10));

    expect(closedSlot?.endedAt).toEqual(at(10));
    expect(newSlot.startedAt).toEqual(at(10));
    const open = await getOpenSlot(db);
    expect(open?.id).toBe(newSlot.id);
  });

  it("deletes the previous slot instead of closing it when started at the exact same instant", async () => {
    const task = await taskFixture();
    const { newSlot: first } = await startSlot(db, task.id, at(9));
    await startSlot(db, undefined, at(9));

    const stillThere = await getSlot(db, first.id);
    expect(stillThere).toBeUndefined();
  });
});

describe("startSlot with slots in the way", () => {
  it("ends a finished slot that overlaps the new start", async () => {
    const { inserted } = await insertSlot(db, at(7, 30), at(8, 30));
    await startSlot(db, undefined, at(8));
    expect((await getSlot(db, inserted.id))?.endedAt).toEqual(at(8));
  });

  it("refuses a start before a later slot", async () => {
    await insertSlot(db, at(9), at(10));
    await expect(startSlot(db, undefined, at(8))).rejects.toBeInstanceOf(
      SlotDeleteNotConfirmedError,
    );
  });

  it("refuses a start before the running slot", async () => {
    await startSlot(db, undefined, at(9));
    await expect(startSlot(db, undefined, at(8))).rejects.toBeInstanceOf(
      SlotDeleteNotConfirmedError,
    );
    await expect(stopSlot(db, at(8))).rejects.toBeInstanceOf(
      SlotDeleteNotConfirmedError,
    );
    await expect(doneSlot(db, at(8))).rejects.toBeInstanceOf(SlotRangeError);
    expect((await getOpenSlot(db))?.startedAt).toEqual(at(9));
  });
});

describe("stopSlot", () => {
  it("returns nulls when nothing is open", async () => {
    expect(await stopSlot(db, at(9))).toEqual({
      closedSlot: null,
      newSlot: null,
    });
  });

  it("closes the open slot and opens a no_task slot", async () => {
    const task = await taskFixture();
    await startSlot(db, task.id, at(9));
    const { closedSlot, newSlot } = await stopSlot(db, at(10));

    expect(closedSlot?.endedAt).toEqual(at(10));
    expect(newSlot).toMatchObject({ taskId: null, state: "no_task" });
  });
});

describe("doneSlot", () => {
  it("closes the open slot without opening a new one", async () => {
    const task = await taskFixture();
    const { newSlot: opened } = await startSlot(db, task.id, at(9));
    const { closedSlot } = await doneSlot(db, at(10));

    expect(closedSlot?.id).toBe(opened.id);
    expect(closedSlot?.endedAt).toEqual(at(10));
    expect(await getOpenSlot(db)).toBeUndefined();
  });
});

describe("assignTaskToSlot", () => {
  it("assigns a task to an open slot", async () => {
    const task = await taskFixture();
    const { newSlot } = await startSlot(db, undefined, at(9));
    const updated = await assignTaskToSlot(db, newSlot.id, task.id);
    expect(updated).toMatchObject({ taskId: task.id, state: "active" });
  });

  it("throws when the slot is already closed", async () => {
    const task = await taskFixture();
    const { newSlot } = await startSlot(db, task.id, at(9));
    await stopSlot(db, at(10));
    await expect(assignTaskToSlot(db, newSlot.id, task.id)).rejects.toThrow(
      "No open slot found",
    );
  });

  it("throws for a non-existent slot", async () => {
    await expect(assignTaskToSlot(db, 999, 1)).rejects.toThrow(
      "No open slot found",
    );
  });
});

describe("getPrevSlot / getNextSlot", () => {
  it("finds adjacent slots and returns null past the edges", async () => {
    await insertSlot(db, at(9), at(10));
    const middle = (await insertSlot(db, at(10), at(11))).inserted;
    await insertSlot(db, at(11), at(12));

    const prev = await getPrevSlot(db, middle);
    const next = await getNextSlot(db, middle);
    expect(prev?.endedAt).toEqual(at(10));
    expect(next?.startedAt).toEqual(at(11));

    const first = await getSlot(db, 1);
    if (!first) throw new Error("fixture missing");
    expect(await getPrevSlot(db, first)).toBeNull();
  });
});

describe("editSlot", () => {
  it("throws for a non-existent slot", async () => {
    await expect(editSlot(db, 999, {})).rejects.toThrow("not found");
  });

  it("updates state to no_task/active when the task changes", async () => {
    const task = await taskFixture();
    const { inserted } = await insertSlot(db, at(9), at(10), task.id);

    const cleared = await editSlot(db, inserted.id, { taskId: null });
    expect(cleared.updated.state).toBe("no_task");

    const reassigned = await editSlot(db, inserted.id, { taskId: task.id });
    expect(reassigned.updated.state).toBe("active");
  });

  it("pushes the next slot forward when the new end overlaps it", async () => {
    const { inserted: first } = await insertSlot(db, at(9), at(10));
    const { inserted: second } = await insertSlot(db, at(10), at(11));

    const { updated, neighbors } = await editSlot(db, first.id, {
      endedAt: at(10, 30),
    });

    expect(updated.endedAt).toEqual(at(10, 30));
    expect(neighbors).toEqual([
      { kind: "start", id: second.id, from: at(10), to: at(10, 30) },
    ]);
    const reloadedSecond = await getSlot(db, second.id);
    expect(reloadedSecond?.startedAt).toEqual(at(10, 30));
  });

  it("pushes the previous slot's end back when the new start overlaps it", async () => {
    const { inserted: first } = await insertSlot(db, at(9), at(10));
    const { inserted: second } = await insertSlot(db, at(10), at(11));

    const { neighbors } = await editSlot(db, second.id, {
      startedAt: at(9, 30),
    });

    expect(neighbors).toEqual([
      { kind: "end", id: first.id, from: at(10), to: at(9, 30) },
    ]);
    const reloadedFirst = await getSlot(db, first.id);
    expect(reloadedFirst?.endedAt).toEqual(at(9, 30));
  });

  describe("a new start that covers a whole slot before", () => {
    // 1: 10:00–11:00, 2: 11:00–11:15, 3: 11:15–12:00; 3 now starts 10:45.
    async function threeSlots() {
      const { inserted: one } = await insertSlot(db, at(10), at(11));
      const { inserted: two } = await insertSlot(db, at(11), at(11, 15));
      const { inserted: three } = await insertSlot(db, at(11, 15), at(12));
      return { one, two, three };
    }

    it("changes nothing without the confirmation", async () => {
      const { one, two, three } = await threeSlots();
      const error = await editSlot(db, three.id, {
        startedAt: at(10, 45),
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SlotDeleteNotConfirmedError);
      expect((error as SlotDeleteNotConfirmedError).slotIds).toEqual([two.id]);
      const rows = await listSlots(db, { from: at(0), to: at(23) });
      expect(rows.map((r) => [r.id, r.startedAt, r.endedAt])).toEqual([
        [one.id, at(10), at(11)],
        [two.id, at(11), at(11, 15)],
        [three.id, at(11, 15), at(12)],
      ]);
    });

    it("deletes the covered slot and shortens the next one", async () => {
      const { one, two, three } = await threeSlots();
      const { neighbors } = await editSlot(
        db,
        three.id,
        { startedAt: at(10, 45) },
        { deleteSlotIds: [two.id] },
      );
      expect(neighbors).toEqual([
        { kind: "end", id: one.id, from: at(11), to: at(10, 45) },
        { kind: "delete", id: two.id },
      ]);
      const rows = await listSlots(db, { from: at(0), to: at(23) });
      expect(rows.map((r) => [r.id, r.startedAt, r.endedAt])).toEqual([
        [one.id, at(10), at(10, 45)],
        [three.id, at(10, 45), at(12)],
      ]);
    });
  });

  it("splits a slot that holds the new times", async () => {
    const task = await taskFixture();
    const { inserted: outer } = await insertSlot(db, at(10), at(11), task.id);
    const { inserted: inner } = await insertSlot(db, at(12), at(12, 30));
    await editSlot(db, inner.id, {
      startedAt: at(10, 20),
      endedAt: at(10, 30),
    });
    const rows = await listSlots(db, { from: at(0), to: at(23) });
    expect(rows.map((r) => [r.startedAt, r.endedAt, r.taskId])).toEqual([
      [at(10), at(10, 20), task.id],
      [at(10, 20), at(10, 30), null],
      [at(10, 30), at(11), task.id],
    ]);
    expect(rows[0]?.id).toBe(outer.id);
  });

  it("ends a running slot at a given time", async () => {
    const { newSlot } = await startSlot(db, undefined, at(9));
    const { updated } = await editSlot(db, newSlot.id, { endedAt: at(10) });
    expect(updated.endedAt).toEqual(at(10));
    expect(await getOpenSlot(db)).toBeUndefined();
  });

  it("rejects an end at or before the start", async () => {
    const { inserted } = await insertSlot(db, at(9), at(10));
    await expect(editSlot(db, inserted.id, { endedAt: at(8) })).rejects.toThrow(
      "endedAt must be after startedAt",
    );
  });

  it("restores active/no_task state when reopening a slot", async () => {
    const task = await taskFixture();
    const { inserted } = await insertSlot(db, at(9), at(10), task.id);
    const { updated } = await editSlot(db, inserted.id, { endedAt: null });
    expect(updated.state).toBe("active");
    expect(updated.endedAt).toBeNull();
  });
});

describe("insertSlot", () => {
  it("rejects an end time at or before the start time", async () => {
    await expect(insertSlot(db, at(10), at(10))).rejects.toThrow(
      "endedAt must be after startedAt",
    );
    await expect(insertSlot(db, at(10), at(9))).rejects.toThrow(
      "endedAt must be after startedAt",
    );
  });

  it("inserts into an empty day without adjusting anything", async () => {
    const { inserted, neighbors } = await insertSlot(db, at(9), at(10));
    expect(inserted.startedAt).toEqual(at(9));
    expect(neighbors).toEqual([]);
  });

  it("shortens the previous slot when the new one overlaps its end", async () => {
    const { inserted: prev } = await insertSlot(db, at(8), at(10));
    const { neighbors } = await insertSlot(db, at(9), at(11));

    expect(neighbors).toEqual([
      { kind: "end", id: prev.id, from: at(10), to: at(9) },
    ]);
    expect((await getSlot(db, prev.id))?.endedAt).toEqual(at(9));
  });

  it("pushes the next slot's start when the new one overlaps its start", async () => {
    const { inserted: next } = await insertSlot(db, at(11), at(12));
    const { neighbors } = await insertSlot(db, at(10), at(11, 30));

    expect(neighbors).toEqual([
      { kind: "start", id: next.id, from: at(11), to: at(11, 30) },
    ]);
    expect((await getSlot(db, next.id))?.startedAt).toEqual(at(11, 30));
  });

  it("refuses an exact copy unless the old slot may be deleted", async () => {
    const { inserted: first } = await insertSlot(db, at(9), at(10));
    await expect(insertSlot(db, at(9), at(10))).rejects.toBeInstanceOf(
      SlotDeleteNotConfirmedError,
    );
    const rows = await listSlots(db, { from: at(0), to: at(23) });
    expect(rows.map((r) => r.id)).toEqual([first.id]);
  });

  it("starts a running slot in the past and ends the one before", async () => {
    const { newSlot: running } = await startSlot(db, undefined, at(9));
    const { inserted } = await insertSlot(db, at(10, 55), null, undefined, {
      now: at(11),
    });
    expect(inserted.endedAt).toBeNull();
    expect((await getSlot(db, running.id))?.endedAt).toEqual(at(10, 55));
    expect((await getOpenSlot(db))?.id).toBe(inserted.id);
  });

  it("rejects a running slot that starts in the future", async () => {
    await expect(
      insertSlot(db, at(12), null, undefined, { now: at(11) }),
    ).rejects.toThrow("cannot start in the future");
  });
});

describe("splitSlot", () => {
  it("throws for a non-existent slot", async () => {
    await expect(splitSlot(db, 999, at(10))).rejects.toThrow("not found");
  });

  it("rejects a split time outside the slot's range", async () => {
    const { inserted } = await insertSlot(db, at(9), at(11));
    await expect(splitSlot(db, inserted.id, at(9))).rejects.toThrow(
      "must be after slot start",
    );
    await expect(splitSlot(db, inserted.id, at(11))).rejects.toThrow(
      "must be before slot end",
    );
  });

  it("splits a slot into two adjacent slots", async () => {
    const task = await taskFixture();
    const { inserted } = await insertSlot(db, at(9), at(11), task.id);
    const { first, second } = await splitSlot(db, inserted.id, at(10));

    expect(first.endedAt).toEqual(at(10));
    expect(second).toMatchObject({
      startedAt: at(10),
      endedAt: at(11),
      taskId: task.id,
    });
  });
});

describe("deleteSlot", () => {
  it("throws for a non-existent slot", async () => {
    await expect(deleteSlot(db, 999)).rejects.toThrow("not found");
  });

  it("deletes an existing slot", async () => {
    const { inserted } = await insertSlot(db, at(9), at(10));
    const deleted = await deleteSlot(db, inserted.id);
    expect(deleted.id).toBe(inserted.id);
    expect(await getSlot(db, inserted.id)).toBeUndefined();
  });
});

describe("listSlots", () => {
  it("filters by date range and tasksOnly", async () => {
    const task = await taskFixture();
    await insertSlot(db, at(9), at(10), task.id);
    await insertSlot(db, at(10), at(11));
    await insertSlot(
      db,
      new Date(at(9).getTime() + 24 * 60 * 60_000),
      new Date(at(10).getTime() + 24 * 60 * 60_000),
    );

    const sameDay = await listSlots(db, { from: at(0), to: at(23, 59) });
    expect(sameDay).toHaveLength(2);

    const tasksOnly = await listSlots(db, {
      from: at(0),
      to: at(23, 59),
      tasksOnly: true,
    });
    expect(tasksOnly).toHaveLength(1);
    expect(tasksOnly[0]?.taskId).toBe(task.id);
  });
});
