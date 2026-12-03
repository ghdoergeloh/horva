import { ORPCError } from "@orpc/server";

import { SlotDeleteNotConfirmedError, SlotRangeError } from "@horva/core";

/**
 * The oRPC error for an error of a core service that the caller can act
 * on; any other error stays as it is (500).
 */
export function toApiError(error: unknown): unknown {
  if (error instanceof SlotDeleteNotConfirmedError)
    return new ORPCError("CONFLICT", {
      message: error.message,
      data: { slotIds: error.slotIds },
    });
  if (error instanceof SlotRangeError)
    return new ORPCError("BAD_REQUEST", { message: error.message });
  return error;
}
