import { expect, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { pdfOf, writeTaskFile } from "./drawn-files.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { drawnReader, taskDocumentRow } from "./reader-screen.js";

test.afterEach(() => {
  cleanCreatedTasks();
});

test("draws each page of a PDF of the task folder in the reader, without the network", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskFolder } = await createTask(app, page, "Read a spec");
      const requests: string[] = [];
      page.context().on("request", (request) => {
        requests.push(request.url());
      });
      writeTaskFile(taskFolder, "spec.pdf", pdfOf(3));

      await taskDocumentRow(page, "spec.pdf").getByRole("link").click();
      const spec = drawnReader(page, "spec.pdf");
      const first = spec.getByRole("img", { name: "Page 1 of 3" });
      await expect(first).toBeVisible();
      await expect(spec.getByRole("img", { name: "Page 3 of 3" })).toHaveCount(
        1,
      );
      await expect
        .poll(() =>
          first
            .locator("canvas")
            .evaluate((canvas: HTMLCanvasElement) => canvas.width),
        )
        .toBeGreaterThan(0);
      expect(requests.filter((url) => url.startsWith("http"))).toEqual([]);
    },
    { env: fakeClaude() },
  );
});
