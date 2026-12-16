import { useDraggable } from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { TaskDragData } from "#/contexts/TaskDragContext.js";

/**
 * Wraps a task card with a drag handle so it can be dropped onto a project in
 * the sidebar.
 *
 * Used by the lists that don't reorder (per-project, and the time-ordered
 * sections of Today). Sortable lists use `SortableTask`, where one drag both
 * sorts and moves.
 */
export function DraggableTask({
  task,
  children,
}: {
  task: TaskDragData;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `task-${String(task.taskId)}`,
    data: task,
  });

  return (
    <div
      ref={setNodeRef}
      className={`flex items-stretch gap-1 ${isDragging ? "opacity-60" : ""}`}
    >
      <button
        {...attributes}
        {...listeners}
        aria-label={t("tasks.overview.dragToProject")}
        className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md outline-offset-2 focus-visible:outline-2 active:cursor-grabbing"
        type="button"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
