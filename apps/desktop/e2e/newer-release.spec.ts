import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { type ElectronApplication, expect, test } from "@playwright/test";
import { HOST_ENV } from "@repo/host/host-protocol";

import { answeredAtLoad, watchHostCalls } from "./host-calls.js";
import { appDir, withApp } from "./launch-app.js";
import {
  comeToTheFront,
  connectedApp,
  EMAIL,
  openOrganizationFromFoot,
  organizationCard,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const RELEASE_PAGE = "https://github.com/verdikt-sh/verdikt/releases/tag/v";
const HISTORY_PATH = "/repos/verdikt-sh/verdikt/releases";
const LATEST_PATH = `${HISTORY_PATH}/latest`;
const BREAKS = "Members sign in again after the update.";

const ADMIN_OF_AN_OLD_SERVER: TestServerScript = {
  ...NORTHWIND,
  accounts: [{ email: EMAIL, password: "correct-horse", role: "admin" }],
  features: ["server-update"],
  serverUpdate: { way: "compose" },
};

type ReleasesApi = {
  url: string;
  asked: () => number;
  close: () => Promise<void>;
};

async function serveLatestRelease(version: string): Promise<ReleasesApi> {
  let asked = 0;
  const server: Server = createServer((request, response) => {
    const path = request.url?.split("?")[0];
    if (path !== LATEST_PATH && path !== HISTORY_PATH) {
      response.writeHead(404).end();
      return;
    }
    asked += path === LATEST_PATH ? 1 : 0;
    const release = {
      tag_name: `v${version}`,
      html_url: `${RELEASE_PAGE}${version}`,
      body: `## ${version}\n\n### \u26a0 BREAKING CHANGES\n\n* ${BREAKS}\n\n### Features\n\n* more\n`,
      assets: [
        { name: `Verdikt-${version}-arm64.dmg` },
        { name: `Verdikt-${version}-x64.dmg` },
        { name: `Verdikt-${version}-arm64.deb` },
        { name: `Verdikt-${version}-amd64.deb` },
      ],
    };
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(path === LATEST_PATH ? release : [release]));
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

async function withOldServer(
  script: TestServerScript,
  use: (world: {
    published: string;
    server: TestServer;
    env: Record<string, string>;
  }) => Promise<void>,
): Promise<void> {
  const published = nextMajor(appVersion());
  const api = await serveLatestRelease(published);
  const server = new TestServer(test.info().outputPath("server"));
  server.write(script);
  try {
    await use({
      published,
      server,
      env: { [HOST_ENV.testReleases]: api.url, ...server.env },
    });
  } finally {
    await api.close();
  }
}

test("an admin updates the server from the app, and a restart does not lose it", async () => {
  await withOldServer(
    ADMIN_OF_AN_OLD_SERVER,
    async ({ published, server, env }) => {
      const userData = test.info().outputPath("user-data");
      await withApp(
        userData,
        async (app) => {
          const page = await connectedApp(app, "light");
          await expect(
            organizationCard(page).getByText(`0.1.0 · ${published} is out`),
          ).toBeVisible();
          await organizationCard(page)
            .getByRole("button", { name: "Update server" })
            .click();
          const question = page.getByRole("dialog", {
            name: `Update Northwind's server to ${published}?`,
          });
          await expect(question.getByText(BREAKS)).toBeVisible();
          await expect(question.getByText(/pg_dump/u)).toBeVisible();
          await question
            .getByRole("button", { name: /^Update server/u })
            .click();
          await expect(
            organizationCard(page).getByText(/^Updating Northwind's server/u),
          ).toBeVisible();
        },
        { env },
      );
      await withApp(
        userData,
        async (app) => {
          const page = await reopenApp(app);
          await expect(
            sidebar(page).getByText("Updating Northwind's server"),
          ).toBeVisible();
          server.write({ ...ADMIN_OF_AN_OLD_SERVER, release: published });
          await comeToTheFront(page);
          await expect(
            sidebar(page).getByText(`Northwind's server now runs ${published}`),
          ).toBeVisible();
          await sidebar(page).getByRole("button", { name: "Dismiss" }).click();
          await expect(sidebar(page).getByText(/now runs/u)).toHaveCount(0);
          await openOrganizationFromFoot(page, "Northwind");
          await expect(
            organizationCard(page).getByText(published, { exact: true }),
          ).toBeVisible();
        },
        { env },
      );
    },
  );
});

test("a member hears of the app alone, never of the server", async () => {
  await withOldServer(
    {
      ...ADMIN_OF_AN_OLD_SERVER,
      accounts: [{ email: EMAIL, password: "correct-horse", role: "member" }],
    },
    async ({ published, env }) => {
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await connectedApp(app, "light");
          await expect(organizationCard(page).getByText("You")).toBeVisible();
          await expect(page.getByText("Server version")).toHaveCount(0);
          await page.getByRole("link", { name: "Back to app" }).click();
          await expect(
            sidebar(page).getByText(`Verdikt ${published} is out`),
          ).toBeVisible();
          await expect(
            sidebar(page).getByRole("button", { name: "Update server" }),
          ).toHaveCount(0);
        },
        { env },
      );
    },
  );
});
