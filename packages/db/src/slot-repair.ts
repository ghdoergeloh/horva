import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Database } from "./client.js";
import { queryRows } from "./copy.js";
import { sql } from "./index.js";
import { migrationsFolder } from "./migrate.js";

/** The migration that repairs overlapping slots and forbids new ones. */
export const SLOT_INTEGRITY_MIGRATION = "0006_slot_integrity.sql";

/** A slot as the repair report shows it. */
export interface RepairedSlot {
  id: number;
  startedAt: Date;
  endedAt: Date | null;
  task: string | null;
}

/** What migration 0006 does to the slots of a database. */
export interface SlotRepairReport {
  /** The migration has already run; nothing changes. */
  alreadyApplied: boolean;
  deleted: RepairedSlot[];
  /** Slots that end earlier, with their new end. */
  shortened: { slot: RepairedSlot; endedAt: Date }[];
}

class Rollback extends Error {}

async function readSlots(
  db: Pick<Database, "execute">,
): Promise<RepairedSlot[]> {
  const rows = await queryRows<{
    id: number;
    started_at: Date | string;
    ended_at: Date | string | null;
    task: string | null;
  }>(
    db,
    sql`select s.id, s.started_at, s.ended_at, t.name as task
        from slot s left join task t on t.id = s.task_id
        order by s.started_at, s.id`,
  );
  // node-postgres and PGlite both parse timestamps; raw strings are a
  // fallback for drivers that do not.
  const toDate = (value: Date | string) =>
    value instanceof Date ? value : new Date(value);
  return rows.map((row) => ({
    id: row.id,
    startedAt: toDate(row.started_at),
    endedAt: row.ended_at === null ? null : toDate(row.ended_at),
    task: row.task,
  }));
}

/** The statements of the migration, split at drizzle's breakpoints. */
function migrationStatements(): string[] {
  const text = readFileSync(
    resolve(migrationsFolder(), SLOT_INTEGRITY_MIGRATION),
    "utf8",
  );
  return text
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/**
 * Shows what migration 0006 would change, without changing anything: it
 * runs the migration in a transaction, checks the new constraints, compares
 * the slots before and after, and rolls back.
 */
export async function previewSlotRepair(
  db: Database,
): Promise<SlotRepairReport> {
  const [applied] = await queryRows<{ found: boolean }>(
    db,
    sql`select exists (
          select 1 from pg_constraint where conname = 'slot_no_overlap'
        ) as found`,
  );
  if (applied?.found)
    return { alreadyApplied: true, deleted: [], shortened: [] };

  let report: SlotRepairReport | undefined;
  try {
    await db.transaction(async (tx) => {
      const before = await readSlots(tx);
      for (const statement of migrationStatements())
        await tx.execute(sql.raw(statement));
      // The overlap constraint is deferred; check it before the rollback.
      await tx.execute(sql`set constraints all immediate`);
      const after = new Map((await readSlots(tx)).map((s) => [s.id, s]));
      report = { alreadyApplied: false, deleted: [], shortened: [] };
      for (const slot of before) {
        const now = after.get(slot.id);
        if (!now) report.deleted.push(slot);
        else if (
          now.endedAt?.getTime() !== slot.endedAt?.getTime() &&
          now.endedAt
        )
          report.shortened.push({ slot, endedAt: now.endedAt });
      }
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  if (!report) throw new Error("The slot check did not finish.");
  return report;
}
