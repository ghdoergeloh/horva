import i18n from "#/i18n/index.js";
import { startOfDay } from "#/lib/dateUtils.js";

export function formatScheduledDate(d: Date | string): string {
  const date = new Date(d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const dateOnly = new Date(date);
  dateOnly.setHours(0, 0, 0, 0);

  const hasTime = date.getHours() !== 0 || date.getMinutes() !== 0;
  const locale = i18n.language === "de" ? "de-DE" : "en-US";
  const timePart = hasTime
    ? ` ${date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`
    : "";

  if (dateOnly.getTime() === today.getTime())
    return `${i18n.t("taskUtils.today")}${timePart}`;
  if (dateOnly.getTime() === tomorrow.getTime())
    return `${i18n.t("taskUtils.tomorrow")}${timePart}`;
  return (
    dateOnly.toLocaleDateString(locale, { day: "numeric", month: "short" }) +
    timePart
  );
}

export function calcTotalMinutes(
  slots: { startedAt: Date | string; endedAt: Date | string | null }[],
): number {
  return slots.reduce((sum, s) => {
    if (!s.endedAt) return sum;
    return (
      sum +
      Math.round(
        (new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) /
          60000,
      )
    );
  }, 0);
}

/**
 * The day `day` at the time of day of `planned`, so that moving a task to
 * another day keeps its time. Midnight when it has no date yet.
 */
export function onDayKeepingTime(
  day: { year: number; month: number; day: number },
  planned: Date | null,
): Date {
  return new Date(
    day.year,
    day.month - 1,
    day.day,
    planned?.getHours() ?? 0,
    planned?.getMinutes() ?? 0,
  );
}

/** Whether a date is today or on a day before today. */
export function scheduleState(
  planned: Date | null,
  now: Date = new Date(),
): { isPlannedToday: boolean; isOverdue: boolean } {
  if (!planned) return { isPlannedToday: false, isOverdue: false };
  const day = startOfDay(planned).getTime();
  const today = startOfDay(now).getTime();
  return { isPlannedToday: day === today, isOverdue: day < today };
}

/** The label ids to add and to remove to get from `assigned` to `next`. */
export function labelChanges(
  assigned: ReadonlySet<number>,
  next: ReadonlySet<number>,
): { addLabelIds: number[]; removeLabelIds: number[] } {
  return {
    addLabelIds: [...next].filter((id) => !assigned.has(id)),
    removeLabelIds: [...assigned].filter((id) => !next.has(id)),
  };
}

/**
 * Done tasks with the last one ticked off first; tasks without a done time
 * go last. Returns a new array.
 */
export function byDoneAtNewestFirst<T extends { doneAt: Date | string | null }>(
  tasks: T[],
): T[] {
  const time = (task: T) =>
    task.doneAt ? new Date(task.doneAt).getTime() : -Infinity;
  return [...tasks].sort((a, b) => time(b) - time(a));
}

/**
 * The done tasks shown so far, with a newly loaded page merged in: tasks
 * already shown take their new state (such as a new name), new tasks are
 * added. Newest done first. Returns `shown` itself when nothing changed.
 */
export function mergeDonePage<
  T extends { id: number; doneAt: Date | string | null },
>(shown: T[], page: T[]): T[] {
  const byId = new Map(page.map((task) => [task.id, task]));
  const updated = shown.map((task) => byId.get(task.id) ?? task);
  const shownIds = new Set(shown.map((task) => task.id));
  const added = page.filter((task) => !shownIds.has(task.id));
  const changed = updated.some((task, index) => task !== shown[index]);
  if (!changed && added.length === 0) return shown;
  // A task ticked off while the section is open belongs on top.
  return byDoneAtNewestFirst([...updated, ...added]);
}
