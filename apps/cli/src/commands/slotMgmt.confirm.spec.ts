import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TestDatabase } from "@horva/db/testing";
import { insertSlot, listSlots } from "@horva/core";
import { createTestDatabase } from "@horva/db/testing";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  answers: [] as boolean[],
  /** Runs at the first question, as another device would. */
  meanwhile: undefined as (() => Promise<unknown>) | undefined,
}));

vi.mock("../lib/db.js", () => ({
  get db() {
    return state.db;
  },
}));
vi.mock("@inquirer/prompts", () => ({
  confirm: vi.fn(async () => {
    const step = state.meanwhile;
    state.meanwhile = undefined;
    await step?.();
    return state.answers.shift() ?? false;
  }),
  input: vi.fn(),
}));

const { editWithConfirmation } = await import("./slotMgmt.js");

const DAY = new Date("2026-06-01T00:00:00.000Z");
const at = (hour: number, minute = 0) =>
  new Date(DAY.getTime() + (hour * 60 + minute) * 60_000);

let database: TestDatabase;

beforeEach(async () => {
  database = await createTestDatabase();
  state.db = database.db;
});

afterEach(async () => {
  await database.close();
});

describe("editWithConfirmation", () => {
  async function threeSlots() {
    await insertSlot(database.db, at(10), at(11));
    const { inserted: two } = await insertSlot(database.db, at(11), at(11, 15));
    const { inserted: three } = await insertSlot(
      database.db,
      at(11, 15),
      at(12),
    );
    return { two, three };
  }

  it("changes nothing when the deletion is declined", async () => {
    const { three } = await threeSlots();
    state.answers = [false];
    expect(
      await editWithConfirmation(three.id, { startedAt: at(10, 45) }),
    ).toBeNull();
    const rows = await listSlots(database.db, { from: at(0), to: at(23) });
    expect(rows).toHaveLength(3);
  });

  it("deletes the covered slot after the confirmation", async () => {
    const { two, three } = await threeSlots();
    state.answers = [true];
    const result = await editWithConfirmation(three.id, {
      startedAt: at(10, 45),
    });
    expect(result?.neighbors).toContainEqual({ kind: "delete", id: two.id });
    const rows = await listSlots(database.db, { from: at(0), to: at(23) });
    expect(rows.map((r) => r.id)).not.toContain(two.id);
  });

  it("asks again when another covered slot appears in between", async () => {
    const { two, three } = await threeSlots();
    let late = 0;
    state.meanwhile = async () => {
      const { inserted } = await insertSlot(
        database.db,
        at(10, 50),
        at(10, 55),
      );
      late = inserted.id;
    };
    state.answers = [true, true];
    await editWithConfirmation(three.id, { startedAt: at(10, 45) });
    const rows = await listSlots(database.db, { from: at(0), to: at(23) });
    expect(late).not.toBe(0);
    expect(rows.map((r) => r.id)).not.toContain(two.id);
    expect(rows.map((r) => r.id)).not.toContain(late);
  });
});
