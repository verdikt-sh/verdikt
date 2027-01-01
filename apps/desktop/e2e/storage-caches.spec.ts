import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { type ElectronApplication, expect, test } from "@playwright/test";

import { withApp } from "./launch-app.js";

const CACHED_BYTES = 2_000_000;

let server: Server;

test.beforeEach(async () => {
  server = createServer((_request, response) => {
    response.setHeader("cache-control", "max-age=3600");
    response.end("x".repeat(CACHED_BYTES));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
});

test.afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function cacheOne(app: ElectronApplication): Promise<void> {
  const { port } = server.address() as AddressInfo;
  await app.evaluate(
    async ({ session }, url) => {
      const response = await session.defaultSession.fetch(url);
      await response.arrayBuffer();
    },
    `http://127.0.0.1:${String(port)}/file`,
  );
}

function cachedBytes(app: ElectronApplication): Promise<number> {
  return app.evaluate(({ session }) => session.defaultSession.getCacheSize());
}

test("Clear in Settings > Storage clears the caches of the pages while the app runs", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await cacheOne(app);
    await expect
      .poll(() => cachedBytes(app))
      .toBeGreaterThanOrEqual(CACHED_BYTES);

    await page.goto("verdikt-app://app/settings/storage");
    await page.getByRole("button", { name: "Clear the caches" }).click();

    await expect.poll(() => cachedBytes(app)).toBeLessThan(CACHED_BYTES / 10);
    await page.goto("verdikt-app://app/settings/storage/browse?kind=caches");
    await expect(page.getByText("In use while the app runs")).toBeVisible();
    await expect(page.getByText("Files of the pages")).toHaveCount(0);
  });
});
