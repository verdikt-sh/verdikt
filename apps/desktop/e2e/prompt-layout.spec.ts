import { expect, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import { mockupTaskId, mockupTasks } from "./mockup-tasks.js";
import { fakeClaude, heading, openNewTask, prompt } from "./new-task-screen.js";
import { APP_URL } from "./server-screen.js";

const MOCKUP_TASKS = mockupTasks(3);
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const LONG_PROMPT = Array.from(
  { length: 80 },
  (_, line) => `Line ${String(line + 1)} of a long prompt pasted in.`,
).join("\n");
const CENTRE_TOLERANCE = 40;

type Layout = {
  offCentre: number;
  pageScrolls: boolean;
  promptScrolls: boolean;
};

function layoutOf(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const group = document.querySelector("[data-variant=prompt]");
    const top = group?.parentElement?.querySelector("h1") ?? null;
    const field = document.querySelector("textarea");
    let scroller = top?.parentElement ?? null;
    while (
      scroller !== null &&
      getComputedStyle(scroller).overflowY !== "auto"
    ) {
      scroller = scroller.parentElement;
    }
    if (top === null || group === null || field === null || scroller === null) {
      throw new Error("The heading, the prompt or the page is not on screen.");
    }
    const view = scroller.getBoundingClientRect();
    const block = {
      top: top.getBoundingClientRect().top,
      bottom: group.getBoundingClientRect().bottom,
    };
    return {
      offCentre: Math.abs(
        (block.top + block.bottom) / 2 - (view.top + view.bottom) / 2,
      ),
      pageScrolls: scroller.scrollHeight > scroller.clientHeight,
      promptScrolls: field.scrollHeight > field.clientHeight,
    };
  });
}

function mirrorFollowsPrompt(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const field = document.querySelector("textarea");
    const mirror = document.querySelector("[data-slot=prompt-field-mirror]");
    return (
      field !== null &&
      mirror !== null &&
      field.scrollTop > 0 &&
      Math.abs(mirror.scrollTop - field.scrollTop) <= 1
    );
  });
}

async function expectCentredAndCapped(page: Page): Promise<void> {
  expect((await layoutOf(page)).offCentre).toBeLessThan(CENTRE_TOLERANCE);

  await prompt(page).fill(LONG_PROMPT);
  await prompt(page).press("ControlOrMeta+End");

  await expect
    .poll(async () => layoutOf(page))
    .toMatchObject({ pageScrolls: false, promptScrolls: true });
  await expect(page.getByRole("button", { name: /^Launch/u })).toBeInViewport();
  await expect.poll(async () => mirrorFollowsPrompt(page)).toBe(true);
}

test("New task and New session centre the title and the prompt, and a long prompt scrolls inside itself while Launch stays in view", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(TASK_VIEW);

      await openNewTask(app, page);
      await expect(heading(page)).toBeVisible();
      await expectCentredAndCapped(page);

      await page.goto(`${APP_URL}tasks/${mockupTaskId(0)}/new-session`);
      await expect(
        page.getByRole("heading", { level: 1, name: "New session" }).first(),
      ).toBeVisible();
      await expectCentredAndCapped(page);
    },
    { env: fakeClaude(), seed: MOCKUP_TASKS },
  );
});
