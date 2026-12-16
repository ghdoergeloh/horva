import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { signUp } from "../src/api";
import { WEB_URL } from "../src/env";

// "Jetzt fällig" (due now) on Today keeps the order of the task list and
// can be sorted by drag and drop; the new order shows in the task list, too.

/** Calls a procedure of the API with the session of the page. */
async function rpc<T>(
  page: Page,
  path: string,
  input: unknown,
  /** oRPC types of the input fields, e.g. `[[1, "scheduledAt"]]` for a date. */
  meta?: [number, string][],
): Promise<T> {
  const response = await page.request.post(`/api/rpc/${path}`, {
    data: meta ? { json: input, meta } : { json: input },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { json: T }).json;
}

/** The names of the task cards inside `scope`, top to bottom. */
async function cardNames(scope: Locator) {
  const cards = await scope.getByRole("group").all();
  return Promise.all(cards.map((card) => card.getAttribute("aria-label")));
}

test("tasks due now can be sorted, and the task list keeps that order", async ({
  page,
}) => {
  await signUp(page);
  const { project } = await rpc<{ project: { id: number } }>(
    page,
    "project/create",
    { name: "Sorting", color: "project-3" },
  );
  // Today at midnight in the time zone of the browser: due now, no time.
  const today = await page.evaluate(() => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date.toISOString();
  });
  const ids: number[] = [];
  for (const name of ["First", "Second", "Third"]) {
    const { task } = await rpc<{ task: { id: number } }>(
      page,
      "task/create",
      { name, projectId: project.id, scheduledAt: today },
      [[1, "scheduledAt"]],
    );
    ids.push(task.id);
  }
  await rpc(page, "task/reorder", { orderedIds: ids });

  await page.goto("/");
  const dueNow = page.getByRole("region", { name: /Jetzt fällig/ });
  await expect
    .poll(() => cardNames(dueNow))
    .toEqual(["First", "Second", "Third"]);

  // Keyboard drag: Space picks the task up, an arrow moves it, Space drops.
  const handle = dueNow
    .getByRole("button", { name: "Ziehen zum Neuordnen" })
    .first();
  await handle.focus();
  // dnd-kit announces each step by task id; the next key waits for it.
  const [first, second] = ids.map(String);
  const announcement = page.locator("[aria-live]");
  await page.keyboard.press("Space");
  await expect(announcement).toContainText(new RegExp(`item ${first}\\b`));
  await page.keyboard.press("ArrowDown");
  await expect(announcement).toContainText(`droppable area ${second}.`);
  await page.keyboard.press("Space");
  await expect
    .poll(() => cardNames(dueNow))
    .toEqual(["Second", "First", "Third"]);

  // Saved: the order stays after a reload and shows in the task list.
  await page.reload();
  await expect
    .poll(() => cardNames(dueNow))
    .toEqual(["Second", "First", "Third"]);
  await page.goto("/tasks");
  await expect
    .poll(() => cardNames(page.getByRole("main")))
    .toEqual(["Second", "First", "Third"]);

  for (const id of ids) await rpc(page, "task/delete", { id });
  await rpc(page, "project/delete", { id: project.id });
});
