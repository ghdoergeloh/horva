/**
 * Shows what migration 0006 (no overlapping slots) changes in a database,
 * without changing anything:
 *
 *   pnpm -F @horva/db check-slots [<database>]
 *
 * The database is a `postgres://` URL, a `file://` URL or the path of a
 * PGlite folder; without it, `DATABASE_URL` from `.env`. Close the Horva
 * app first: a PGlite folder can be open in one process only.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { RepairedSlot } from "../src/slot-repair.js";
import { createDatabase, isPgliteUrl, shownUrl } from "../src/client.js";
import { toDatabaseUrl } from "../src/copy-command.js";
import { previewSlotRepair } from "../src/slot-repair.js";

const [arg] = process.argv.slice(2).filter((a) => a !== "--");
// pnpm runs the script in packages/db; INIT_CWD is where it was called.
// oxlint-disable-next-line turbo/no-undeclared-env-vars
const base = process.env["INIT_CWD"] ?? process.cwd();
const input = arg ?? process.env["DATABASE_URL"];
if (!input) {
  console.error("Usage: pnpm -F @horva/db check-slots <database>");
  console.error("The database is a postgres:// URL or a PGlite folder.");
  process.exit(2);
}
const url = toDatabaseUrl(input, base);
// Opening a folder without a database would create an empty one there.
if (isPgliteUrl(url) && !existsSync(join(fileURLToPath(url), "PG_VERSION"))) {
  console.error(`There is no database in ${fileURLToPath(url)}.`);
  process.exit(2);
}

const time = (date: Date) =>
  date.toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
const describe = (s: RepairedSlot) =>
  `#${String(s.id)}  ${time(s.startedAt)} – ${s.endedAt ? time(s.endedAt) : "running"}  ${s.task ?? "(no task)"}`;

/** The minutes a shortened slot loses; a running slot loses its rest. */
const lost = (s: RepairedSlot, endedAt: Date) =>
  s.endedAt
    ? ` (${String(Math.round((s.endedAt.getTime() - endedAt.getTime()) / 60_000))} min less)`
    : " (stops running)";

const connection = createDatabase(url, { maxConnections: 1 });
try {
  const report = await previewSlotRepair(connection.db);
  console.log(`Database: ${shownUrl(url)}`);
  if (report.alreadyApplied) {
    console.log("Migration 0006 has already run. Slots cannot overlap.");
  } else if (report.deleted.length === 0 && report.shortened.length === 0) {
    console.log("No slot overlaps. Migration 0006 changes nothing.");
  } else {
    console.log("Migration 0006 will change these slots:");
    if (report.deleted.length > 0) {
      console.log("\nDeleted (copies, or no time left):");
      for (const s of report.deleted) console.log(`  ${describe(s)}`);
    }
    if (report.shortened.length > 0) {
      console.log("\nEnd earlier, where the next slot starts:");
      for (const { slot, endedAt } of report.shortened)
        console.log(
          `  ${describe(slot)}  →  ends ${time(endedAt)}${lost(slot, endedAt)}`,
        );
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.close();
}
