import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { lastPid } from "./log-files.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  appLink,
  comeToTheFront,
  connect,
  connectedApp,
  EMAIL,
  followLink,
  joinScreen,
  openApp,
  openOrganization,
  publicScheme,
  reopenApp,
  sidebar,
  tokenColor,
  type Theme,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const APP_TOO_OLD: TestServerScript = {
  ...NORTHWIND,
  release: "0.4.0",
  appFloor: { protocol: 2, release: "0.4.0" },
};

const SERVER_TOO_OLD: TestServerScript = {
  ...NORTHWIND,
  release: "0.0.9",
  protocol: 0,
};

const UPDATE_VERDIKT =
  "Update Verdikt to 0.4.0 or later to sync with Northwind.";

const UPDATE_SERVER = "Northwind's server needs an update to 0.1.0 or later.";

const SHARING_IS_PAUSED = "Sharing is paused; you keep working on this device.";

const CANT_REACH = "Can't reach verdikt.northwind.dev.";

const VERSIONS_DIFFER = "The versions differ: see the banner above.";

const MEMBER_LIST_PAUSED = "The member list is paused";

const LINK_REFUSED =
  "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.";

const HOST_PROCESS_TITLE = "Verdikt Host";

const FROZEN_HOST_KEY = "frozenHostPid";

const ADMIN_OF_NORTHWIND: TestServerScript = {
  ...NORTHWIND,
  accounts: [{ email: EMAIL, password: "correct-horse", role: "admin" }],
  members: [
    {
      id: "marie",
      name: "Marie Dubois",
      email: "marie@northwind.dev",
      role: "owner",
      deviceCount: 2,
    },
    {
      id: "alex",
      name: "Alex Martin",
      email: EMAIL,
      role: "admin",
      deviceCount: 1,
    },
    {
      id: "thomas",
      name: "Thomas Petit",
      email: "thomas@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
  devices: [
    {
      id: "mac-mini",
      name: "Mac mini (office)",
      appVersion: "0.1.0",
      signedInAt: "2026-10-14T12:00:00.000Z",
      lastActiveAt: "2026-11-11T09:00:00.000Z",
    },
  ],
};

const ADMIN_OF_AN_OLD_SERVER: TestServerScript = {
  ...ADMIN_OF_NORTHWIND,
  release: SERVER_TOO_OLD.release,
  protocol: SERVER_TOO_OLD.protocol,
};

const SETTINGS_SECTIONS = [
  "Appearance",
  "Default editor",
  "Shortcuts",
  "Organization",
  "About",
] as const;

const JOIN_LINK = {
  token: "join",
  kind: "invitation",
  state: "valid",
  invitedBy: "Léa Moreau",
  email: null,
} satisfies TestServerScript["links"][number];

function compatibilityBanner(page: Page): Locator {
  return page
    .getByRole("alert")
    .filter({ hasText: /sync with|needs an update/ });
}

function pausedMemberList(page: Page): Locator {
  return page
    .locator('[data-slot="empty"]')
    .filter({ hasText: MEMBER_LIST_PAUSED });
}

function organizationCard(page: Page): Locator {
  return page.getByLabel("Organization", { exact: true });
}

function serverBanner(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: CANT_REACH });
}

async function sizeWindow(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
}

async function freezeTheNextHostAtSpawn(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(
    ({ utilityProcess }, { title, key }) => {
      const fork = utilityProcess.fork.bind(utilityProcess);
      utilityProcess.fork = (...args: Parameters<typeof fork>) => {
        const child = fork(...args);
        if (args[2]?.serviceName === title) {
          utilityProcess.fork = fork;
          child.once("spawn", () => {
            if (child.pid !== undefined) {
              process.kill(child.pid, "SIGSTOP");
              Reflect.set(globalThis, key, child.pid);
            }
          });
        }
        return child;
      };
    },
    { title: HOST_PROCESS_TITLE, key: FROZEN_HOST_KEY },
  );
}

async function resumeTheFrozenHost(app: ElectronApplication): Promise<void> {
  const pid: unknown = await app.evaluate(
    (_electron, key) => Reflect.get(globalThis, key),
    FROZEN_HOST_KEY,
  );
  if (typeof pid === "number") {
    process.kill(pid, "SIGCONT");
  }
}

async function pausedApp(
  app: ElectronApplication,
  server: TestServer,
  { theme, script }: { theme: Theme; script: TestServerScript },
): Promise<Page> {
  const page = await connectedApp(app, theme);
  await sizeWindow(app, { width: 1440, height: 900 });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(NEW_TASK_URL);
  server.write(script);
  await comeToTheFront(page);
  await expect(compatibilityBanner(page)).toBeVisible();
  return page;
}

async function pausedSettings(
  app: ElectronApplication,
  server: TestServer,
  { theme, script }: { theme: Theme; script: TestServerScript },
): Promise<Page> {
  server.write({
    ...script,
    protocol: NORTHWIND.protocol,
    release: NORTHWIND.release,
  });
  const page = await connectedApp(app, theme);
  await sizeWindow(app, { width: 1440, height: 900 });
  await expect(page.getByText("Mac mini (office)")).toBeVisible();
  server.write(script);
  await comeToTheFront(page);
  await expect(compatibilityBanner(page)).toBeVisible();
  return page;
}

async function expectTheMockupBanner(page: Page, theme: Theme): Promise<void> {
  const banner = compatibilityBanner(page);
  await expect(banner).toHaveAttribute("data-tone", "warning");
  await expect(banner).toHaveAttribute("data-fit", "wrap");
  expect((await banner.boundingBox())?.y).toBe(44);
  await expect(banner).toHaveCSS("min-height", "40px");
  await expect(banner).toHaveCSS("padding", "6px 16px");
  await expect(banner).toHaveCSS(
    "background-color",
    await tokenColor(
      page,
      "color-mix(in oklab, var(--warning) 8%, transparent)",
    ),
  );
  await expect(banner).toHaveCSS(
    "border-bottom-color",
    await tokenColor(
      page,
      "color-mix(in oklab, var(--warning) 25%, transparent)",
    ),
  );
  await expect(banner).toHaveCSS("border-top-width", "0px");
  await expect(banner.locator("> svg")).toHaveCSS(
    "color",
    await tokenColor(page, "var(--warning)"),
  );
  await expect(banner.getByText(SHARING_IS_PAUSED, { exact: false })).toHaveCSS(
    "color",
    await tokenColor(page, "var(--muted-foreground)"),
  );
  const buttons = banner.getByRole("button");
  await expect(buttons).toHaveCount(3);
  for (const button of await buttons.all()) {
    await expect(button).toHaveCSS("height", "24px");
    await expect(button).toHaveCSS("padding-right", "8px");
    await expect(button).toHaveCSS("line-height", "18px");
  }
  await expect(buttons.first()).toHaveCSS(
    "background-color",
    await tokenColor(
      page,
      theme === "light"
        ? "var(--background)"
        : "color-mix(in oklab, var(--input) 30%, transparent)",
    ),
  );
  await expect(buttons.last()).toHaveText("Check again");
  await expect(buttons.last()).toBeEnabled();
  await expect(sidebar(page)).toBeVisible();
  await expect(sidebar(page).locator("footer")).toContainText("Northwind");
  await expect(serverBanner(page)).toHaveCount(0);
}

for (const theme of ["light", "dark"] as const) {
  test(`a server that needs a newer app shows compat-app under the header, the app still there, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(NORTHWIND);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await pausedApp(app, server, {
          theme,
          script: APP_TOO_OLD,
        });
        const version = await app.evaluate(({ app: electron }) =>
          electron.getVersion(),
        );

        const banner = compatibilityBanner(page);
        await expect(banner.getByRole("paragraph")).toHaveText(
          `${UPDATE_VERDIKT} This version, ${version}, no longer talks to its server. ${SHARING_IS_PAUSED}`,
        );
        await expect(banner.getByText(UPDATE_VERDIKT)).toHaveCSS(
          "font-weight",
          "500",
        );
        await expect(banner.getByRole("button")).toHaveText([
          "Get 0.4.0",
          "Docs",
          "Check again",
        ]);
        await expectTheMockupBanner(page, theme);
        await expectNoAccessibilityViolations(page, { electron: true });
      },
      { env: server.env },
    );
  });

  test(`a server older than the app needs shows compat-server, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(NORTHWIND);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await pausedApp(app, server, {
          theme,
          script: SERVER_TOO_OLD,
        });

        const banner = compatibilityBanner(page);
        await expect(banner.getByRole("paragraph")).toHaveText(
          `${UPDATE_SERVER} It runs 0.0.9, which this Verdikt no longer talks to. ${SHARING_IS_PAUSED}`,
        );
        await expect(banner.getByRole("button")).toHaveText([
          "Update guide",
          "Docs",
          "Check again",
        ]);
        await expectTheMockupBanner(page, theme);
        await expectNoAccessibilityViolations(page, { electron: true });
      },
      { env: server.env },
    );
  });
}

test("in a column narrower than 720 px the banner keeps its title and drops its detail (compat-doc)", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await pausedApp(app, server, {
        theme: "light",
        script: APP_TOO_OLD,
      });
      const banner = compatibilityBanner(page);
      await expect(
        banner.getByText(SHARING_IS_PAUSED, { exact: false }),
      ).toBeVisible();

      await sizeWindow(app, { width: 800, height: 900 });

      await expect
        .poll(async () => (await banner.boundingBox())?.width)
        .toBeLessThan(720);
      await expect(
        banner.getByText(SHARING_IS_PAUSED, { exact: false }),
      ).toBeHidden();
      await expect(banner.getByText(UPDATE_VERDIKT)).toBeVisible();
      await expect(banner.getByRole("button")).toHaveCount(3);
    },
    { env: server.env },
  );
});

test("the banner stays on every screen: the app, each section of Settings and Join, which says once, with no toast, that the link can't open", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write({ ...NORTHWIND, links: [JOIN_LINK] });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await pausedApp(app, server, {
        theme: "light",
        script: { ...APP_TOO_OLD, links: [JOIN_LINK] },
      });
      await expect(compatibilityBanner(page)).toHaveCount(1);

      await openOrganization(app, page);
      const nav = page.getByRole("navigation", { name: "Settings" });
      for (const name of SETTINGS_SECTIONS) {
        await nav.getByRole("link", { name }).click();
        await expect(nav.getByRole("link", { name })).toHaveAttribute(
          "aria-current",
          "page",
        );
        await expect(compatibilityBanner(page)).toHaveCount(1);
        await expect(compatibilityBanner(page)).toBeVisible();
      }

      expect(
        await followLink(
          app,
          appLink({ scheme: await publicScheme(app), token: JOIN_LINK.token }),
        ),
      ).toBe(true);
      await expect(joinScreen(page)).toBeVisible();
      await expect(compatibilityBanner(page)).toHaveCount(1);
      await expect(compatibilityBanner(page)).toBeVisible();
      await expect(
        joinScreen(page).getByRole("heading", { name: "Can't open this link" }),
      ).toBeVisible();
      await expect(page.getByText(LINK_REFUSED)).toHaveCount(1);
      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByRole("listitem"),
      ).toHaveCount(0);
    },
    { env: server.env },
  );
});

test("Check again takes the banner away once the versions go together, on the same page", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await pausedApp(app, server, {
        theme: "light",
        script: APP_TOO_OLD,
      });
      await openOrganization(app, page);
      const settingsUrl = page.url();

      server.write(NORTHWIND);
      await compatibilityBanner(page)
        .getByRole("button", { name: "Check again" })
        .click();

      await expect(compatibilityBanner(page)).toHaveCount(0);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();
      expect(page.url()).toBe(settingsUrl);
    },
    { env: server.env },
  );
});

test("the banner comes back after a relaunch while the server does not answer, above the server's own banner", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      await pausedApp(app, server, { theme: "light", script: APP_TOO_OLD });
    },
    { env: server.env },
  );

  server.write({ ...APP_TOO_OLD, answers: "unreachable" });
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);

      await expect(compatibilityBanner(page)).toBeVisible();
      await expect(compatibilityBanner(page)).toContainText(UPDATE_VERDIKT);
      await expect(sidebar(page)).toBeVisible();
      await expect(serverBanner(page)).toBeVisible();
      await expect(
        serverBanner(page).getByRole("button", { name: "Retry" }),
      ).toHaveCSS("line-height", "16.8px");
      expect(
        await compatibilityBanner(page).evaluate(
          (alert, status) =>
            alert.compareDocumentPosition(status) &
            Node.DOCUMENT_POSITION_FOLLOWING,
          await serverBanner(page).elementHandle(),
        ),
      ).toBeTruthy();
    },
    { env: server.env },
  );
});

test("a compatible server that stops answering shows its own banner, never a version problem", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");

      server.write({ ...NORTHWIND, answers: "unreachable" });
      await comeToTheFront(page);

      await expect(serverBanner(page)).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
      await expect(page.getByText(/Update Verdikt/)).toHaveCount(0);
      await expect(sidebar(page)).toBeVisible();
    },
    { env: server.env },
  );
});

test("Connect from solo to an incompatible server says so under Server, with no banner", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(APP_TOO_OLD);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);

      await connect(page);

      await expect(page.getByRole("alert")).toHaveText(
        "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.",
      );
      const field = page.getByLabel("Server");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveCSS("line-height", "18.2px");
      const email = page.getByLabel("Email");
      await email.focus();
      await expect
        .poll(() =>
          email.evaluate((input) => getComputedStyle(input).boxShadow),
        )
        .toContain(
          await tokenColor(
            page,
            "color-mix(in oklab, var(--ring) 30%, transparent)",
          ),
        );
      await expect(compatibilityBanner(page)).toHaveCount(0);
    },
    { env: server.env },
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`Settings › Organization shows compat-settings to an admin: the server row and the member list paused, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await pausedSettings(app, server, {
          theme,
          script: ADMIN_OF_AN_OLD_SERVER,
        });
        const banner = compatibilityBanner(page);
        await expect(banner).toContainText(UPDATE_SERVER);
        await expect.poll(async () => (await banner.boundingBox())?.y).toBe(36);
        const bannerBox = await banner.boundingBox();
        const titleBox = await page
          .getByRole("heading", { level: 1 })
          .boundingBox();
        expect(
          (titleBox?.y ?? 0) - (bannerBox?.y ?? 0) - (bannerBox?.height ?? 0),
        ).toBeCloseTo(24, 0);

        const card = organizationCard(page);
        await expect(
          card.getByText(VERSIONS_DIFFER, { exact: true }),
        ).toBeVisible();
        const syncPaused = card.locator('[data-server="paused"]');
        await expect(syncPaused).toHaveText("Sync paused");
        await expect(syncPaused).toHaveCSS(
          "color",
          await tokenColor(page, "var(--warning)"),
        );
        await expect(syncPaused).toHaveCSS("font-size", "12.5px");
        await expect(syncPaused.locator("svg")).toHaveCSS("width", "14px");
        await expect(card.getByRole("button")).toHaveCount(0);
        await expect(
          card.locator("span", { hasText: "Northwind" }).first(),
        ).toHaveCSS("line-height", "18.2px");

        const frame = pausedMemberList(page);
        await expect(frame).toHaveCSS("border-top-style", "dashed");
        await expect(frame).toHaveCSS("border-radius", "8px");
        await expect(frame).toHaveCSS("padding", "32px");
        const tile = frame.locator("> span");
        await expect(tile).toHaveCSS("width", "36px");
        await expect(tile).toHaveCSS("height", "36px");
        const title = frame.getByText(MEMBER_LIST_PAUSED, { exact: true });
        await expect(title).toHaveCSS("font-size", "15px");
        await expect(title).toHaveCSS("font-weight", "600");
        await expect(title).toHaveCSS("line-height", "21px");
        const body = frame.getByRole("paragraph");
        await expect(body).toHaveText(
          "It needs Northwind's server, and that server is too old for this Verdikt. Your own tasks, documents and comments keep working on this device. The banner above says which version to get.",
        );
        await expect(body).toHaveCSS("font-size", "13px");
        await expect(body).toHaveCSS("line-height", "20px");
        expect((await body.boundingBox())?.width).toBeLessThanOrEqual(420);

        await expect(page.getByRole("region", { name: "Members" })).toHaveCount(
          0,
        );
        await expect(page.getByRole("button", { name: "Invite" })).toHaveCount(
          0,
        );
        await expect(page.getByText("Mac mini (office)")).toBeVisible();
        await expect(
          page.getByRole("button", { name: /^Sign out/ }).first(),
        ).toHaveCSS("line-height", "17.5px");
        await expectNoAccessibilityViolations(page, { electron: true });

        const nav = page.getByRole("navigation", { name: "Settings" });
        for (const name of SETTINGS_SECTIONS) {
          await nav.getByRole("link", { name }).click();
          await expect(nav.getByRole("link", { name })).toHaveAttribute(
            "aria-current",
            "page",
          );
          await expect
            .poll(async () => (await banner.boundingBox())?.y)
            .toBe(36);
        }
      },
      { env: server.env },
    );
  });
}

test("without a pause, the title of Settings stays right under the drag band, and the host's banner keeps its place above it", async () => {
  test.skip(
    process.platform === "win32",
    "freezes the host with POSIX signals",
  );
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(ADMIN_OF_NORTHWIND);
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await connectedApp(app, "light");
      await sizeWindow(app, { width: 1440, height: 900 });
      await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
      const title = page.getByRole("heading", { level: 1 });
      expect((await title.boundingBox())?.y).toBe(44);

      await freezeTheNextHostAtSpawn(app);
      process.kill(lastPid(userData, "host ready"), "SIGKILL");
      try {
        const banner = page
          .getByRole("status")
          .filter({ hasText: "Reconnecting…" })
          .locator("[data-tone]");
        await expect(banner).toBeVisible();
        await expect(compatibilityBanner(page)).toHaveCount(0);
        const bannerBox = await banner.boundingBox();
        expect(bannerBox?.y).toBe(44);
        expect(bannerBox?.height).toBe(40);
        expect((await title.boundingBox())?.y).toBe(84);
      } finally {
        await resumeTheFrozenHost(app);
      }
    },
    { env: server.env },
  );
});

test("a plain member sees the server row paused, and no paused member list", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await pausedSettings(app, server, {
        theme: "light",
        script: {
          ...ADMIN_OF_AN_OLD_SERVER,
          accounts: NORTHWIND.accounts,
        },
      });

      await expect(
        organizationCard(page).locator('[data-server="paused"]'),
      ).toHaveText("Sync paused");
      await expect(page.getByText(MEMBER_LIST_PAUSED)).toHaveCount(0);
    },
    { env: server.env },
  );
});

test("a paused server that stops answering says Unreachable on its row, and the member list stays paused", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const script = ADMIN_OF_AN_OLD_SERVER;
      const page = await pausedSettings(app, server, {
        theme: "light",
        script,
      });
      await expect(pausedMemberList(page)).toBeVisible();

      server.write({ ...script, answers: "unreachable" });
      await comeToTheFront(page);

      const card = organizationCard(page);
      await expect(card.getByText("Unreachable")).toBeVisible();
      await expect(card.getByRole("button", { name: "Retry" })).toHaveCSS(
        "line-height",
        "17.92px",
      );
      await expect(card.locator('[data-server="paused"]')).toHaveCount(0);
      await expect(
        card.getByText(VERSIONS_DIFFER, { exact: true }),
      ).toBeVisible();
      await expect(pausedMemberList(page)).toBeVisible();
      await expect(compatibilityBanner(page)).toBeVisible();
    },
    { env: server.env },
  );
});

test("an invitation open when the pause comes is no longer shown", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(ADMIN_OF_NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.getByRole("button", { name: "Invite" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();

      server.write(ADMIN_OF_AN_OLD_SERVER);
      await comeToTheFront(page);

      await expect(compatibilityBanner(page)).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(pausedMemberList(page)).toBeVisible();
    },
    { env: server.env },
  );
});
