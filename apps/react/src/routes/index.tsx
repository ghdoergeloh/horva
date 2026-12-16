import { useId, useState } from "react";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CalendarDate } from "@internationalized/date";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@horva/ui/Button";
import { Loader } from "@horva/ui/Logo";

import { DraggableTask } from "#/components/DraggableTask.js";
import { SortableTask } from "#/components/SortableTask.js";
import { TaskCard } from "#/components/TaskCard.js";
import { useDetailDrawer } from "#/contexts/DetailDrawerContext.js";
import i18n from "#/i18n/index.js";
import { client } from "#/lib/orpc.js";
import { useSortableTaskOrder } from "#/lib/sortableTaskOrder.js";
import { calcTotalMinutes } from "#/lib/taskUtils.js";
import { useNow } from "#/lib/useNow.js";

type TaskRow = Awaited<ReturnType<typeof client.task.list>>["tasks"][number];

interface TaskSectionProps {
  title: string;
  count: number;
  /** Overdue tasks get a red heading with a warning icon. */
  tone?: "default" | "destructive";
  defaultOpen?: boolean;
  children: React.ReactNode;
}

/** A group of task cards under a heading that opens and closes it. */
function TaskSection({
  title,
  count,
  tone = "default",
  defaultOpen = true,
  children,
}: TaskSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h2 id={headingId} className="text-heading">
        <Button
          variant="quiet"
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onPress={() => setOpen((v) => !v)}
          className={`-ms-2.5 ${tone === "destructive" ? "text-destructive" : "text-foreground"}`}
        >
          <ChevronRight
            aria-hidden
            className={`motion-safe:transition-transform ${open ? "rotate-90" : ""}`}
          />
          {tone === "destructive" && <AlertCircle aria-hidden />}
          <span className="text-heading">{title}</span>
          <span className="text-muted-foreground type-duration-small">
            {count}
          </span>
        </Button>
      </h2>
      <div id={panelId} hidden={!open} className="space-y-2">
        {children}
      </div>
    </section>
  );
}

function DailyOverview() {
  const { t } = useTranslation();
  const { openTask } = useDetailDrawer();
  const now = useNow();

  function toCalendarDate(d: Date): CalendarDate {
    return new CalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  // Today comes from the same clock reading as `now`.
  const todayDate = toCalendarDate(now);
  const queryClient = useQueryClient();

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ["tasks", "today"],
    queryFn: async () => {
      const res = await client.task.list({ status: "open" });
      return res.tasks;
    },
    refetchInterval: 60_000,
  });

  const { data: allLabels = [] } = useQuery({
    queryKey: ["labels"],
    queryFn: async () => {
      const res = await client.label.list();
      return res.labels;
    },
  });

  function invalidateTasks() {
    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  const markDoneMutation = useMutation({
    mutationFn: (taskId: number) => client.task.done({ id: taskId }),
    onSuccess: () => {
      invalidateTasks();
      // Completing a running task stops its slot and starts a new empty one,
      // so the active-slot UI needs to refresh too.
      void queryClient.invalidateQueries({ queryKey: ["slots"] });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      client.task.update({ id, name }),
    // The card keeps the new name until the lists have loaded it.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tasks"] }),
  });

  const planMutation = useMutation({
    mutationFn: ({ id, date }: { id: number; date: string | null }) =>
      client.task.plan({ id, date: date ? new Date(date) : null }),
    onSuccess: invalidateTasks,
  });

  const setRecurrenceMutation = useMutation({
    mutationFn: ({ id, rule }: { id: number; rule: string | null }) =>
      client.task.update({ id, recurrenceRule: rule }),
    onSuccess: invalidateTasks,
  });

  const addLabelMutation = useMutation({
    mutationFn: ({ taskId, labelId }: { taskId: number; labelId: number }) =>
      client.task.update({ id: taskId, addLabelIds: [labelId] }),
    onSuccess: invalidateTasks,
  });

  const removeLabelMutation = useMutation({
    mutationFn: ({ taskId, labelId }: { taskId: number; labelId: number }) =>
      client.task.update({ id: taskId, removeLabelIds: [labelId] }),
    onSuccess: invalidateTasks,
  });

  function byScheduledAt(a: TaskRow, b: TaskRow) {
    return (a.scheduledAt?.getTime() ?? 0) - (b.scheduledAt?.getTime() ?? 0);
  }

  // Filter tasks and activities scheduled for today
  const todayTasks = tasks.filter((t) => {
    if (!t.scheduledAt) return false;
    return toCalendarDate(t.scheduledAt).compare(todayDate) === 0;
  });

  // Due now: no time component, or scheduled time in the past. These keep
  // the order of the task list (the server sends it) and can be sorted.
  const dueNowTasks = todayTasks.filter((t) => {
    if (!t.scheduledAt) return false;
    const d = t.scheduledAt;
    // If time is midnight (00:00), treat as "no specific time" → due now
    return d.getHours() === 0 && d.getMinutes() === 0 ? true : d <= now;
  });
  const dueNowIds = useSortableTaskOrder(dueNowTasks.map((t) => t.id));
  const dueNow = dueNowIds
    .map((id) => dueNowTasks.find((t) => t.id === id))
    .filter((t): t is TaskRow => t !== undefined);

  // Later today: future time
  const laterToday = todayTasks
    .filter((t) => {
      if (!t.scheduledAt) return false;
      const d = t.scheduledAt;
      return d.getHours() !== 0 && d > now;
    })
    .sort(byScheduledAt);

  // Overdue: scheduled before today (local date comparison)
  const overdue = tasks
    .filter((t) => {
      if (!t.scheduledAt) return false;
      return toCalendarDate(t.scheduledAt).compare(todayDate) < 0;
    })
    .sort(byScheduledAt);

  // Planned: scheduled after today (local date comparison)
  const planned = tasks
    .filter((t) => {
      if (!t.scheduledAt) return false;
      return toCalendarDate(t.scheduledAt).compare(todayDate) > 0;
    })
    .sort(byScheduledAt);

  const locale = i18n.language === "de" ? "de-DE" : "en-US";

  function renderCard(
    t: TaskRow,
    opts?: { scheduledTime?: string; overdue?: boolean; sortable?: boolean },
  ) {
    const { sortable = false, ...cardOpts } = opts ?? {};
    const isActivity = t.taskType === "activity";
    const Wrapper = sortable ? SortableTask : DraggableTask;
    return (
      <Wrapper
        key={t.id}
        task={{
          type: "task",
          taskId: t.id,
          name: t.name,
          projectId: t.project.id,
        }}
      >
        <TaskCard
          id={t.id}
          name={t.name}
          project={t.project}
          labels={t.taskLabels.map((tl) => tl.label)}
          totalMinutes={calcTotalMinutes(t.slots)}
          isActivity={isActivity}
          scheduledAt={t.scheduledAt}
          recurrenceRule={t.recurrenceRule}
          onMarkDone={() => markDoneMutation.mutate(t.id)}
          allLabels={allLabels}
          onRename={(name) => renameMutation.mutateAsync({ id: t.id, name })}
          onPlan={(date) => planMutation.mutate({ id: t.id, date })}
          onSetRecurrence={
            isActivity
              ? (rule) => setRecurrenceMutation.mutate({ id: t.id, rule })
              : undefined
          }
          onAddLabel={(labelId) =>
            addLabelMutation.mutate({ taskId: t.id, labelId })
          }
          onRemoveLabel={(labelId) =>
            removeLabelMutation.mutate({ taskId: t.id, labelId })
          }
          onOpenDetails={() => openTask(t.id)}
          {...cardOpts}
        />
      </Wrapper>
    );
  }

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
      <div>
        <h1 className="text-display text-foreground">{t("dashboard.title")}</h1>
        <p className="text-muted-foreground text-small mt-1">
          {now.toLocaleDateString(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </p>
      </div>

      {/* Due now */}
      <TaskSection title={t("dashboard.dueNow")} count={dueNow.length}>
        {dueNow.length === 0 ? (
          <div className="border-border rounded-lg border border-dashed px-4 py-6 text-center">
            <p className="text-body-strong text-foreground">
              {t("dashboard.noTasksToday")}
            </p>
            <p className="text-muted-foreground text-small mt-1">
              {t("dashboard.noTasksHint")}
            </p>
          </div>
        ) : (
          <SortableContext
            items={dueNowIds}
            strategy={verticalListSortingStrategy}
          >
            {dueNow.map((t) => renderCard(t, { sortable: true }))}
          </SortableContext>
        )}
      </TaskSection>

      {/* Later today */}
      {laterToday.length > 0 && (
        <TaskSection
          title={t("dashboard.laterToday")}
          count={laterToday.length}
        >
          {laterToday.map((t) => renderCard(t))}
        </TaskSection>
      )}

      {/* Overdue */}
      {overdue.length > 0 && (
        <TaskSection
          title={t("dashboard.overdue")}
          count={overdue.length}
          tone="destructive"
        >
          {overdue.map((t) => renderCard(t, { overdue: true }))}
        </TaskSection>
      )}

      {/* Planned (future) */}
      {planned.length > 0 && (
        <TaskSection
          title={t("dashboard.planned")}
          count={planned.length}
          defaultOpen={false}
        >
          {planned.map((t) =>
            renderCard(t, {
              scheduledTime: t.scheduledAt?.toLocaleDateString(locale, {
                weekday: "short",
                day: "numeric",
                month: "short",
              }),
            }),
          )}
        </TaskSection>
      )}
    </div>
  );
}

export const Route = createFileRoute("/")({ component: DailyOverview });
