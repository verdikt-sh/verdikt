import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  comeToTheFront,
  connectedApp,
  openApp,
  openOrganization,
  sidebar,
  tokenColor,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const BANNER_GRACE_MS = 2000;
const CANT_REACH = "Can't reach verdikt.northwind.dev.";
const WORK_IS_SAVED =
  "Your work is saved on this device and syncs when the server is back.";

function withMacMini(): TestServerScript {
  return {
    ...NORTHWIND,
    devices: [
      {
        id: "mac-mini",
        name: "Mac mini (office)",
        appVersion: "0.1.0",
        signedInAt: "2026-10-14T12:00:00.000Z",
        lastActiveAt: new Date(Date.now() - 3 * DAY_MS - 60_000).toISOString(),
      },
    ],
  };
}

function serverBanner(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: CANT_REACH });
}

function devices(page: Page): Locator {
  return page.getByRole("region", { name: "Your signed-in devices" });
}

function deviceRow(page: Page, text: string): Locator {
  return devices(page).getByRole("listitem").filter({ hasText: text });
}

function serverRow(page: Page): Locator {
  return page
    .getByLabel("Organization", { exact: true })
    .locator("> div")
    .filter({ has: page.getByText("Server", { exact: true }) });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

for (const theme of ["light", "dark"] as const) {
  test(`Settings lists the signed-in devices, this device first, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(withMacMini());
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await connectedApp(app, theme);

        await expect(devices(page)).toBeVisible();
        const title = devices(page).getByText("Your signed-in devices");
        await expect(title).toHaveCSS("font-size", "13px");
        await expect(title).toHaveCSS("font-weight", "600");
        await expect(devices(page).getByRole("listitem")).toHaveCount(2);
        const thisMac = deviceRow(page, "This device");
        await expect(thisMac).toContainText(
          /Verdikt [\d.]+ · signed in \d{1,2} [A-Z][a-z]{2}/,
        );
        await expect(thisMac).toHaveCSS("height", "52px");
        await expect(thisMac.getByText("This device")).toHaveCSS(
          "color",
          await tokenColor(page, "var(--success)"),
        );
        await expect(thisMac.getByRole("button")).toHaveCount(0);
        const macMini = deviceRow(page, "Mac mini (office)");
        await expect(macMini).toContainText(
          "Verdikt 0.1.0 · last active 3d ago · signed in 14 Oct",
        );
        await expect(macMini).toHaveCSS("height", "52px");
        await expect(macMini.getByText("Mac mini (office)")).toHaveCSS(
          "font-size",
          "13px",
        );
        await expect(macMini.getByText(/last active/)).toHaveCSS(
          "font-size",
          "12px",
        );
        await expect(
          macMini.getByRole("button", { name: /Sign out/ }),
        ).toBeVisible();
        const note = page.getByText(
          "A sign-in lasts 90 days and is kept in the system keychain or keyring.",
        );
        await expect(note).toHaveCSS("font-size", "12px");
        await expect(
          page.getByRole("group", { name: "Disconnect" }),
        ).toBeVisible();
        await expectNoAccessibilityViolations(page, { electron: true });
      },
      { env: server.env },
    );
  });
}

test("Sign out asks first, then takes the device off the list and says so", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(withMacMini());
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      const macMini = deviceRow(page, "Mac mini (office)");

      const signOut = macMini.getByRole("button", { name: /Sign out/ });
      await signOut.click();
      const dialog = page.getByRole("dialog", {
        name: "Sign out of Mac mini (office)?",
      });
      await expect(
        dialog.getByText(
          "That device goes back to solo mode the next time it reaches the server. Its work stays on it.",
        ),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expectNoAccessibilityViolations(page, { electron: true });
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(macMini).toHaveCount(1);
      await expect(signOut).toBeFocused();

      await signOut.click();
      await dialog.getByRole("button", { name: /^Sign out/ }).click();

      await expect(dialog).toHaveCount(0);
      await expect(macMini).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Your signed-in devices" }),
      ).toBeFocused();
      await expect(
        toast(page, "Signed out of Mac mini (office)"),
      ).toBeVisible();
      await expect(devices(page).getByRole("listitem")).toHaveCount(1);
    },
    { env: server.env },
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`a server that stops answering shows the banner after 2 s and Unreachable in Settings, until Retry finds it back, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(withMacMini());
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await connectedApp(app, theme);
        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(NEW_TASK_URL);

        server.write({ ...withMacMini(), answers: "unreachable" });
        const lostAt = Date.now();
        await comeToTheFront(page);

        const banner = serverBanner(page);
        await expect(banner).toBeVisible();
        expect(Date.now() - lostAt).toBeGreaterThanOrEqual(
          BANNER_GRACE_MS - 100,
        );
        await expect(banner).toHaveText(`${CANT_REACH} ${WORK_IS_SAVED}Retry`);
        await expect(banner).toHaveAttribute("data-tone", "warning");
        await expect(banner).toHaveCSS("height", "36px");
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
        await expect(banner.getByText(CANT_REACH)).toHaveCSS(
          "font-weight",
          "500",
        );
        await expect(page.getByText(/Update Verdikt/)).toHaveCount(0);
        await expect(sidebar(page).locator("footer")).toContainText(
          "Northwind",
        );
        await expect(sidebar(page).locator("footer")).toContainText("Offline");
        await expectNoAccessibilityViolations(page, { electron: true });

        await openOrganization(app, page);
        const row = serverRow(page);
        const unreachable = row.getByText("Unreachable");
        await expect(unreachable).toBeVisible();
        await expect(unreachable).toHaveCSS(
          "color",
          await tokenColor(page, "var(--warning)"),
        );
        await expect(unreachable).toHaveCSS("font-size", "12.5px");
        await expect(row.getByRole("button", { name: "Retry" })).toBeEnabled();
        await expect(serverBanner(page)).toHaveCount(0);
        await expect(
          row.getByText("Last synced now", { exact: true }),
        ).toBeVisible();
        await expect(page.getByText(/wait on this device/)).toHaveCount(0);
        await expect(
          page.getByRole("group", { name: "Disconnect" }),
        ).toBeVisible();
        await expect(deviceRow(page, "Mac mini (office)")).toBeVisible();
        await expectNoAccessibilityViolations(page, { electron: true });

        server.write(withMacMini());
        await row.getByRole("button", { name: "Retry" }).click();
        await expect(unreachable).toHaveCount(0);
        await expect(row.getByRole("button")).toHaveCount(0);

        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(NEW_TASK_URL);
        await expect(serverBanner(page)).toHaveCount(0);
        await expect(sidebar(page).locator("footer")).toContainText("Synced");
        await expect(sidebar(page).locator("footer")).not.toContainText(
          "Offline",
        );
      },
      { env: server.env },
    );
  });
}

test("Retry on the banner hides it once the server answers again", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(withMacMini());
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      server.write({ ...withMacMini(), answers: "unreachable" });
      await comeToTheFront(page);
      const banner = serverBanner(page);
      await expect(banner).toBeVisible();

      server.write(withMacMini());
      await banner.getByRole("button", { name: "Retry" }).click();

      await expect(banner).toHaveCount(0);
    },
    { env: server.env },
  );
});

test("a session the server revoked brings the app back to solo, with a notice, and it stays solo after a relaunch", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(withMacMini());
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      await expect(
        sidebar(page).locator("footer").getByText("Northwind"),
      ).toBeVisible();

      server.write({ ...withMacMini(), session: "revoked" });
      await comeToTheFront(page);

      const notice = toast(page, "You were signed out of Northwind.");
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(
        "Verdikt is in solo mode. Your work is on this device.",
      );
      await expect(
        sidebar(page).locator("footer").getByText("Only copy is local"),
      ).toBeVisible();
      await expect(
        sidebar(page).locator("footer").getByText("Northwind"),
      ).toHaveCount(0);
      await expect(serverBanner(page)).toHaveCount(0);

      await openOrganization(app, page);
      await expect(page.getByLabel("Server")).toBeVisible();
      await expect(page.getByRole("button", { name: "Connect" })).toBeVisible();
    },
    { env: server.env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app, "light");
      await expect(
        sidebar(page).locator("footer").getByText("Only copy is local"),
      ).toBeVisible();
      await openOrganization(app, page);
      await expect(page.getByRole("button", { name: "Connect" })).toBeVisible();
    },
    { env: server.env },
  );
});
