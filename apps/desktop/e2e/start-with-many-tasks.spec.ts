import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { answeredAtLoad, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import { SEED_DATABASE, type SeedTaskInput } from "./seed-tasks.js";

const TASKS = 5000;
const LEFT_ON = 40;
const FIRST = "Rate limiting on the public API";
const SECOND = "Fix the double charge on billing webhooks";

function tasksLeftOn(): SeedTaskInput[] {
  return mockupTasks(TASKS).map((task, index) =>
    index < LEFT_ON ? { ...task, state: "on" } : task,
  );
}

function countIn(userData: string, query: string): number {
  const database = new DatabaseSync(join(userData, SEED_DATABASE), {
    readOnly: true,
  });
  try {
    return Number(database.prepare(query).get()?.count);
  } finally {
    database.close();
  }
}

function turnedOn(userData: string): number {
  return countIn(
    userData,
    "select count(*) as count from task where state = 'on'",
  );
}

function recorded(userData: string): number {
  return countIn(
    userData,
    "select count(*) as count from task_activity where sessions > 0 and deleted_at is null",
  );
}

function taskRow(page: Page, title: string): Locator {
  return page.getByRole("tree", { name: "Tasks" }).getByRole("treeitem", {
    level: 1,
    name: new RegExp(`^${title}(,|$)`, "u"),
  });
}

function forgetActivitiesAndRefuseOne(userData: string, title: string): void {
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const refused = String(
      database.prepare("select id from task where title = ?").get(title)?.id,
    );
    database.exec("delete from task_activity");
    database.exec(
      `create trigger refuse_one before insert on task_activity when new.id = '${refused}' begin select raise(abort, 'refused'); end`,
    );
  } finally {
    database.close();
  }
}

test("with 5000 tasks, some left on, the app opens with every task off, keeps answering, and ends on the same activity after a quit during the first start", async () => {
  test.setTimeout(180_000);
  const userData = test.info().outputPath("user-data");

  await withApp(
    userData,
    async (app) => {
      const page = await watchHostCalls(app);
      await expect
        .poll(() => answeredAtLoad(page, ["preference.get", "task.list"]))
        .toBe(true);
      await expect(taskRow(page, FIRST)).toHaveAttribute("data-off", "true");
      expect(turnedOn(userData)).toBe(0);
    },
    { seed: tasksLeftOn() },
  );
  const beforeTheQuit = recorded(userData);
  test.info().annotations.push({
    type: "recorded before the quit",
    description: `${String(beforeTheQuit)} of ${String(TASKS * 2)}`,
  });

  await withApp(userData, async (app) => {
    const page = await watchHostCalls(app);
    await expect.poll(() => recorded(userData)).toBe(TASKS * 2);

    await taskRow(page, SECOND).click();
    const view = page.getByRole("main", { name: "Task" });
    await view.getByRole("button", { name: "Turn on", exact: true }).click();

    await expect(
      view.getByRole("button", { name: "Turn off", exact: true }),
    ).toBeVisible();
    await expect(taskRow(page, SECOND)).not.toHaveAttribute("data-off");
    expect(turnedOn(userData)).toBe(1);
  });

  forgetActivitiesAndRefuseOne(userData, FIRST);
  await withApp(userData, async (app) => {
    const page = await watchHostCalls(app);
    await expect(taskRow(page, SECOND)).toHaveAttribute("data-off", "true");
    await expect.poll(() => recorded(userData)).toBe(TASKS * 2 - 1);
  });
});
