import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import { readLog } from "./log-files.js";
import { heading } from "./new-task-screen.js";
import {
  ORGANIZATION,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  createPassword,
  followLink,
  joinScreen,
  openApp,
  openOrganization,
} from "./server-screen.js";

const OWNER = { email: "marie@northwind.dev", password: "owner-password-1" };
const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };

useRealPostgres();

function tokenOf(appLink: string): string {
  return new URL(appLink).searchParams.get("token") ?? "";
}

function readIfThere(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

test("the first admin's link opens Join, and the owner who creates a password is connected", async () => {
  await withRealServer(async (server) => {
    const appLink = await server.appLinkOf(await server.firstAdminLink());
    const userData = test.info().outputPath("user-data");

    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");

      expect(await followLink(app, appLink)).toBe(true);

      await expect(joinScreen(page)).toBeVisible();
      await expect(
        page.getByRole("heading", { name: `Join ${ORGANIZATION}` }),
      ).toBeVisible();
      await expect(
        page.getByText(
          `You are the owner of ${ORGANIZATION} on ${new URL(server.origin).host}.`,
        ),
      ).toBeVisible();
      await createPassword(page, OWNER);

      await expect(heading(page)).toBeVisible();
      await openOrganization(app, page);
      const card = page.getByLabel("Organization", { exact: true });
      await expect(card).toContainText(OWNER.email);
      await expect(card).toContainText("Owner");
    });

    const token = tokenOf(appLink);
    expect(
      JSON.stringify(readLog(join(userData, "logs"), "main.log")),
    ).not.toContain(token);
    expect(readIfThere(join(userData, "secrets.json"))).not.toContain(token);
  });
});

async function setUpWith(page: Page, link: string): Promise<void> {
  const form = page.getByRole("form", { name: "Set up a new organization" });
  await form.getByLabel("First admin link").fill(link);
  await form.getByRole("button", { name: "Continue" }).click();
}

test("the first admin's link pasted in Set up a new organization opens Join, and connects the owner", async () => {
  await withRealServer(async (server) => {
    const link = await server.firstAdminLink();
    const userData = test.info().outputPath("user-data");

    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);

      await setUpWith(page, `  ${link}\n`);

      await expect(joinScreen(page)).toBeVisible();
      await expect(
        page.getByText(
          `You are the owner of ${ORGANIZATION} on ${new URL(server.origin).host}.`,
        ),
      ).toBeVisible();
      await createPassword(page, OWNER);

      await expect(heading(page)).toBeVisible();
      await openOrganization(app, page);
      const card = page.getByLabel("Organization", { exact: true });
      await expect(card).toContainText(OWNER.email);
      await expect(card).toContainText("Owner");
      await expect(
        page.getByRole("form", { name: "Set up a new organization" }),
      ).toHaveCount(0);
    });

    const token = link.slice(link.lastIndexOf("/") + 1);
    expect(
      JSON.stringify(readLog(join(userData, "logs"), "main.log")),
    ).not.toContain(token);
    expect(readIfThere(join(userData, "secrets.json"))).not.toContain(token);
  });
});

test("Set up a new organization says what is wrong with a pasted link, and a spent one opens no form", async () => {
  await withRealServer(async (server) => {
    const link = await server.firstAdminLink();
    await server.createOwner(OWNER);

    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);

      await setUpWith(page, server.origin);
      await expect(
        page.getByText(
          "Paste the first admin link from your server's logs, such as https://verdikt.your-company.com/invite/…",
        ),
      ).toBeVisible();
      await expect(page).toHaveURL(/settings\/organization$/u);

      await setUpWith(page, link);

      await expect(
        page.getByRole("heading", { name: "This invitation was already used" }),
      ).toBeVisible();
      await expect(page.getByLabel("Password")).toHaveCount(0);
    });
  });
});

test("an invitation starts a second app on Join, connects the member, and works once", async () => {
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const invitation = await server.createInvitation(
      await server.signIn(OWNER),
    );
    const appLink = await server.appLinkOf(invitation);
    const token = tokenOf(appLink);
    const userData = test.info().outputPath("member-data");

    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();

        await expect(joinScreen(page)).toBeVisible();
        await expect(
          page.getByText(
            `${OWNER.email.split("@")[0] ?? ""} invited you to ${ORGANIZATION}`,
          ),
        ).toBeVisible();
        await createPassword(page, MEMBER);

        await expect(heading(page)).toBeVisible();
        await openOrganization(app, page);
        const card = page.getByLabel("Organization", { exact: true });
        await expect(card).toContainText(MEMBER.email);
        await expect(card).toContainText("Member");

        expect(await followLink(app, appLink)).toBe(true);

        await expect(
          page.getByRole("heading", {
            name: "This invitation was already used",
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Back to Verdikt" }),
        ).toBeVisible();
      },
      { args: [appLink] },
    );

    expect(
      JSON.stringify(readLog(join(userData, "logs"), "main.log")),
    ).not.toContain(token);
    expect(readIfThere(join(userData, "secrets.json"))).not.toContain(token);
  });
});
