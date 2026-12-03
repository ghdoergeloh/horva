import { oc } from "@orpc/contract";
import { z } from "zod";

export { listProcedures } from "./procedures";
export type { NamedProcedure } from "./procedures";

/** Path under which the API serves the contract (oRPC protocol). */
export const RPC_PATH = "/api/rpc";

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
});

/**
 * A project color as stored: a token name of the design system
 * (`project-1` … `project-18`, `project-none`) or a custom `#rrggbb`. The
 * same rule as `PROJECT_COLOR_PATTERN` in `@horva/core`.
 */
const projectColorSchema = z
  .string()
  .regex(/^(?:project-(?:[1-9]|1[0-8]|none)|#[0-9a-fA-F]{6})$/);

// Lite shapes embedded inside other records.
const projectLiteSchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
});

const labelLiteSchema = z.object({
  id: z.number(),
  name: z.string(),
});

const slotLiteSchema = z.object({
  id: z.number(),
  startedAt: z.date(),
  endedAt: z.date().nullable(),
});

// Full flat records.
const projectSchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
  status: z.enum(["active", "archived", "deleted"]),
  isDefault: z.boolean(),
  mocoProjectId: z.number().nullable(),
  mocoDefaultTaskId: z.number().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
});

const labelSchema = z.object({
  id: z.number(),
  name: z.string(),
  createdAt: z.date(),
});

const taskFlatSchema = z.object({
  id: z.number(),
  name: z.string(),
  projectId: z.number(),
  status: z.enum(["open", "done", "archived", "deleted"]),
  taskType: z.enum(["task", "activity"]),
  scheduledAt: z.date().nullable(),
  recurrenceRule: z.string().nullable(),
  notes: z.string().nullable(),
  links: z.array(z.string()),
  priority: z.number().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  doneAt: z.date().nullable(),
  archivedAt: z.date().nullable(),
  deletedAt: z.date().nullable(),
});

// Rich task: flat fields + joined relations the renderer reads.
// `slots` is included on task listings/fetches for totalMinutes calcs, but is
// deliberately NOT on the nested task inside a slot (to avoid N+1-style bloat).
const taskSchema = taskFlatSchema.extend({
  project: projectLiteSchema,
  taskLabels: z.array(z.object({ label: labelLiteSchema })),
  slots: z.array(slotLiteSchema),
});

// Shape of the task embedded inside a slot response.
const taskInSlotSchema = taskFlatSchema.extend({
  project: projectLiteSchema,
  taskLabels: z.array(z.object({ label: labelLiteSchema })),
});

/**
 * A slot change would delete slots that the caller did not confirm, or a
 * new running slot would cover later slots. `slotIds` names them.
 */
const slotConflictErrors = {
  CONFLICT: {
    status: 409,
    data: z.object({ slotIds: z.array(z.number()) }),
  },
};

/** What a change of one slot did to another slot in its way. */
const neighborChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("end"),
    id: z.number(),
    from: z.date().nullable(),
    to: z.date(),
  }),
  z.object({
    kind: z.literal("start"),
    id: z.number(),
    from: z.date(),
    to: z.date(),
  }),
  z.object({ kind: z.literal("delete"), id: z.number() }),
  z.object({
    kind: z.literal("split"),
    id: z.number(),
    endAt: z.date(),
    resumeAt: z.date(),
  }),
]);

// Rich slot: flat fields + (optional) joined task.
const slotFlatSchema = z.object({
  id: z.number(),
  startedAt: z.date(),
  endedAt: z.date().nullable(),
  taskId: z.number().nullable(),
  state: z.enum(["active", "no_task", "task_deleted"]),
  createdAt: z.date(),
});

const slotSchema = slotFlatSchema.extend({
  task: taskInSlotSchema.nullable().optional(),
});

const workPeriodSchema = z.object({
  startedAt: z.date(),
  endedAt: z.date().nullable(),
  minutes: z.number().int().nonnegative(),
  slotCount: z.number().int().positive(),
  projectIds: z.array(z.number().nullable()),
});

const periodSchema = z.enum(["today", "yesterday", "week", "month", "all"]);

const rangeSchema = z.union([
  z.object({ period: periodSchema }),
  z.object({ from: z.date(), to: z.date() }),
]);

const mocoTaskSchema = z.object({
  id: z.number(),
  name: z.string(),
  active: z.boolean(),
  billable: z.boolean(),
});

const mocoProjectSchema = z.object({
  id: z.number(),
  name: z.string(),
  tasks: z.array(mocoTaskSchema),
});

const syncPreviewLineSchema = z.object({
  date: z.string(),
  projectId: z.number().nullable(),
  projectName: z.string(),
  taskId: z.number().nullable(),
  taskName: z.string(),
  seconds: z.number(),
  status: z.enum(["syncable", "skipped"]),
  reason: z
    .enum(["no_task", "project_not_linked", "no_task_mapping"])
    .optional(),
  mocoProjectId: z.number().optional(),
  mocoTaskId: z.number().optional(),
});

const summaryEntrySchema = z.object({
  projectId: z.number().nullable(),
  projectName: z.string(),
  projectColor: z.string(),
  totalMinutes: z.number(),
  tasks: z.array(
    z.object({
      taskId: z.number(),
      taskName: z.string(),
      minutes: z.number(),
    }),
  ),
});

export const contract = oc.router({
  user: oc.router({
    me: oc
      .route({ method: "GET", path: "/user/me" })
      .output(z.object({ user: userSchema.nullable() })),
    hello: oc
      .route({ method: "GET", path: "/user/hello" })
      .output(z.object({ message: z.string() })),
  }),

  slot: oc.router({
    status: oc
      .route({ method: "GET", path: "/slot/status" })
      .output(z.object({ slot: slotSchema.nullable() })),
    list: oc
      .route({ method: "GET", path: "/slots" })
      .input(
        z.object({
          from: z.date(),
          to: z.date(),
          projectId: z.number().optional(),
          tasksOnly: z.boolean().optional(),
        }),
      )
      .output(z.object({ slots: z.array(slotSchema) })),
    start: oc
      .route({ method: "POST", path: "/slot/start" })
      .errors(slotConflictErrors)
      .input(
        z.object({
          taskId: z.number().optional(),
          at: z.date().optional(),
        }),
      )
      .output(
        z.object({
          closedSlot: slotSchema.nullable(),
          newSlot: slotSchema,
        }),
      ),
    stop: oc
      .route({ method: "POST", path: "/slot/stop" })
      .errors(slotConflictErrors)
      .input(z.object({ at: z.date().optional() }))
      .output(
        z.object({
          closedSlot: slotSchema.nullable(),
          newSlot: slotSchema.nullable(),
        }),
      ),
    done: oc
      .route({ method: "POST", path: "/slot/done" })
      .input(z.object({ at: z.date().optional() }))
      .output(z.object({ closedSlot: slotSchema.nullable() })),
    assign: oc
      .route({ method: "POST", path: "/slot/{id}/assign" })
      .input(z.object({ id: z.number(), taskId: z.number() }))
      .output(z.object({ slot: slotSchema })),
    edit: oc
      .route({ method: "PATCH", path: "/slot/{id}" })
      .errors(slotConflictErrors)
      .input(
        z.object({
          id: z.number(),
          startedAt: z.date().optional(),
          endedAt: z.date().nullable().optional(),
          taskId: z.number().nullable().optional(),
          /** Slots the change covers completely; they are deleted. */
          deleteSlotIds: z.array(z.number()).optional(),
        }),
      )
      .output(
        z.object({
          updated: slotSchema,
          neighbors: z.array(neighborChangeSchema),
        }),
      ),
    delete: oc
      .route({ method: "DELETE", path: "/slot/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ ok: z.boolean() })),
    split: oc
      .route({ method: "POST", path: "/slot/{id}/split" })
      .input(z.object({ id: z.number(), at: z.date() }))
      .output(z.object({ first: slotSchema, second: slotSchema })),
    insert: oc
      .route({ method: "POST", path: "/slots/insert" })
      .errors(slotConflictErrors)
      .input(
        z.object({
          startedAt: z.date(),
          endedAt: z.date().nullable().optional(),
          taskId: z.number().nullable().optional(),
          /** Slots the change covers completely; they are deleted. */
          deleteSlotIds: z.array(z.number()).optional(),
        }),
      )
      .output(
        z.object({
          inserted: slotSchema,
          neighbors: z.array(neighborChangeSchema),
        }),
      ),
  }),

  task: oc.router({
    list: oc
      .route({ method: "GET", path: "/tasks" })
      .input(
        z.object({
          projectId: z.number().optional(),
          status: z.enum(["open", "done", "archived", "deleted"]).optional(),
          includeStatuses: z
            .array(z.enum(["open", "done", "archived", "deleted"]))
            .optional(),
          includeAll: z.boolean().optional(),
          taskType: z.enum(["task", "activity"]).optional(),
          limit: z.number().optional(),
          offset: z.number().optional(),
        }),
      )
      .output(z.object({ tasks: z.array(taskSchema) })),
    get: oc
      .route({ method: "GET", path: "/tasks/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ task: taskSchema.nullable() })),
    create: oc
      .route({ method: "POST", path: "/tasks" })
      .input(
        z.object({
          name: z.string().min(1),
          projectId: z.number().optional(),
          taskType: z.enum(["task", "activity"]).optional(),
          labelIds: z.array(z.number()).optional(),
          scheduledAt: z.date().optional(),
          recurrenceRule: z.string().optional(),
          notes: z.string().optional(),
          links: z.array(z.string()).optional(),
        }),
      )
      .output(z.object({ task: taskSchema })),
    update: oc
      .route({ method: "PATCH", path: "/tasks/{id}" })
      .input(
        z.object({
          id: z.number(),
          name: z.string().min(1).optional(),
          projectId: z.number().optional(),
          taskType: z.enum(["task", "activity"]).optional(),
          addLabelIds: z.array(z.number()).optional(),
          removeLabelIds: z.array(z.number()).optional(),
          scheduledAt: z.date().nullable().optional(),
          recurrenceRule: z.string().nullable().optional(),
          notes: z.string().nullable().optional(),
          addLinks: z.array(z.string()).optional(),
          removeLinks: z.array(z.string()).optional(),
        }),
      )
      .output(z.object({ task: taskSchema })),
    done: oc
      .route({ method: "POST", path: "/tasks/{id}/done" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ task: taskSchema })),
    reopen: oc
      .route({ method: "POST", path: "/tasks/{id}/reopen" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ task: taskSchema })),
    archive: oc
      .route({ method: "POST", path: "/tasks/{id}/archive" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ task: taskSchema })),
    delete: oc
      .route({ method: "DELETE", path: "/tasks/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ affectedSlots: z.number() })),
    plan: oc
      .route({ method: "POST", path: "/tasks/{id}/plan" })
      .input(
        z.object({
          id: z.number(),
          date: z.date().nullable(),
        }),
      )
      .output(z.object({ task: taskSchema })),
    reorder: oc
      .route({ method: "POST", path: "/tasks/reorder" })
      .input(z.object({ orderedIds: z.array(z.number()) }))
      .output(z.object({ ok: z.boolean() })),
  }),

  project: oc.router({
    list: oc
      .route({ method: "GET", path: "/projects" })
      .input(z.object({ includeArchived: z.boolean().optional() }))
      .output(z.object({ projects: z.array(projectSchema) })),
    get: oc
      .route({ method: "GET", path: "/projects/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ project: projectSchema.nullable() })),
    create: oc
      .route({ method: "POST", path: "/projects" })
      .input(
        z.object({
          name: z.string().min(1),
          // Without a color, the project gets the least used of the first eight.
          color: projectColorSchema.optional(),
        }),
      )
      .output(z.object({ project: projectSchema })),
    update: oc
      .route({ method: "PATCH", path: "/projects/{id}" })
      .input(
        z.object({
          id: z.number(),
          name: z.string().min(1).optional(),
          color: projectColorSchema.optional(),
        }),
      )
      .output(z.object({ project: projectSchema })),
    archive: oc
      .route({ method: "POST", path: "/projects/{id}/archive" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ project: projectSchema })),
    delete: oc
      .route({ method: "DELETE", path: "/projects/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ ok: z.boolean() })),
  }),

  label: oc.router({
    list: oc
      .route({ method: "GET", path: "/labels" })
      .output(z.object({ labels: z.array(labelSchema) })),
    create: oc
      .route({ method: "POST", path: "/labels" })
      .input(z.object({ name: z.string().min(1) }))
      .output(z.object({ label: labelSchema })),
    delete: oc
      .route({ method: "DELETE", path: "/labels/{id}" })
      .input(z.object({ id: z.number() }))
      .output(z.object({ affectedTasks: z.number() })),
  }),

  log: oc.router({
    entries: oc
      .route({ method: "GET", path: "/log" })
      .input(rangeSchema.optional())
      .output(z.object({ slots: z.array(slotSchema) })),
    summary: oc
      .route({ method: "GET", path: "/log/summary" })
      .input(rangeSchema.optional())
      .output(z.object({ summary: z.array(summaryEntrySchema) })),
    /** Slots that follow each other merged into periods without a break. */
    workPeriods: oc
      .route({ method: "GET", path: "/log/work-periods" })
      .input(
        z
          .object({ from: z.date(), to: z.date() })
          .refine((range) => range.from <= range.to, {
            message: "from must not be after to",
          }),
      )
      .output(z.object({ periods: z.array(workPeriodSchema) })),
  }),

  moco: oc.router({
    config: oc.router({
      get: oc.route({ method: "GET", path: "/moco/config" }).output(
        z.object({
          configured: z.boolean(),
          subdomain: z.string().nullable(),
        }),
      ),
      set: oc
        .route({ method: "POST", path: "/moco/config" })
        .input(
          z.object({
            apiKey: z.string().min(1),
            subdomain: z.string().min(1),
          }),
        )
        .output(z.object({ ok: z.boolean() })),
    }),
    remoteProjects: oc
      .route({ method: "GET", path: "/moco/remote-projects" })
      .output(z.object({ projects: z.array(mocoProjectSchema) })),
    link: oc.router({
      set: oc
        .route({ method: "POST", path: "/moco/link" })
        .input(
          z.object({
            projectId: z.number(),
            mocoProjectId: z.number().nullable(),
            mocoDefaultTaskId: z.number().nullable(),
          }),
        )
        .output(z.object({ ok: z.boolean() })),
    }),
    taskMapping: oc.router({
      get: oc
        .route({ method: "GET", path: "/moco/task-mapping/{taskId}" })
        .input(z.object({ taskId: z.number() }))
        .output(z.object({ mocoTaskId: z.number().nullable() })),
      set: oc
        .route({ method: "POST", path: "/moco/task-mapping" })
        .input(
          z.object({
            taskId: z.number(),
            mocoTaskId: z.number().nullable(),
          }),
        )
        .output(z.object({ ok: z.boolean() })),
    }),
    preview: oc
      .route({ method: "GET", path: "/moco/preview" })
      .input(z.object({ from: z.date(), to: z.date() }))
      .output(z.object({ lines: z.array(syncPreviewLineSchema) })),
    sync: oc
      .route({ method: "POST", path: "/moco/sync" })
      .input(
        z.object({
          from: z.date(),
          to: z.date(),
          // Optional allow-list of preview rows to transfer, identified by
          // their (date, taskId) aggregation key. When omitted, all syncable
          // rows in the range are transferred (backwards compatible).
          select: z
            .array(z.object({ date: z.string(), taskId: z.number() }))
            .optional(),
        }),
      )
      .output(
        z.object({
          created: z.number(),
          failed: z.array(
            z.object({
              line: syncPreviewLineSchema,
              error: z.string(),
            }),
          ),
        }),
      ),
  }),
});

export type Contract = typeof contract;
