import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PostgresTestDatabase } from "@horva/db/testing";
import { createPostgresTestDatabase } from "@horva/db/testing";

import { createProjectFixture, createTaskFixture } from "../test-support/db.js";
import { listTasks, reorderTasks } from "./task.service.js";

/**
 * Parallel reorders, such as two quick drops or two open tabs, against a
 * real PostgreSQL server. Skipped without `TEST_DATABASE_URL`.
 */
const adminUrl = process.env["TEST_DATABASE_URL"];

describe.skipIf(!adminUrl)("task order under parallel requests", () => {
  let database: PostgresTestDatabase;

  beforeAll(async () => {
    database = await createPostgresTestDatabase(adminUrl ?? "");
  });

  afterAll(async () => {
    await database.close();
  });

  it("gives every open task its own place when two reorders overlap", async () => {
    const { db } = database;
    const proj = await createProjectFixture(db);
    const ids: number[] = [];
    for (const name of ["A", "B", "C", "D", "E", "F"])
      ids.push((await createTaskFixture(db, proj.id, { name })).id);
    await reorderTasks(db, ids);

    for (let round = 0; round < 10; round++) {
      const shuffled = [...ids].sort(() => Math.random() - 0.5);
      await Promise.all([
        reorderTasks(db, shuffled),
        reorderTasks(db, [...shuffled].reverse().slice(0, 4)),
      ]);
      const priorities = (await listTasks(db, { status: "open" })).map(
        (t) => t.priority,
      );
      expect(new Set(priorities).size).toBe(ids.length);
    }
  });
});
