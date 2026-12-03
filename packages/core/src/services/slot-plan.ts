/** A slot as the overlap plan needs it. `endedAt: null` runs. */
export interface PlanSlot {
  id: number;
  startedAt: Date;
  endedAt: Date | null;
}

/**
 * What happens to another slot when a slot takes a time range:
 *
 * - `end`: it started before and now ends at the new start.
 * - `start`: it ends after and now starts at the new end.
 * - `delete`: the range covers it completely. Needs a confirmation.
 * - `split`: it holds the whole range. It ends at the new start and goes on
 *   as a new slot from the new end (`resumeAt`) to its old end.
 */
export type NeighborChange =
  | { kind: "end"; id: number; from: Date | null; to: Date }
  | { kind: "start"; id: number; from: Date; to: Date }
  | { kind: "delete"; id: number }
  | { kind: "split"; id: number; endAt: Date; resumeAt: Date };

/**
 * The changes to `others` that keep slots from overlapping when one slot
 * takes the range from `start` to `end` (`null`: it runs, without end).
 * Ranges are half-open, so slots that only touch do not overlap. Slots
 * that do not overlap the range are left out.
 */
export function planSlotChange(
  others: readonly PlanSlot[],
  range: { start: Date; end: Date | null },
): NeighborChange[] {
  const start = range.start.getTime();
  const end = range.end?.getTime() ?? Infinity;
  const changes: NeighborChange[] = [];
  const sorted = [...others].sort(
    (a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.id - b.id,
  );
  for (const other of sorted) {
    const otherStart = other.startedAt.getTime();
    const otherEnd = other.endedAt?.getTime() ?? Infinity;
    if (otherStart >= end || otherEnd <= start) continue;
    const before = otherStart < start;
    const after = otherEnd > end;
    if (before && after && range.end)
      changes.push({
        kind: "split",
        id: other.id,
        endAt: range.start,
        resumeAt: range.end,
      });
    else if (before)
      changes.push({
        kind: "end",
        id: other.id,
        from: other.endedAt,
        to: range.start,
      });
    else if (after && range.end)
      changes.push({
        kind: "start",
        id: other.id,
        from: other.startedAt,
        to: range.end,
      });
    else changes.push({ kind: "delete", id: other.id });
  }
  return changes;
}

/** The ids of the slots that the changes delete. */
export function deletedIds(changes: readonly NeighborChange[]): number[] {
  return changes.flatMap((c) => (c.kind === "delete" ? [c.id] : []));
}
