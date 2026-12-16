import type { DragEndEvent } from "@dnd-kit/core";
import { useEffect, useRef, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTaskDrag } from "#/contexts/TaskDragContext.js";
import { client } from "#/lib/orpc.js";

/**
 * The order to show. A drop that is still being saved (`pending`) wins
 * while it holds the same tasks as the server, so it does not jump back
 * before the save. Otherwise the order of the server wins, also when it
 * was changed on another screen.
 */
export function shownOrder(
  pending: number[] | null,
  server: number[],
): number[] {
  if (!pending) return server;
  const pendingSet = new Set(pending);
  const sameSet =
    pending.length === server.length &&
    server.every((id) => pendingSet.has(id));
  return sameSet ? pending : server;
}

/**
 * The order after a drop of `active` onto `over`, or null when the drop
 * does not sort this list: no target, the same row, or a row of another
 * list.
 */
export function dropOrder(
  ids: number[],
  active: string | number,
  over: string | number | undefined,
): number[] | null {
  if (over === undefined || active === over) return null;
  if (typeof active !== "number" || typeof over !== "number") return null;
  const from = ids.indexOf(active);
  const to = ids.indexOf(over);
  if (from < 0 || to < 0) return null;
  return arrayMove(ids, from, to);
}

/**
 * The order of a sortable task list. It follows `serverOrder`, shows a drop
 * at once and saves it with `task.reorder`, which keeps the places of all
 * tasks outside this list.
 */
export function useSortableTaskOrder(serverOrder: number[]): number[] {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<number[] | null>(null);
  const orderedIds = shownOrder(pending, serverOrder);

  const reorderMutation = useMutation({
    mutationFn: (ids: number[]) => client.task.reorder({ orderedIds: ids }),
    // Drops are saved one after the other, in the order they were made.
    scope: { id: "task-reorder" },
    // The drop stays until the lists have loaded the saved order; a later
    // drop keeps its own pending order.
    onSettled: async (_data, _error, ids) => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      setPending((current) => (current === ids ? null : current));
    },
  });

  // The DndContext lives in the app shell so tasks can be dropped onto the
  // sidebar; a drop that is not onto a project comes here. The ref keeps the
  // handler stable: subscribing again on every render could lose a drop.
  const { registerReorderHandler } = useTaskDrag();
  const stateRef = useRef({ orderedIds, reorderMutation });
  useEffect(() => {
    stateRef.current = { orderedIds, reorderMutation };
  }, [orderedIds, reorderMutation]);

  useEffect(
    () =>
      registerReorderHandler((event: DragEndEvent) => {
        const { orderedIds: ids, reorderMutation: mutation } = stateRef.current;
        const next = dropOrder(ids, event.active.id, event.over?.id);
        if (!next) return;
        setPending(next);
        mutation.mutate(next);
      }),
    [registerReorderHandler],
  );

  return orderedIds;
}
