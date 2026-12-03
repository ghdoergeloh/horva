import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  integer,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// Sequences for integer PKs
export const projectIdSeq = pgSequence("project_id_seq", { startWith: 1 });
export const taskIdSeq = pgSequence("task_id_seq", { startWith: 1 });
export const labelIdSeq = pgSequence("label_id_seq", { startWith: 1 });
export const slotIdSeq = pgSequence("slot_id_seq", { startWith: 1 });

// Enums
export const projectStatusEnum = pgEnum("project_status", [
  "active",
  "archived",
  "deleted",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "open",
  "done",
  "archived",
  "deleted",
]);

export const taskTypeEnum = pgEnum("task_type", ["task", "activity"]);

export const slotStateEnum = pgEnum("slot_state", [
  "active",
  "no_task",
  "task_deleted",
]);

// Tables
export const project = pgTable(
  "project",
  {
    id: integer("id")
      .primaryKey()
      .default(sql`nextval('project_id_seq')`),
    name: text("name").notNull(),
    // A token name such as `project-3`, or a custom `#rrggbb`.
    color: text("color").notNull().default("project-1"),
    status: projectStatusEnum("status").notNull().default("active"),
    isDefault: boolean("is_default").notNull().default(false),
    // Moco integration: linked Moco project + its default activity ("Leistung").
    mocoProjectId: integer("moco_project_id"),
    mocoDefaultTaskId: integer("moco_default_task_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: timestamp("deleted_at"),
  },
  (table) => [
    // The same rule as PROJECT_COLOR_PATTERN in @horva/core.
    check(
      "project_color_check",
      sql`${table.color} ~ '^(project-([1-9]|1[0-8]|none)|#[0-9a-fA-F]{6})$'`,
    ),
  ],
);

export const task = pgTable("task", {
  id: integer("id")
    .primaryKey()
    .default(sql`nextval('task_id_seq')`),
  name: text("name").notNull(),
  projectId: integer("project_id")
    .notNull()
    .references(() => project.id),
  status: taskStatusEnum("status").notNull().default("open"),
  taskType: taskTypeEnum("task_type").notNull().default("task"),
  scheduledAt: timestamp("scheduled_at"),
  recurrenceRule: text("recurrence_rule"),
  priority: doublePrecision("priority"),
  notes: text("notes"),
  links: text("links")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  doneAt: timestamp("done_at"),
  archivedAt: timestamp("archived_at"),
  deletedAt: timestamp("deleted_at"),
});

export const label = pgTable("label", {
  id: integer("id")
    .primaryKey()
    .default(sql`nextval('label_id_seq')`),
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const taskLabel = pgTable(
  "task_label",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    labelId: integer("label_id")
      .notNull()
      .references(() => label.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] })],
);

// Per-task override mapping a Horva task to a specific Moco activity
// ("Leistung"). When absent, the project's mocoDefaultTaskId is used.
export const taskMocoMapping = pgTable("task_moco_mapping", {
  taskId: integer("task_id")
    .primaryKey()
    .references(() => task.id, { onDelete: "cascade" }),
  mocoTaskId: integer("moco_task_id").notNull(),
});

export const slot = pgTable(
  "slot",
  {
    id: integer("id")
      .primaryKey()
      .default(sql`nextval('slot_id_seq')`),
    startedAt: timestamp("started_at").notNull(),
    endedAt: timestamp("ended_at"),
    taskId: integer("task_id").references(() => task.id, {
      onDelete: "set null",
    }),
    state: slotStateEnum("state").notNull().default("active"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "slot_end_after_start",
      sql`${table.endedAt} IS NULL OR ${table.endedAt} > ${table.startedAt}`,
    ),
    // Migration 0006 also adds the exclusion constraint "slot_no_overlap":
    // no two slots overlap (half-open ranges), and at most one slot runs.
    // Drizzle cannot describe exclusion constraints.
  ],
);

// Relations
export const projectRelations = relations(project, ({ many }) => ({
  tasks: many(task),
}));

export const taskRelations = relations(task, ({ one, many }) => ({
  project: one(project, {
    fields: [task.projectId],
    references: [project.id],
  }),
  taskLabels: many(taskLabel),
  slots: many(slot),
  mocoMapping: one(taskMocoMapping, {
    fields: [task.id],
    references: [taskMocoMapping.taskId],
  }),
}));

export const taskMocoMappingRelations = relations(
  taskMocoMapping,
  ({ one }) => ({
    task: one(task, {
      fields: [taskMocoMapping.taskId],
      references: [task.id],
    }),
  }),
);

export const labelRelations = relations(label, ({ many }) => ({
  taskLabels: many(taskLabel),
}));

export const taskLabelRelations = relations(taskLabel, ({ one }) => ({
  task: one(task, {
    fields: [taskLabel.taskId],
    references: [task.id],
  }),
  label: one(label, {
    fields: [taskLabel.labelId],
    references: [label.id],
  }),
}));

export const slotRelations = relations(slot, ({ one }) => ({
  task: one(task, {
    fields: [slot.taskId],
    references: [task.id],
  }),
}));
