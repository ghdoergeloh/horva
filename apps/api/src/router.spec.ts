import { RPCHandler } from "@orpc/server/fetch";
import { describe, expect, it } from "vitest";

import type { Session } from "@horva/core";
import type { Database } from "@horva/db/client";
import { contract, listProcedures, RPC_PATH } from "@horva/contract";
import { insertSlot } from "@horva/core";
import { createTestDatabase } from "@horva/db/testing";

import { createRouter, PUBLIC_PROCEDURES } from "./router";

const ada: Session = {
  user: { id: "u1", email: "ada@example.test", name: "Ada" },
};

/** Calls a procedure over the oRPC protocol, like the web app does. */
async function call(path: string[], session: Session | null) {
  const handler = new RPCHandler(
    createRouter({
      db: {} as Database,
      getSession: () => Promise.resolve(session),
    }),
  );
  const request = new Request(`http://localhost${RPC_PATH}/${path.join("/")}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  const { response } = await handler.handle(request, {
    prefix: RPC_PATH,
    context: { headers: request.headers },
  });
  return response;
}

const procedures = listProcedures(contract);
const isPublic = (name: string) =>
  (PUBLIC_PROCEDURES as readonly string[]).includes(name);

describe("authorization of every procedure", () => {
  it("knows every public procedure", () => {
    const names = procedures.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining([...PUBLIC_PROCEDURES]));
  });

  it.each(procedures.filter((p) => !isPublic(p.name)).map((p) => [p.name, p]))(
    "%s answers 401 without a session",
    async (_name, procedure) => {
      expect((await call(procedure.path, null))?.status).toBe(401);
    },
  );

  it.each(procedures.filter((p) => isPublic(p.name)).map((p) => [p.name, p]))(
    "%s lets a caller without a session in",
    async (_name, procedure) => {
      // Without input and database the answer may be 400 or 500; only a
      // 401 would mean the procedure is not public.
      expect((await call(procedure.path, null))?.status).not.toBe(401);
    },
  );
});

describe("user procedures", () => {
  it("greets the signed-in user", async () => {
    const response = await call(["user", "hello"], ada);
    expect(await response?.json()).toEqual({
      json: { message: "Hello, Ada!" },
    });
  });

  it("returns no user without a session", async () => {
    const response = await call(["user", "me"], null);
    expect(await response?.json()).toEqual({ json: { user: null } });
  });
});

describe("errors of the slot services", () => {
  /** Calls a procedure with a migrated database and dates as oRPC sends them. */
  async function callWithDb(
    db: Database,
    path: string[],
    input: Record<string, unknown>,
  ) {
    const handler = new RPCHandler(
      createRouter({ db, getSession: () => Promise.resolve(ada) }),
    );
    const meta = Object.entries(input)
      .filter(([, value]) => value instanceof Date)
      .map(([key]) => [1, key]);
    const json = Object.fromEntries(
      Object.entries(input).map(([key, value]) => [
        key,
        value instanceof Date ? value.toISOString() : value,
      ]),
    );
    const request = new Request(
      `http://localhost${RPC_PATH}/${path.join("/")}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json, meta }),
      },
    );
    const { response } = await handler.handle(request, {
      prefix: RPC_PATH,
      context: { headers: request.headers },
    });
    return response;
  }

  // The tests below wait up to 30 s: the first test database of a file
  // runs all migrations.
  const nine = new Date("2026-06-01T09:00:00.000Z");
  const ten = new Date("2026-06-01T10:00:00.000Z");

  it("answers 409 with the slots a change would delete", async () => {
    const database = await createTestDatabase();
    try {
      const { inserted } = await insertSlot(database.db, nine, ten);
      const response = await callWithDb(database.db, ["slot", "insert"], {
        startedAt: nine,
        endedAt: ten,
      });
      expect(response?.status).toBe(409);
      const body = (await response?.json()) as {
        json: { code: string; data: { slotIds: number[] } };
      };
      expect(body.json.code).toBe("CONFLICT");
      expect(body.json.data.slotIds).toEqual([inserted.id]);
    } finally {
      await database.close();
    }
  }, 30_000);

  it("answers 400 for an end before the start", async () => {
    const database = await createTestDatabase();
    try {
      const response = await callWithDb(database.db, ["slot", "insert"], {
        startedAt: ten,
        endedAt: nine,
      });
      expect(response?.status).toBe(400);
    } finally {
      await database.close();
    }
  }, 30_000);
});
