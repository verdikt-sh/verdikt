import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  ADDRESS,
  APP_URL,
  connect,
  EMAIL,
  openApp,
  openOrganization,
  openOrganizationFromFoot,
  sidebar,
  tokenColor,
} from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const UNREACHABLE =
  "Can't reach verdikt.northwind.dev. Check the address and your network, then try again.";

function organisationRow(page: Page, title: string): Locator {
  return page
    .getByLabel("Organization", { exact: true })
    .locator("> div")
    .filter({ has: page.getByText(title, { exact: true }) });
}

for (const theme of ["light", "dark"] as const) {
  test(`Connect with no server answering says so under Server, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app, theme);
        await openOrganization(app, page);

        await connect(page);

        const alert = page.getByRole("alert");
        await expect(alert).toHaveText(UNREACHABLE);
        await expect(page.getByLabel("Server")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        await expect(page.getByLabel("Email")).not.toHaveAttribute(
          "aria-invalid",
        );
        await expect(
          page.getByRole("button", { name: "Try again" }),
        ).toBeEnabled();
        await expect(alert).toHaveCSS("font-size", "12px");
        await expect(alert).toHaveCSS("line-height", "17px");
        await expect(alert).toHaveCSS(
          "color",
          await tokenColor(page, "var(--destructive)"),
        );
        await expect(page.getByLabel("Server")).toHaveCSS(
          "border-top-color",
          await tokenColor(
            page,
            theme === "dark"
              ? "color-mix(in oklab, var(--destructive) 50%, transparent)"
              : "var(--destructive)",
          ),
        );
        await expectNoAccessibilityViolations(page, { electron: true });
        await expect(page).toHaveURL(`${APP_URL}settings/organization`);
      },
      { env: server.env },
    );
  });
}

test("each refused Connect says why under the field in cause, and never blocks the app", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      const alert = page.getByRole("alert");

      await connect(page, { password: "wrong" });
      await expect(alert).toHaveText(
        "Wrong email or password for verdikt.northwind.dev. Your account has to exist on this server: if you have none, ask an admin for an access link.",
      );
      await expect(page.getByLabel("Email")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(page.getByLabel("Password")).toHaveAttribute(
        "aria-invalid",
        "true",
      );

      await connect(page, { server: "http://verdikt.northwind.dev" });
      await expect(alert).toHaveText(
        "Enter your server's address, such as https://verdikt.your-company.com.",
      );
      await expect(page.getByLabel("Server")).toHaveAttribute(
        "aria-invalid",
        "true",
      );

      server.write({
        ...NORTHWIND,
        appFloor: { protocol: 9, release: "0.9.0" },
      });
      await connect(page);
      await expect(alert).toHaveText(
        "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.",
      );

      server.write({ ...NORTHWIND, protocol: 0, release: "0.0.1" });
      await connect(page);
      await expect(alert).toHaveText(
        "verdikt.northwind.dev runs a server too old for this Verdikt. An admin has to update it.",
      );
      await expect(page.getByLabel("Server")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Organization",
      );
      await expect(page).toHaveURL(`${APP_URL}settings/organization`);
    },
    { env: server.env },
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`Connect shows the organization and the organisation at the foot of the sidebar, without Board until its screen is built, in the ${theme} theme`, async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(NORTHWIND);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app, theme);
        await expect(
          sidebar(page).getByRole("button", { name: "Board" }),
        ).toHaveCount(0);
        await openOrganization(app, page);

        await connect(page);

        await expect(
          page.getByText(
            "Your documents and comments are shared with this organization.",
          ),
        ).toBeVisible();
        await expect(page.getByRole("alert")).toHaveCount(0);
        const card = page.getByLabel("Organization", { exact: true });
        await expect(card).toContainText("Northwind");
        await expect(card).toContainText(ADDRESS);
        await expect(card).toContainText(EMAIL);
        await expect(card).toContainText("Member");
        await expect(card.getByRole("button")).toHaveCount(0);
        const serverRow = organisationRow(page, "Server");
        await expect(serverRow.getByText("Connected")).toBeVisible();
        await expect(serverRow).toHaveCSS("min-height", "48px");
        await expect(serverRow.getByText("Server")).toHaveCSS(
          "font-size",
          "13px",
        );
        await expect(serverRow.getByText("Server")).toHaveCSS(
          "font-weight",
          "500",
        );
        await expect(serverRow.getByText(ADDRESS)).toHaveCSS(
          "font-size",
          "12px",
        );
        await expect(serverRow.getByText(ADDRESS)).toHaveCSS(
          "font-family",
          /Mono/,
        );
        await expect(
          organisationRow(page, "Account").getByText(EMAIL),
        ).toHaveCSS("font-size", "12.5px");
        await expect(
          organisationRow(page, "Account").getByText("Member"),
        ).toHaveCSS("font-size", "12.5px");
        await expectNoAccessibilityViolations(page, { electron: true });

        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(NEW_TASK_URL);
        await page.mouse.move(0, 0);
        const foot = sidebar(page).locator("footer");
        await expect(foot.getByText("Northwind")).toBeVisible();
        await expect(
          sidebar(page).getByRole("button", { name: "Board" }),
        ).toHaveCount(0);
        await expect(
          foot.getByRole("button", { name: "Report a problem" }),
        ).toBeVisible();
        await expect(foot).toHaveCSS("height", "44px");
        await expect(foot.getByText("Northwind")).toHaveCSS(
          "font-size",
          "12.5px",
        );
        await expect(foot.getByText("Northwind")).toHaveCSS(
          "font-weight",
          "500",
        );
        await expect(foot.getByText("N", { exact: true })).toHaveCSS(
          "width",
          "20px",
        );
        await expect(foot.getByText("N", { exact: true })).toHaveCSS(
          "font-size",
          "10px",
        );
        await expectNoAccessibilityViolations(page, { electron: true });

        await openOrganizationFromFoot(page, "Northwind");
      },
      { env: server.env },
    );
  });
}

test("the session survives a relaunch, kept in a file only the user reads, with nothing in clear", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      await connect(page);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();
    },
    { env: server.env },
  );

  const secrets = join(userData, "secrets.json");
  expect(statSync(secrets).mode & 0o777).toBe(0o600);
  const kept = readFileSync(secrets, "utf8");
  expect(kept).not.toContain(EMAIL);
  expect(kept).not.toContain("fake-session:");
  expect(kept).not.toContain(Buffer.from(EMAIL).toString("base64url"));

  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app, "light");
      await expect(
        sidebar(page).locator("footer").getByText("Northwind"),
      ).toBeVisible();
      await openOrganization(app, page);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toContainText(EMAIL);
    },
    { env: server.env },
  );
});
