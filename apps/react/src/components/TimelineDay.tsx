import type { Key } from "react-aria-components";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { SlotDraft, SlotTableEditing } from "@horva/ui/SlotTable";
import type {
  TaskPickerKey,
  TaskPickerProject,
  TaskPickerTask,
} from "@horva/ui/TaskPicker";
import type { TimelineView } from "@horva/ui/WeekHeader";
import { AlertDialog } from "@horva/ui/AlertDialog";
import { Button } from "@horva/ui/Button";
import { Modal } from "@horva/ui/Modal";
import { ProjectBreakdown } from "@horva/ui/ProjectBreakdown";
import { SlotTable } from "@horva/ui/SlotTable";
import { WorkPeriodList } from "@horva/ui/WorkPeriodList";

import type {
  NeighborChange,
  SlotTexts,
  TimelinePeriod,
  TimelineProject,
  TimelineSlot,
} from "#/lib/timeline.js";
import { client } from "#/lib/orpc.js";
import { fmt } from "#/lib/timeFormatters.js";
import {
  conflictSlotIds,
  draftTimes,
  mayRun,
  neighborChanges,
  newSlotTimes,
  slotEdit,
  slotTitle,
  taskSummary,
  toTableSlot,
  toWorkPeriod,
} from "#/lib/timeline.js";
import {
  slotTableLabels,
  slotTexts,
  taskSummaryStrings,
  workPeriodLabels,
} from "#/lib/timelineLabels.js";

export interface TimelineDayProps {
  date: Date;
  /** The name of the day, such as `Do., 8.`. */
  dayName: string;
  view: TimelineView;
  /** The slots that start on this day, after the project filter. */
  slots: readonly TimelineSlot[];
  /** All slots that start on this day, for the neighbour note. */
  allSlots: readonly TimelineSlot[];
  /** All slots that lie on this day, also one from the day before. */
  overlappingSlots: readonly TimelineSlot[];
  /** All loaded slots, to find the slots a change moves or deletes. */
  loadedSlots: readonly TimelineSlot[];
  periods: readonly TimelinePeriod[];
  /** Whether the project filter is on; gaps then hide. */
  isFiltered: boolean;
  now: Date;
  editing: SlotTableEditing | null;
  onEditingChange: (editing: SlotTableEditing | null) => void;
  projects: readonly TaskPickerProject[];
  tasks: readonly TaskPickerTask[];
  projectsById: ReadonlyMap<number, TimelineProject>;
  lastProjectId: number | null;
}

/** Puts text on the clipboard; rejects when the browser does not allow it. */
async function copyText(text: string) {
  // Old browsers and insecure origins have no clipboard API.
  // oxlint-disable-next-line typescript/no-unnecessary-condition
  if (!navigator.clipboard) throw new Error("No clipboard");
  await navigator.clipboard.writeText(text);
}

type T = ReturnType<typeof useTranslation>["t"];

/** The start and end of a slot as clock times; a running slot ends "jetzt". */
function slotRange(slot: TimelineSlot, t: T) {
  return {
    from: fmt(slot.startedAt),
    to: slot.endedAt ? fmt(slot.endedAt) : t("timeline.now"),
  };
}

/** The sentence below the open row about one slot in the way. */
function neighborNote(change: NeighborChange, t: T, texts: SlotTexts) {
  const task = slotTitle(change.slot, texts);
  switch (change.kind) {
    case "end":
      return t("timeline.neighborEnd", { task, time: fmt(change.to) });
    case "start":
      return t("timeline.neighborStart", { task, time: fmt(change.to) });
    case "delete":
      return t("timeline.neighborDelete", {
        task,
        ...slotRange(change.slot, t),
      });
    case "split":
      return t("timeline.neighborSplit", {
        task,
        endAt: fmt(change.endAt),
        resumeAt: fmt(change.resumeAt),
      });
  }
}

/** The slots a save would delete, and the answer to the question. */
interface Covered {
  slots: TimelineSlot[];
  /** Slots the server named that this page has not loaded. */
  unknown: number;
  answer: (ok: boolean) => void;
}

/** The question whether a save may delete the slots it covers. */
function CoveredDialog({
  covered,
  onClose,
  texts,
}: {
  covered: Covered | null;
  onClose: () => void;
  texts: SlotTexts;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      isDismissable
      isOpen={covered !== null}
      onOpenChange={(open) => {
        if (open) return;
        // After "delete", the answer is already given; this one is ignored.
        covered?.answer(false);
        onClose();
      }}
    >
      {covered && (
        <AlertDialog
          variant="destructive"
          title={t("timeline.coveredTitle")}
          actionLabel={t("timeline.coveredAction")}
          cancelLabel={t("timeline.slotTable.cancel")}
          onAction={() => covered.answer(true)}
        >
          {t("timeline.coveredText", {
            count: covered.slots.length + covered.unknown,
          })}
          {covered.slots.map((s) => (
            <span key={s.id} className="mt-1 block font-mono tabular-nums">
              {t("timeline.coveredSlot", {
                ...slotRange(s, t),
                task: slotTitle(s, texts),
              })}
            </span>
          ))}
          {covered.unknown > 0 && (
            <span className="mt-1 block">
              {t("timeline.coveredUnknown", { count: covered.unknown })}
            </span>
          )}
        </AlertDialog>
      )}
    </Modal>
  );
}

/**
 * The content of an opened day: the slot table to read and edit slots,
 * the time per task, or the work periods to copy.
 */
export function TimelineDay({
  date,
  dayName,
  view,
  slots,
  allSlots,
  overlappingSlots,
  loadedSlots,
  periods,
  isFiltered,
  now,
  editing,
  onEditingChange,
  projects,
  tasks,
  projectsById,
  lastProjectId,
}: TimelineDayProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{
    editing: SlotTableEditing;
    draft: SlotDraft<TaskPickerKey>;
  } | null>(null);
  const [toDelete, setToDelete] = useState<TimelineSlot | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  // The question before a save deletes covered slots, and its answer.
  const [covered, setCovered] = useState<Covered | null>(null);
  const texts = slotTexts(t);

  if (view === "periods")
    return (
      <WorkPeriodList
        periods={periods.map((p) => toWorkPeriod(p, projectsById, texts))}
        now={now}
        onCopy={copyText}
        labels={workPeriodLabels(t)}
        className="pb-2"
      />
    );

  if (view === "tasks") {
    const summary = taskSummary(slots, now, texts);
    return (
      <ProjectBreakdown
        projects={summary}
        defaultExpandedKeys={summary.map((p) => p.id)}
        strings={taskSummaryStrings(t, dayName)}
        className="pb-2"
      />
    );
  }

  const editedSlot =
    editing?.kind === "slot"
      ? allSlots.find((s) => s.id === editing.id)
      : undefined;

  function setEditing(next: SlotTableEditing | null) {
    setDraft(null);
    setDeleteFailed(false);
    onEditingChange(next);
  }

  /** Asks whether the covered slots may be deleted. */
  function confirmCovered(ids: number[]) {
    const slots = ids.flatMap((id) => loadedSlots.filter((s) => s.id === id));
    return new Promise<boolean>((answer) =>
      setCovered({ slots, unknown: ids.length - slots.length, answer }),
    );
  }

  async function save(
    values: SlotDraft<TaskPickerKey>,
    target: SlotTableEditing,
  ) {
    const slot =
      target.kind === "slot"
        ? allSlots.find((s) => s.id === target.id)
        : undefined;
    const times = draftTimes(
      values,
      target.kind === "new" ? target.start : (slot?.startedAt ?? date),
    );
    if (!times) return;
    const covered = neighborChanges(
      loadedSlots,
      times,
      slot?.id ?? null,
    ).flatMap((change) => (change.kind === "delete" ? [change.slot.id] : []));
    if (covered.length > 0 && !(await confirmCovered(covered))) return;
    const send = (deleteSlotIds: number[]) => {
      if (target.kind === "new")
        return client.slot.insert({
          startedAt: times.start,
          endedAt: times.end,
          taskId: values.taskId === null ? null : Number(values.taskId),
          deleteSlotIds,
        });
      const edit = slot && slotEdit(slot, values);
      return edit ? client.slot.edit({ ...edit, deleteSlotIds }) : null;
    };
    try {
      await send(covered);
    } catch (error) {
      // The server knows slots this page has not loaded or not seen yet.
      const more = conflictSlotIds(error);
      if (!more) throw error;
      await queryClient.invalidateQueries({ queryKey: ["slots"] });
      if (!(await confirmCovered(more))) return;
      await send([...covered, ...more]);
    }
    await queryClient.invalidateQueries({ queryKey: ["slots"] });
    setEditing(null);
  }

  async function createTask(name: string, projectId: TaskPickerKey) {
    const { task } = await client.task.create({
      name,
      projectId: Number(projectId),
    });
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    return task.id;
  }

  async function createProject(name: string) {
    const { project } = await client.project.create({ name });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    return project.id;
  }

  async function deleteSlot(slot: TimelineSlot) {
    setDeleteFailed(false);
    try {
      await client.slot.delete({ id: slot.id });
    } catch {
      setDeleteFailed(true);
    } finally {
      // Also after a failure: the slot may be gone or changed elsewhere.
      await queryClient.invalidateQueries({ queryKey: ["slots"] });
    }
  }

  // Which neighbour slots move when the open draft is saved.
  const current = draft && editing && draft.editing === editing ? draft : null;
  const times =
    current &&
    draftTimes(
      current.draft,
      editing?.kind === "new" ? editing.start : (editedSlot?.startedAt ?? date),
    );
  const notes = times
    ? neighborChanges(loadedSlots, times, editedSlot?.id ?? null).map(
        (change) => neighborNote(change, t, texts),
      )
    : [];

  const editNote =
    notes.length > 0 || editedSlot ? (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {notes.length > 0 && <span>{notes.join(" ")}</span>}
        {editedSlot && (
          <Button
            variant="quiet"
            size="sm"
            onPress={() => {
              setEditing(null);
              setToDelete(editedSlot);
            }}
          >
            <Trash2 aria-hidden />
            {t("timeline.deleteSlot")}
          </Button>
        )}
      </span>
    ) : undefined;

  const proposal = editing ? null : newSlotTimes(overlappingSlots, date, now);

  return (
    <div className="pb-2">
      <SlotTable
        slots={slots.map((s) => toTableSlot(s, texts))}
        now={now}
        editing={editing}
        onEdit={(id: Key) => setEditing({ kind: "slot", id })}
        onAddSlot={(gap) => setEditing({ kind: "new", ...gap })}
        onCancel={() => setEditing(null)}
        onSave={save}
        onDraftChange={(next) => {
          if (editing) setDraft({ editing, draft: next });
        }}
        canRun={(start) => mayRun(loadedSlots, editedSlot, start, now)}
        editNote={editNote}
        showGaps={!isFiltered}
        projects={projects}
        tasks={tasks}
        onCreateTask={createTask}
        onCreateProject={createProject}
        lastProjectId={lastProjectId}
        labels={slotTableLabels(t)}
      />
      {deleteFailed && (
        <p role="alert" className="text-destructive text-caption px-2 pt-1.5">
          {t("timeline.deleteFailed")}
        </p>
      )}
      {proposal && (
        <Button
          variant="quiet"
          size="sm"
          className="mt-1"
          onPress={() => setEditing({ kind: "new", ...proposal })}
        >
          <Plus aria-hidden />
          {t("timeline.slotTable.addSlot")}
        </Button>
      )}
      <CoveredDialog
        covered={covered}
        onClose={() => setCovered(null)}
        texts={texts}
      />
      <Modal
        isDismissable
        isOpen={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
      >
        {toDelete && (
          <AlertDialog
            variant="destructive"
            title={t("timeline.deleteTitle")}
            actionLabel={t("timeline.deleteAction")}
            cancelLabel={t("timeline.slotTable.cancel")}
            onAction={() => void deleteSlot(toDelete)}
          >
            {t("timeline.deleteText", {
              from: fmt(toDelete.startedAt),
              to: toDelete.endedAt ? fmt(toDelete.endedAt) : t("timeline.now"),
              task: slotTitle(toDelete, texts),
            })}
          </AlertDialog>
        )}
      </Modal>
    </div>
  );
}
