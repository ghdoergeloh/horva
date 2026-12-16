import { useMemo } from "react";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Loader } from "@horva/ui/Logo";

import { SortableTask } from "#/components/SortableTask.js";
import { client } from "#/lib/orpc.js";
import { useSortableTaskOrder } from "#/lib/sortableTaskOrder.js";
import type { TaskRow } from "./-components/TaskListCard.js";
import { TaskListCard } from "./-components/TaskListCard.js";

function TasksOverview() {
  const { t } = useTranslation();

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ["tasks", "overview"],
    queryFn: async () => {
      const res = await client.task.list({
        status: "open",
        taskType: "task",
      });
      return res.tasks;
    },
  });

  const { data: allLabels = [] } = useQuery({
    queryKey: ["labels"],
    queryFn: async () => {
      const res = await client.label.list();
      return res.labels;
    },
  });

  const serverOrder = useMemo(() => tasks.map((t) => t.id), [tasks]);
  const orderedIds = useSortableTaskOrder(serverOrder);

  const tasksById = useMemo(() => {
    const map = new Map<number, TaskRow>();
    for (const task of tasks) map.set(task.id, task);
    return map;
  }, [tasks]);

  const orderedTasks = orderedIds
    .map((id) => tasksById.get(id))
    .filter((t): t is TaskRow => t !== undefined);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader
          size={64}
          label={t("loading")}
          className="animate-delayed-show opacity-0"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="text-display text-foreground">
          {t("tasks.overview.title")}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {t("tasks.overview.subtitle")}
        </p>
      </header>

      {orderedTasks.length === 0 ? (
        <div className="border-border rounded-lg border border-dashed px-4 py-8 text-center">
          <p className="text-body text-foreground">
            {t("tasks.overview.empty")}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {t("tasks.overview.emptyHint")}
          </p>
        </div>
      ) : (
        <SortableContext
          items={orderedIds}
          strategy={verticalListSortingStrategy}
        >
          <ul className="space-y-2">
            {orderedTasks.map((task) => (
              <li key={task.id}>
                <SortableTask
                  task={{
                    type: "task",
                    taskId: task.id,
                    name: task.name,
                    projectId: task.project.id,
                  }}
                >
                  <TaskListCard task={task} allLabels={allLabels} />
                </SortableTask>
              </li>
            ))}
          </ul>
        </SortableContext>
      )}
    </div>
  );
}

export const Route = createFileRoute("/tasks/")({ component: TasksOverview });
