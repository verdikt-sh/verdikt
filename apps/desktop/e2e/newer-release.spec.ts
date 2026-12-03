import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { type ElectronApplication, expect, test } from "@playwright/test";
import { HOST_ENV } from "@repo/host/host-protocol";

import { answeredAtLoad, watchHostCalls } from "./host-calls.js";
import { appDir, withApp } from "./launch-app.js";

const RELEASE_PAGE = "https://github.com/verdikt-sh/verdikt/releases/tag/v";
const LATEST_PATH = "/repos/verdikt-sh/verdikt/releases/latest";

type ReleasesApi = {
  url: string;
  asked: () => number;
  close: () => Promise<void>;
};

async function serveLatestRelease(version: string): Promise<ReleasesApi> {
  let asked = 0;
  const server: Server = createServer((request, response) => {
    if (request.url !== LATEST_PATH) {
      response.writeHead(404).end();
      return;
    }
    asked += 1;
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        tag_name: `v${version}`,
        html_url: `${RELEASE_PAGE}${version}`,
        assets: [
          { name: `Verdikt-${version}-arm64.dmg` },
          { name: `Verdikt-${version}-x64.dmg` },
          { name: `Verdikt-${version}-arm64.deb` },
          { name: `Verdikt-${version}-amd64.deb` },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}${LATEST_PATH}`,
    asked: () => asked,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

function appVersion(): string {
  const manifest: unknown = JSON.parse(
    readFileSync(join(appDir, "package.json"), "utf8"),
  );
  const version: unknown = Reflect.get(Object(manifest), "version");
  if (typeof version !== "string") {
    throw new TypeError("the desktop package names no version");
  }
  return version;
}

function nextMajor(version: string): string {
  return `${String(Number(version.split(".")[0]) + 1)}.0.0`;
}

async function withReleasesApi(
  version: (running: string) => string,
  use: (app: ElectronApplication, published: string) => Promise<void>,
): Promise<void> {
  const published = version(appVersion());
  const api = await serveLatestRelease(published);
  try {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        await use(app, published);
        expect(api.asked()).toBe(1);
      },
      { env: { [HOST_ENV.testReleases]: api.url } },
    );
  } finally {
    await api.close();
  }
}

test("the sidebar tells of a newer release the releases API publishes", async () => {
  await withReleasesApi(nextMajor, async (app, published) => {
    const page = await app.firstWindow();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

    const notice = page.getByText(`Verdikt ${published} is out`);
    await expect(notice).toBeVisible();
    await expect(
      page.getByRole("button", { name: "View release" }),
    ).toBeVisible();
  });
});

test("the sidebar tells of nothing when the published release is the running one", async () => {
  await withReleasesApi(
    (running) => running,
    async (app) => {
      const page = await watchHostCalls(app);
      await expect(
        page.getByRole("navigation", { name: "Main" }),
      ).toBeVisible();
      await expect
        .poll(() => answeredAtLoad(page, ["release.newer"]))
        .toBe(true);

      await expect(page.getByText(/^Verdikt .* is out$/u)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "View release" }),
      ).toHaveCount(0);
    },
  );
});
