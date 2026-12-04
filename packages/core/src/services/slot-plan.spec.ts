import { describe, expect, it } from "vitest";

import type { PlanSlot } from "./slot-plan.js";
import { deletedIds, planSlotChange } from "./slot-plan.js";

const at = (hour: number, minute = 0) =>
  new Date(2026, 11, 1, hour, minute, 0, 0);
const s = (id: number, start: Date, end: Date | null): PlanSlot => ({
  id,
  startedAt: start,
  endedAt: end,
});

describe("planSlotChange", () => {
  // 1: 10:00–11:00, 2: 11:00–11:15, (3: 11:15–12:00 is the one that moves)
  const day = [s(1, at(10), at(11)), s(2, at(11), at(11, 15))];

  it("leaves slots that only touch the range alone", () => {
    expect(planSlotChange(day, { start: at(11, 15), end: at(12) })).toEqual([]);
  });

  it("deletes a covered slot and shortens the one before (the cascade)", () => {
    const changes = planSlotChange(day, { start: at(10, 45), end: at(12) });
    expect(changes).toEqual([
      { kind: "end", id: 1, from: at(11), to: at(10, 45) },
      { kind: "delete", id: 2 },
    ]);
    expect(deletedIds(changes)).toEqual([2]);
  });

  it("deletes a slot with exactly the same times", () => {
    expect(planSlotChange(day, { start: at(10), end: at(11) })).toEqual([
      { kind: "delete", id: 1 },
    ]);
  });

  it("moves the start of a slot that ends after the range", () => {
    expect(planSlotChange(day, { start: at(9), end: at(10, 30) })).toEqual([
      { kind: "start", id: 1, from: at(10), to: at(10, 30) },
    ]);
  });

  it("splits a slot that holds the whole range", () => {
    expect(planSlotChange(day, { start: at(10, 20), end: at(10, 30) })).toEqual(
      [{ kind: "split", id: 1, endAt: at(10, 20), resumeAt: at(10, 30) }],
    );
  });

  it("splits a running slot around a finished range", () => {
    expect(
      planSlotChange([s(1, at(10), null)], {
        start: at(10, 20),
        end: at(10, 30),
      }),
    ).toEqual([
      { kind: "split", id: 1, endAt: at(10, 20), resumeAt: at(10, 30) },
    ]);
  });

  it("ends a running slot where a new running slot starts", () => {
    expect(
      planSlotChange([s(1, at(10), null)], { start: at(10, 55), end: null }),
    ).toEqual([{ kind: "end", id: 1, from: null, to: at(10, 55) }]);
  });

  it("deletes every slot after the start of a running range", () => {
    expect(
      planSlotChange([...day, s(3, at(12), null)], {
        start: at(10, 30),
        end: null,
      }),
    ).toEqual([
      { kind: "end", id: 1, from: at(11), to: at(10, 30) },
      { kind: "delete", id: 2 },
      { kind: "delete", id: 3 },
    ]);
  });
});
