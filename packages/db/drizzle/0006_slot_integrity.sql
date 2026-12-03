-- Repair slots from before the rules below, so the constraints can be
-- added. `pnpm -F @horva/db check-slots` shows what this changes.
-- 1. Slots without a positive length.
DELETE FROM "slot" WHERE "ended_at" IS NOT NULL AND "ended_at" <= "started_at";--> statement-breakpoint
-- 2. Exact copies (same start, end and task): the oldest row stays.
DELETE FROM "slot" AS "copy" USING "slot" AS "original"
WHERE "original"."id" < "copy"."id"
  AND "original"."started_at" = "copy"."started_at"
  AND "original"."ended_at" IS NOT DISTINCT FROM "copy"."ended_at"
  AND "original"."task_id" IS NOT DISTINCT FROM "copy"."task_id";--> statement-breakpoint
-- 3. A slot that overlaps the next one ends where the next one starts.
UPDATE "slot" SET "ended_at" = "next"."started_at"
FROM (
  SELECT "id", lead("started_at") OVER (ORDER BY "started_at", "id") AS "started_at"
  FROM "slot"
) AS "next"
WHERE "slot"."id" = "next"."id"
  AND "next"."started_at" IS NOT NULL
  AND ("slot"."ended_at" IS NULL OR "slot"."ended_at" > "next"."started_at");--> statement-breakpoint
-- 4. Slots that step 3 left without length.
DELETE FROM "slot" WHERE "ended_at" IS NOT NULL AND "ended_at" <= "started_at";--> statement-breakpoint
ALTER TABLE "slot" ADD CONSTRAINT "slot_end_after_start" CHECK ("slot"."ended_at" IS NULL OR "slot"."ended_at" > "slot"."started_at");--> statement-breakpoint
-- No two slots share a moment, and at most one slot runs (a running slot
-- reaches to infinity). Deferred, so a transaction may move several slots
-- in any order.
ALTER TABLE "slot" ADD CONSTRAINT "slot_no_overlap" EXCLUDE USING gist (tsrange("started_at", "ended_at", '[)') WITH &&) DEFERRABLE INITIALLY DEFERRED;
