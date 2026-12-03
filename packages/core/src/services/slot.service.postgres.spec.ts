import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { PostgresTestDatabase } from "@horva/db/testing";
import { slot } from "@horva/db/schema";
import { createPostgresTestDatabase } from "@horva/db/testing";

import {
  insertSlot,
  listSlots,
  SlotDeleteNotConfirmedError,
  startSlot,
} from "./slot.service.js";

/**
 * Parallel requests, such as a retry after a lost connection, against a
 * real PostgreSQL server. Skipped without `TEST_DATABASE_URL`.
 */
const adminUrl = process.env["TEST_DATABASE_URL"];

const DAY = new Date("2026-06-01T00:00:00.000Z");
const at = (hour: number, minute = 0) =>
  new Date(DAY.getTime() + (hour * 60 + minute) * 60_000);

describe.skipIf(!adminUrl)("slots under parallel requests", () => {
  let database: PostgresTestDatabase;

  beforeAll(async () => {
    database = await createPostgresTestDatabase(adminUrl ?? "");
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.db.delete(slot);
  });

  it("stores a slot sent twice at the same time only once", async () => {
    const results = await Promise.allSettled([
      insertSlot(database.db, at(9), at(10)),
      insertSlot(database.db, at(9), at(10)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const failed = results.find((r) => r.status === "rejected");
    expect(failed?.reason).toBeInstanceOf(SlotDeleteNotConfirmedError);
    const rows = await listSlots(database.db, { from: at(0), to: at(23) });
    expect(rows).toHaveLength(1);
  });

  it("keeps one running slot when two starts arrive together", async () => {
    await Promise.allSettled([
      startSlot(database.db, undefined, at(9)),
      startSlot(database.db, undefined, at(9, 1)),
    ]);
    const rows = await listSlots(database.db, { from: at(0), to: at(23) });
    expect(rows.filter((r) => r.endedAt === null)).toHaveLength(1);
  });
});
