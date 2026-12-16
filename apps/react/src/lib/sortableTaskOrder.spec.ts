import { describe, expect, it } from "vitest";

import { dropOrder, syncOrder } from "./sortableTaskOrder";

describe("syncOrder", () => {
  it("keeps the local order while the tasks are the same", () => {
    expect(syncOrder([2, 1, 3], [1, 2, 3])).toEqual([2, 1, 3]);
  });

  it("takes the order of the server when a task comes or goes", () => {
    expect(syncOrder([2, 1], [1, 2, 3])).toEqual([1, 2, 3]);
    expect(syncOrder([2, 1, 3], [1, 3])).toEqual([1, 3]);
    expect(syncOrder([1, 2], [1, 3])).toEqual([1, 3]);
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
