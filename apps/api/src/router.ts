import { implement, ORPCError } from "@orpc/server";

import type { Session } from "@horva/core";
import type { Database } from "@horva/db/client";
import { contract } from "@horva/contract";
import { handlers } from "@horva/core";

import { toApiError } from "./api-errors";

export interface RouterDeps {
  db: Database;
  /** The session of a request, or null without a valid login. */
  getSession: (headers: Headers) => Promise<Session | null>;
}

/**
 * Procedures anyone may call without a login, as `router.procedure`.
 * Every other procedure answers 401 without a session; `router.spec.ts`
 * checks that for the whole contract.
 */
export const PUBLIC_PROCEDURES = ["user.me"] as const;

/** Implements the contract with the core handlers. */
export function createRouter(deps: RouterDeps) {
  const base = implement(contract).$context<{ headers: Headers }>();

  const withSession = base.middleware(async ({ context, next }) =>
    next({ context: { session: await deps.getSession(context.headers) } }),
  );
  const authed = base
    .use(withSession)
    .use(({ context, next }) => {
      if (!context.session) throw new ORPCError("UNAUTHORIZED");
      return next({ context: { session: context.session } });
    })
    .use(async ({ next }) => {
      try {
        return await next();
      } catch (error) {
        throw toApiError(error);
      }
    });
  const open = base.use(withSession);

  return base.router({
    user: {
      me: open.user.me.handler(({ context }) =>
        handlers.user.me({
          input: undefined,
          context: { db: deps.db, session: context.session },
        }),
      ),
      hello: authed.user.hello.handler(({ context }) =>
        handlers.user.hello({
          input: undefined,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    slot: {
      status: authed.slot.status.handler(({ context }) =>
        handlers.slot.status({
          input: undefined,
          context: { db: deps.db, session: context.session },
        }),
      ),
      list: authed.slot.list.handler(({ input, context }) =>
        handlers.slot.list({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      start: authed.slot.start.handler(({ input, context }) =>
        handlers.slot.start({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      stop: authed.slot.stop.handler(({ input, context }) =>
        handlers.slot.stop({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      done: authed.slot.done.handler(({ input, context }) =>
        handlers.slot.done({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      assign: authed.slot.assign.handler(({ input, context }) =>
        handlers.slot.assign({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      edit: authed.slot.edit.handler(({ input, context }) =>
        handlers.slot.edit({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      delete: authed.slot.delete.handler(({ input, context }) =>
        handlers.slot.delete({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      split: authed.slot.split.handler(({ input, context }) =>
        handlers.slot.split({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      insert: authed.slot.insert.handler(({ input, context }) =>
        handlers.slot.insert({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    task: {
      list: authed.task.list.handler(({ input, context }) =>
        handlers.task.list({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      get: authed.task.get.handler(({ input, context }) =>
        handlers.task.get({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      create: authed.task.create.handler(({ input, context }) =>
        handlers.task.create({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      update: authed.task.update.handler(({ input, context }) =>
        handlers.task.update({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      done: authed.task.done.handler(({ input, context }) =>
        handlers.task.done({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      reopen: authed.task.reopen.handler(({ input, context }) =>
        handlers.task.reopen({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      archive: authed.task.archive.handler(({ input, context }) =>
        handlers.task.archive({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      delete: authed.task.delete.handler(({ input, context }) =>
        handlers.task.delete({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      plan: authed.task.plan.handler(({ input, context }) =>
        handlers.task.plan({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      reorder: authed.task.reorder.handler(({ input, context }) =>
        handlers.task.reorder({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    project: {
      list: authed.project.list.handler(({ input, context }) =>
        handlers.project.list({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      get: authed.project.get.handler(({ input, context }) =>
        handlers.project.get({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      create: authed.project.create.handler(({ input, context }) =>
        handlers.project.create({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      update: authed.project.update.handler(({ input, context }) =>
        handlers.project.update({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      archive: authed.project.archive.handler(({ input, context }) =>
        handlers.project.archive({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      delete: authed.project.delete.handler(({ input, context }) =>
        handlers.project.delete({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    label: {
      list: authed.label.list.handler(({ context }) =>
        handlers.label.list({
          input: undefined,
          context: { db: deps.db, session: context.session },
        }),
      ),
      create: authed.label.create.handler(({ input, context }) =>
        handlers.label.create({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      delete: authed.label.delete.handler(({ input, context }) =>
        handlers.label.delete({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    log: {
      entries: authed.log.entries.handler(({ input, context }) =>
        handlers.log.entries({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      summary: authed.log.summary.handler(({ input, context }) =>
        handlers.log.summary({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      workPeriods: authed.log.workPeriods.handler(({ input, context }) =>
        handlers.log.workPeriods({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },

    moco: {
      config: {
        get: authed.moco.config.get.handler(({ context }) =>
          handlers.moco.configGet({
            input: undefined,
            context: { db: deps.db, session: context.session },
          }),
        ),
        set: authed.moco.config.set.handler(({ input, context }) =>
          handlers.moco.configSet({
            input,
            context: { db: deps.db, session: context.session },
          }),
        ),
      },
      remoteProjects: authed.moco.remoteProjects.handler(({ context }) =>
        handlers.moco.remoteProjects({
          input: undefined,
          context: { db: deps.db, session: context.session },
        }),
      ),
      link: {
        set: authed.moco.link.set.handler(({ input, context }) =>
          handlers.moco.linkSet({
            input,
            context: { db: deps.db, session: context.session },
          }),
        ),
      },
      taskMapping: {
        get: authed.moco.taskMapping.get.handler(({ input, context }) =>
          handlers.moco.taskMappingGet({
            input,
            context: { db: deps.db, session: context.session },
          }),
        ),
        set: authed.moco.taskMapping.set.handler(({ input, context }) =>
          handlers.moco.taskMappingSet({
            input,
            context: { db: deps.db, session: context.session },
          }),
        ),
      },
      preview: authed.moco.preview.handler(({ input, context }) =>
        handlers.moco.preview({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
      sync: authed.moco.sync.handler(({ input, context }) =>
        handlers.moco.sync({
          input,
          context: { db: deps.db, session: context.session },
        }),
      ),
    },
  });
}
