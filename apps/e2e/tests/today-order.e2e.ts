import type { Locator } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { rpc, signUp } from "../src/api";

// "Jetzt fällig" (due now) on Today keeps the order of the task list and
// can be sorted by drag and drop; the new order shows in the task list, too.

/** Projects and tasks of the current test; deleted after it. */
const projects: number[] = [];
const tasks: number[] = [];

test.afterEach(async ({ page }) => {
  for (const id of tasks.splice(0)) await rpc(page, "task/delete", { id });
  for (const id of projects.splice(0))
    await rpc(page, "project/delete", { id });
});

const names = ["First", "Second", "Third"];

/**
 * The names of this test's task cards inside `scope`, top to bottom. Cards
 * of other tests are left out.
 */
async function cardNames(scope: Locator) {
  const cards = await scope.getByRole("group").all();
  const labels = await Promise.all(
    cards.map((card) => card.getAttribute("aria-label")),
  );
  return labels.filter((label) => label !== null && names.includes(label));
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
  projects.push(project.id);
  // Today at midnight in the time zone of the browser: due now, no time.
  const today = await page.evaluate(() => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date.toISOString();
  });
  const ids: number[] = [];
  for (const name of names) {
    const { task } = await rpc<{ task: { id: number } }>(
      page,
      "task/create",
      { name, projectId: project.id, scheduledAt: today },
      [[1, "scheduledAt"]],
    );
    ids.push(task.id);
    tasks.push(task.id);
  }
  await rpc(page, "task/reorder", { orderedIds: ids });

  // The task list loads first, so the app holds its old order in the cache.
  const taskList = page.getByRole("main");
  await page.goto("/tasks");
  await expect
    .poll(() => cardNames(taskList))
    .toEqual(["First", "Second", "Third"]);

  await page.getByRole("link", { name: "Heute", exact: true }).click();
  const dueNow = page.getByRole("region", { name: /Jetzt fällig/ });
  await expect
    .poll(() => cardNames(dueNow))
    .toEqual(["First", "Second", "Third"]);

  // Keyboard drag: Space picks the task up, an arrow moves it, Space drops.
  // The handle sits next to the card, in the row of `SortableTask`.
  const handle = dueNow
    .getByRole("group", { name: "First" })
    .locator("xpath=../..")
    .getByRole("button", { name: "Ziehen zum Neuordnen" });
  await handle.focus();
  // dnd-kit announces each step by task id; the next key waits for it.
  const [first, second] = ids.map(String);
  const announcement = page.locator("[aria-live]");
  await page.keyboard.press("Space");
  await expect(announcement).toContainText(new RegExp(`item ${first}\\b`));
  // dnd-kit measures the rows after the pick-up; an arrow before that does
  // nothing. Press again only when the task still sits on its own place.
  await expect(async () => {
    if ((await announcement.textContent())?.includes(`area ${first}.`))
      await page.keyboard.press("ArrowDown");
    await expect(announcement).toContainText(`droppable area ${second}.`, {
      timeout: 500,
    });
  }).toPass({ intervals: [500] });
  await page.keyboard.press("Space");
  await expect
    .poll(() => cardNames(dueNow))
    .toEqual(["Second", "First", "Third"]);

  // The task list shows the new order without a reload.
  await page.getByRole("link", { name: "Aufgaben", exact: true }).click();
  await expect
    .poll(() => cardNames(taskList))
    .toEqual(["Second", "First", "Third"]);

  // Saved: the order stays after a reload.
  await page.reload();
  await expect
    .poll(() => cardNames(taskList))
    .toEqual(["Second", "First", "Third"]);
});
