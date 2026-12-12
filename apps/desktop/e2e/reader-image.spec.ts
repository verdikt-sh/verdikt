import { realpathSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { pngOf, writeTaskFile } from "./drawn-files.js";
import { installFakeOpen } from "./fake-open.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  drawnReader,
  openAddFile,
  taskDocumentRow,
  taskPanel,
} from "./reader-screen.js";

test.afterEach(() => {
  cleanCreatedTasks();
});

test("lists an image of the task folder, draws it in the reader, zooms it, and opens an other file in the default app", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskFolder } = await createTask(app, page, "Look at a shot");
      writeTaskFile(taskFolder, "shot.png", pngOf(40, 30));
      writeTaskFile(taskFolder, "build.bin", Buffer.from([0, 1, 2, 255]));

      await taskDocumentRow(page, "shot.png").getByRole("link").click();
      const shot = drawnReader(page, "shot.png").getByRole("img", {
        name: "shot.png",
      });
      await expect(shot).toBeVisible();
      await expect
        .poll(() =>
          shot.evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBe(40);

      await drawnReader(page, "shot.png").focus();
      await page.keyboard.press("=");
      await expect
        .poll(() =>
          shot.evaluate((image) => image.style.getPropertyValue("--page-zoom")),
        )
        .not.toBe("1");
      await page.keyboard.press("0");
      await expect
        .poll(() =>
          shot.evaluate((image) => image.style.getPropertyValue("--page-zoom")),
        )
        .toBe("1");

      const popover = await openAddFile(page);
      await popover
        .getByRole("list", { name: "Artifacts" })
        .getByRole("link", { name: /build\.bin/u })
        .click();
      await taskPanel(page)
        .getByRole("button", { name: "Open", exact: true })
        .click();
      await expect.poll(() => fake.calls().length).toBe(1);
      const [opened] = fake.calls();
      expect(realpathSync(opened?.at(-1) ?? "")).toBe(
        realpathSync(join(taskFolder, "build.bin")),
      );
    },
    { env: { ...fakeClaude(), ...fake.env } },
  );
});
