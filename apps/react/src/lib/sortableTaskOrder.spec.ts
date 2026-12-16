import { describe, expect, it } from "vitest";

import { dropOrder, shownOrder } from "./sortableTaskOrder";

describe("shownOrder", () => {
  it("shows a pending drop while the tasks are the same", () => {
    expect(shownOrder([2, 1, 3], [1, 2, 3])).toEqual([2, 1, 3]);
  });

  it("shows the order of the server when nothing is pending", () => {
    // Also when another screen changed the order of the same tasks.
    expect(shownOrder(null, [3, 1, 2])).toEqual([3, 1, 2]);
  });

  it("shows the order of the server when a task comes or goes", () => {
    expect(shownOrder([2, 1], [1, 2, 3])).toEqual([1, 2, 3]);
    expect(shownOrder([2, 1, 3], [1, 3])).toEqual([1, 3]);
    expect(shownOrder([1, 2], [1, 3])).toEqual([1, 3]);
  });
});

describe("dropOrder", () => {
  it("moves the dropped task to the place of the target", () => {
    expect(dropOrder([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(dropOrder([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3]);
  });

  it("ignores drops that do not sort this list", () => {
    expect(dropOrder([1, 2], 1, undefined)).toBeNull();
    expect(dropOrder([1, 2], 1, 1)).toBeNull();
    expect(dropOrder([1, 2], "task-1", 2)).toBeNull();
    expect(dropOrder([1, 2], 1, 9)).toBeNull();
  });
});
