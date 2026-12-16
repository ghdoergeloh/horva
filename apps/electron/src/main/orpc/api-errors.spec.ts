import { ORPCError } from "@orpc/server";
import { describe, expect, it } from "vitest";

import { SlotDeleteNotConfirmedError, SlotRangeError } from "@horva/core";

import { toApiError } from "./api-errors.js";

describe("toApiError", () => {
  it("turns an unconfirmed deletion into a conflict with the slot ids", () => {
    const error = toApiError(new SlotDeleteNotConfirmedError([3, 7]));
    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({
      code: "CONFLICT",
      data: { slotIds: [3, 7] },
    });
  });

  it("turns a range error into a bad request with its message", () => {
    const error = toApiError(
      new SlotRangeError("The end is before the start."),
    );
    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      message: "The end is before the start.",
    });
  });

  it("keeps any other error as it is", () => {
    const other = new Error("boom");
    expect(toApiError(other)).toBe(other);
  });
});
