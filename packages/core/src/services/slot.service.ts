import type { Database } from "@horva/db/client";
import {
  and,
  asc,
  between,
  eq,
  gt,
  gte,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "@horva/db";
import { slot } from "@horva/db/schema";

import type { NeighborChange } from "./slot-plan.js";
import { deletedIds, planSlotChange } from "./slot-plan.js";

export type { NeighborChange } from "./slot-plan.js";

export function roundToMinute(date: Date): Date {
  const d = new Date(date);
  d.setSeconds(0, 0);
  return d;
}

/** A transaction of {@link Database}. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Serialises all transactions that change slots, so two requests at the
 * same time (for example a retry) cannot both see the old state. The
 * constraint `slot_no_overlap` stays the last guard.
 */
export async function lockSlots(tx: Transaction) {
  await tx.execute(sql`select pg_advisory_xact_lock(${SLOT_LOCK})`);
}

/** An arbitrary, fixed key for {@link lockSlots}. */
const SLOT_LOCK = 4_711_001;

export async function getOpenSlot(db: Database) {
  return db.query.slot.findFirst({
    where: isNull(slot.endedAt),
    with: {
      task: {
        with: {
          project: true,
          taskLabels: { with: { label: true } },
        },
      },
    },
  });
}

/**
 * Starts a running slot at `now` inside a transaction: a running slot that
 * started in the same minute goes away, the slot before ends at `now`, and
 * a slot after `now` stops it with a {@link SlotRangeError}.
 */
async function startRunning(tx: Transaction, now: Date, taskId: number | null) {
  const openSlot = await tx.query.slot.findFirst({
    where: isNull(slot.endedAt),
  });
  if (openSlot?.startedAt.getTime() === now.getTime())
    await tx.delete(slot).where(eq(slot.id, openSlot.id));
  try {
    await makeRoom(tx, null, { start: now, end: null }, []);
  } catch (error) {
    if (!(error instanceof SlotDeleteNotConfirmedError)) throw error;
    const ids = error.slotIds.map((id) => `#${String(id)}`).join(", ");
    throw new SlotRangeError(`Slot ${ids} lies after this start`);
  }
  const [newSlot] = await tx
    .insert(slot)
    .values({
      startedAt: now,
      taskId,
      state: taskId ? "active" : "no_task",
    })
    .returning();
  if (!newSlot) throw new Error("Failed to create slot");
  return newSlot;
}

export async function startSlot(db: Database, taskId?: number, at?: Date) {
  const now = roundToMinute(at ?? new Date());

  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const openSlot = await tx.query.slot.findFirst({
      where: isNull(slot.endedAt),
    });
    const newSlot = await startRunning(tx, now, taskId ?? null);
    return {
      closedSlot: openSlot ? { ...openSlot, endedAt: now } : null,
      newSlot,
    };
  });
}

export async function stopSlot(db: Database, at?: Date) {
  const now = roundToMinute(at ?? new Date());

  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const openSlot = await tx.query.slot.findFirst({
      where: isNull(slot.endedAt),
      with: {
        task: { with: { project: true } },
      },
    });

    if (!openSlot) {
      return { closedSlot: null, newSlot: null };
    }

    const newSlot = await startRunning(tx, now, null);
    return {
      closedSlot: { ...openSlot, endedAt: now },
      newSlot,
    };
  });
}

export async function doneSlot(db: Database, at?: Date) {
  const now = roundToMinute(at ?? new Date());

  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const openSlot = await tx.query.slot.findFirst({
      where: isNull(slot.endedAt),
      with: {
        task: { with: { project: true } },
      },
    });

    if (!openSlot) {
      return { closedSlot: null };
    }
    if (openSlot.startedAt > now)
      throw new SlotRangeError("The running slot starts after this end");

    if (openSlot.startedAt.getTime() === now.getTime()) {
      await tx.delete(slot).where(eq(slot.id, openSlot.id));
    } else {
      await tx
        .update(slot)
        .set({ endedAt: now })
        .where(eq(slot.id, openSlot.id));
    }

    return { closedSlot: { ...openSlot, endedAt: now } };
  });
}

export async function assignTaskToSlot(
  db: Database,
  slotId: number,
  taskId: number,
) {
  const openSlot = await db.query.slot.findFirst({
    where: eq(slot.id, slotId),
  });
  if (openSlot?.endedAt !== null) {
    throw new Error("No open slot found");
  }
  const [row] = await db
    .update(slot)
    .set({ taskId, state: "active" })
    .where(eq(slot.id, slotId))
    .returning();
  if (!row) throw new Error("Slot not found");
  return row;
}

export async function getSlotStatus(db: Database) {
  return getOpenSlot(db);
}

export async function listSlots(
  db: Database,
  opts: { from: Date; to: Date; projectId?: number; tasksOnly?: boolean },
) {
  return db.query.slot.findMany({
    where: and(
      gte(slot.startedAt, opts.from),
      lte(slot.startedAt, opts.to),
      opts.tasksOnly ? eq(slot.state, "active") : undefined,
    ),
    with: {
      task: {
        with: {
          project: true,
          taskLabels: { with: { label: true } },
        },
      },
    },
    orderBy: [asc(slot.startedAt)],
  });
}

export type SlotWithTask = Awaited<ReturnType<typeof listSlots>>[number];

export async function getSlot(db: Database, id: number) {
  return db.query.slot.findFirst({
    where: eq(slot.id, id),
    with: {
      task: {
        with: {
          project: true,
          taskLabels: { with: { label: true } },
        },
      },
    },
  });
}

/** Find the slot immediately before (by endedAt = given slot's startedAt or closest) */
export async function getPrevSlot(
  db: Database,
  s: { id: number; startedAt: Date },
) {
  // Find the slot whose endedAt equals this slot's startedAt (adjacent)
  const startOfDay = new Date(s.startedAt);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(s.startedAt);
  endOfDay.setHours(23, 59, 59, 999);

  const slots = await db.query.slot.findMany({
    where: and(
      between(slot.startedAt, startOfDay, s.startedAt),
      eq(slot.id, slot.id), // satisfy TS, will filter below
    ),
    orderBy: [asc(slot.startedAt)],
  });
  // Find the one that ends right at or before our start
  return (
    slots.filter((sl) => sl.id !== s.id && sl.endedAt !== null).at(-1) ?? null
  );
}

/** Find the slot immediately after (by startedAt = given slot's endedAt or closest) */
export async function getNextSlot(
  db: Database,
  s: { id: number; startedAt: Date; endedAt?: Date | null },
) {
  const endOfDay = new Date(s.startedAt);
  endOfDay.setHours(23, 59, 59, 999);

  const afterTime = s.endedAt ?? s.startedAt;

  const slots = await db.query.slot.findMany({
    where: and(between(slot.startedAt, afterTime, endOfDay)),
    orderBy: [asc(slot.startedAt)],
  });
  return (
    slots.find((sl) => sl.id !== s.id && sl.startedAt >= afterTime) ?? null
  );
}

/** Thrown when a change would delete slots that the caller did not confirm. */
export class SlotDeleteNotConfirmedError extends Error {
  /** The slots that the change deletes. */
  readonly slotIds: number[];

  constructor(slotIds: number[]) {
    super(
      `The change deletes slot ${slotIds.map((id) => `#${String(id)}`).join(", ")}. Confirm the deletion and try again.`,
    );
    this.name = "SlotDeleteNotConfirmedError";
    this.slotIds = slotIds;
  }
}

const withTaskQuery = {
  task: {
    with: { project: true, taskLabels: { with: { label: true } } },
  },
} as const;

/**
 * Makes room for a slot from `start` to `end` (`null`: running): shortens,
 * splits or deletes the other slots in the way, see {@link planSlotChange}.
 * Deleting needs the id in `confirmed`; otherwise nothing changes and a
 * {@link SlotDeleteNotConfirmedError} is thrown.
 */
async function makeRoom(
  tx: Transaction,
  selfId: number | null,
  range: { start: Date; end: Date | null },
  confirmed: readonly number[],
): Promise<NeighborChange[]> {
  const others = await tx.query.slot.findMany({
    where: and(
      selfId === null ? undefined : ne(slot.id, selfId),
      range.end ? lt(slot.startedAt, range.end) : undefined,
      or(isNull(slot.endedAt), gt(slot.endedAt, range.start)),
    ),
  });
  const changes = planSlotChange(others, range);
  const unconfirmed = deletedIds(changes).filter(
    (id) => !confirmed.includes(id),
  );
  if (unconfirmed.length > 0)
    throw new SlotDeleteNotConfirmedError(unconfirmed);

  for (const change of changes) {
    switch (change.kind) {
      case "delete":
        await tx.delete(slot).where(eq(slot.id, change.id));
        break;
      case "end":
        await tx
          .update(slot)
          .set({ endedAt: change.to })
          .where(eq(slot.id, change.id));
        break;
      case "start":
        await tx
          .update(slot)
          .set({ startedAt: change.to })
          .where(eq(slot.id, change.id));
        break;
      case "split": {
        const other = others.find((o) => o.id === change.id);
        if (!other) break;
        await tx
          .update(slot)
          .set({ endedAt: change.endAt })
          .where(eq(slot.id, change.id));
        await tx.insert(slot).values({
          startedAt: change.resumeAt,
          endedAt: other.endedAt,
          taskId: other.taskId,
          state: other.state,
        });
        break;
      }
    }
  }
  return changes;
}

/** Times that cannot be a slot, such as an end before the start. */
export class SlotRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SlotRangeError";
  }
}

/** Rejects a range that cannot be a slot. */
function checkRange(start: Date, end: Date | null, now: Date) {
  if (end && end <= start)
    throw new SlotRangeError("endedAt must be after startedAt");
  if (!end && start > now)
    throw new SlotRangeError("A running slot cannot start in the future");
}

/** The options of {@link editSlot} and {@link insertSlot}. */
export interface SlotChangeOptions {
  /** Slots the caller agreed to delete, as the change covers them. */
  deleteSlotIds?: readonly number[];
  /** The current time; a running slot must not start after it. */
  now?: Date;
}

/**
 * Changes a slot. Other slots in the way are shortened or split; slots it
 * covers completely are deleted, but only when their ids are in
 * `deleteSlotIds`. `neighbors` says what happened to the other slots.
 */
export async function editSlot(
  db: Database,
  id: number,
  changes: { startedAt?: Date; endedAt?: Date | null; taskId?: number | null },
  options: SlotChangeOptions = {},
): Promise<{
  updated: NonNullable<Awaited<ReturnType<typeof getSlot>>>;
  neighbors: NeighborChange[];
}> {
  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const current = await tx.query.slot.findFirst({ where: eq(slot.id, id) });
    if (!current) throw new Error(`Slot #${id} not found`);

    const newStart = changes.startedAt
      ? roundToMinute(changes.startedAt)
      : current.startedAt;
    const newEnd =
      changes.endedAt === undefined
        ? current.endedAt
        : changes.endedAt && roundToMinute(changes.endedAt);

    let neighbors: NeighborChange[] = [];
    const timesChanged =
      newStart.getTime() !== current.startedAt.getTime() ||
      newEnd?.getTime() !== current.endedAt?.getTime();
    if (timesChanged) {
      checkRange(newStart, newEnd, options.now ?? new Date());
      neighbors = await makeRoom(
        tx,
        id,
        { start: newStart, end: newEnd },
        options.deleteSlotIds ?? [],
      );
    }

    const updateData: Partial<typeof current> = {
      startedAt: newStart,
      endedAt: newEnd,
    };
    if (changes.taskId !== undefined) {
      updateData.taskId = changes.taskId;
      updateData.state = changes.taskId === null ? "no_task" : "active";
    } else if (changes.endedAt === null) {
      // Reopening: the state follows the task again.
      updateData.state = current.taskId ? "active" : "no_task";
    }

    await tx.update(slot).set(updateData).where(eq(slot.id, id));
    const updated = await tx.query.slot.findFirst({
      where: eq(slot.id, id),
      with: withTaskQuery,
    });
    if (!updated) throw new Error("Slot not found after update");
    return { updated, neighbors };
  });
}

export async function deleteSlot(db: Database, id: number) {
  const existing = await db.query.slot.findFirst({ where: eq(slot.id, id) });
  if (!existing) throw new Error(`Slot #${id} not found`);
  await db.delete(slot).where(eq(slot.id, id));
  return existing;
}

/**
 * Adds a slot; without an end it runs. Other slots in the way are handled
 * as in {@link editSlot}.
 */
export async function insertSlot(
  db: Database,
  startedAt: Date,
  endedAt: Date | null | undefined,
  taskId?: number | null,
  options: SlotChangeOptions = {},
): Promise<{
  inserted: NonNullable<Awaited<ReturnType<typeof getSlot>>>;
  neighbors: NeighborChange[];
}> {
  const start = roundToMinute(startedAt);
  const end = endedAt ? roundToMinute(endedAt) : null;
  checkRange(start, end, options.now ?? new Date());

  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const neighbors = await makeRoom(
      tx,
      null,
      { start, end },
      options.deleteSlotIds ?? [],
    );
    const [inserted] = await tx
      .insert(slot)
      .values({
        startedAt: start,
        endedAt: end,
        taskId: taskId ?? null,
        state: taskId ? "active" : "no_task",
      })
      .returning();
    if (!inserted) throw new Error("Failed to insert slot");

    const withTask = await tx.query.slot.findFirst({
      where: eq(slot.id, inserted.id),
      with: withTaskQuery,
    });
    if (!withTask) throw new Error("Slot not found after insert");
    return { inserted: withTask, neighbors };
  });
}

export async function splitSlot(db: Database, id: number, at: Date) {
  return db.transaction(async (tx) => {
    await lockSlots(tx);
    const original = await tx.query.slot.findFirst({
      where: eq(slot.id, id),
      with: {
        task: {
          with: { project: true, taskLabels: { with: { label: true } } },
        },
      },
    });
    if (!original) throw new Error(`Slot #${id} not found`);
    if (at <= original.startedAt)
      throw new Error("Split time must be after slot start");
    if (original.endedAt && at >= original.endedAt) {
      throw new Error("Split time must be before slot end");
    }

    // Shorten original to [start, at]
    await tx.update(slot).set({ endedAt: at }).where(eq(slot.id, id));

    // Create new slot [at, originalEnd]
    const [second] = await tx
      .insert(slot)
      .values({
        startedAt: at,
        endedAt: original.endedAt,
        taskId: original.taskId,
        state: original.state,
      })
      .returning();
    if (!second) throw new Error("Failed to create split slot");

    return { first: { ...original, endedAt: at }, second };
  });
}
