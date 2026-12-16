import type { DragEndEvent } from "@dnd-kit/core";
import { useEffect, useRef, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTaskDrag } from "#/contexts/TaskDragContext.js";
import { client } from "#/lib/orpc.js";

/**
 * The local order after the server sent `server`. The local order stays
 * while both hold the same tasks, so a drop is not undone before it is
 * saved; a new or removed task brings back the order of the server.
 */
export function syncOrder(local: number[], server: number[]): number[] {
  const localSet = new Set(local);
  const sameSet =
    local.length === server.length && server.every((id) => localSet.has(id));
  return sameSet ? local : server;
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
  const [orderedIds, setOrderedIds] = useState(serverOrder);

  /* oxlint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setOrderedIds((local) => syncOrder(local, serverOrder));
  }, [serverOrder]);
  /* oxlint-enable react-hooks/set-state-in-effect */

  const reorderMutation = useMutation({
    mutationFn: (ids: number[]) => client.task.reorder({ orderedIds: ids }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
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
        setOrderedIds(next);
        mutation.mutate(next);
      }),
    [registerReorderHandler],
  );

  return orderedIds;
}
