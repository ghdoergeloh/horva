import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { TaskDragData } from "#/contexts/TaskDragContext.js";

/**
 * Wraps a task card with a drag handle for a sortable list. The same drag
 * sorts the list or drops the task onto a project in the sidebar. Needs a
 * `SortableContext` whose items are the task ids, and
 * `useSortableTaskOrder` to save a drop.
 */
export function SortableTask({
  task,
  children,
}: {
  task: TaskDragData;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.taskId,
    // The app-shell drop handler moves the task onto a project with this
    // payload, whichever list it comes from.
    data: task,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-stretch gap-1 ${isDragging ? "relative z-10 opacity-80 [&>div]:shadow-md" : ""}`}
    >
      <button
        {...attributes}
        {...listeners}
        aria-label={t("tasks.overview.dragHandle")}
        className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md outline-offset-2 focus-visible:outline-2 active:cursor-grabbing"
        type="button"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
