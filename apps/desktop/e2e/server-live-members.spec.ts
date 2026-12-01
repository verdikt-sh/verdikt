import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import {
  connectTo,
  ORGANIZATION,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  comeToTheFront,
  createPassword,
  joinScreen,
  NAME_TYPED_ON_JOIN,
  openApp,
  openOrganization,
} from "./server-screen.js";

const OWNER = { email: "marie@northwind.dev", password: "owner-password-1" };
const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const NEW_PASSWORD = "member-password-2";

useRealPostgres();

function membersSection(page: Page): Locator {
  return page.getByRole("region", { name: "Members" });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

async function ownerOnOrganization(
  app: ElectronApplication,
  server: RealServer,
): Promise<Page> {
  const page = await openApp(app, "light");
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(membersSection(page)).toBeVisible();
  return page;
}

async function copiedLink(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

test("the owner invites by the dialog, the member joins on a second app, and removing them signs every device out", async () => {
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);

    await withApp(test.info().outputPath("owner-data"), async (owner) => {
      const ownerPage = await ownerOnOrganization(owner, server);
      await expect(membersSection(ownerPage).getByRole("listitem")).toHaveCount(
        1,
      );

      await membersSection(ownerPage)
        .getByRole("button", { name: "Invite" })
        .click();
      const dialog = ownerPage.getByRole("dialog", {
        name: `Invite to ${ORGANIZATION}`,
      });
      await expect(dialog.getByLabel("Link")).toHaveText(
        new RegExp(`^${server.origin}/invite/`),
      );
      await dialog.getByRole("button", { name: /^Copy link/ }).click();
      await expect(toast(ownerPage, "Invitation link copied")).toBeVisible();
      const invitation = await copiedLink(owner);
      expect(invitation).toMatch(new RegExp(`^${server.origin}/invite/`));
      const appLink = await server.appLinkOf(invitation);

      await withApp(
        test.info().outputPath("member-data"),
        async (member) => {
          const memberPage = await member.firstWindow();
          await expect(joinScreen(memberPage)).toBeVisible();
          await createPassword(memberPage, MEMBER);
          await expect(heading(memberPage)).toBeVisible();
          await openOrganization(member, memberPage);
          await expect(
            memberPage.getByLabel("Organization", { exact: true }),
          ).toContainText("Member");

          await comeToTheFront(ownerPage);
          const memberRow = membersSection(ownerPage)
            .getByRole("listitem")
            .filter({ hasText: MEMBER.email });
          await expect(memberRow).toBeVisible();
          await expect(
            membersSection(ownerPage).getByRole("listitem"),
          ).toHaveCount(2);

          await memberRow
            .getByRole("button", { name: /^Actions for / })
            .click();
          await ownerPage
            .getByRole("menuitem", { name: `Remove from ${ORGANIZATION}` })
            .click();
          await ownerPage
            .getByRole("dialog", {
              name: `Remove ${NAME_TYPED_ON_JOIN} from ${ORGANIZATION}?`,
            })
            .getByRole("button", { name: /^Remove/ })
            .click();

          await expect(
            toast(ownerPage, `${NAME_TYPED_ON_JOIN} removed`),
          ).toContainText("Signed out of their device at once.");
          await expect(
            membersSection(ownerPage).getByRole("listitem"),
          ).toHaveCount(1);
          expect(await server.sessionsOf(MEMBER.email)).toBe(0);

          await comeToTheFront(memberPage);
          await expect(
            toast(memberPage, `You were signed out of ${ORGANIZATION}.`),
          ).toBeVisible();
          await expect(memberPage.getByLabel("Server")).toBeVisible();
        },
        { args: [appLink] },
      );
    });
  });
});

test("the owner resets a member's password, whose copied link opens Choose a new password and signs them in again", async () => {
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("owner-data"), async (owner) => {
      const ownerPage = await ownerOnOrganization(owner, server);
      const memberRow = membersSection(ownerPage)
        .getByRole("listitem")
        .filter({ hasText: MEMBER.email });

      await memberRow.getByRole("button", { name: /^Actions for / }).click();
      await ownerPage
        .getByRole("menuitem", { name: "Reset password…" })
        .click();
      const dialog = ownerPage.getByRole("dialog", {
        name: "Reset sam's password?",
      });
      await expect(dialog).toContainText("their device is signed out");
      await expect(dialog.getByLabel("Link")).toHaveText(
        new RegExp(`^${server.origin}/reset/`),
      );
      await dialog
        .getByRole("button", { name: /^Reset and copy link/ })
        .click();
      await expect(toast(ownerPage, "Reset link copied")).toBeVisible();
      expect(await server.sessionsOf(MEMBER.email)).toBe(0);
      const appLink = await server.appLinkOf(await copiedLink(owner));

      await withApp(
        test.info().outputPath("member-data"),
        async (member) => {
          const memberPage = await member.firstWindow();
          await expect(
            memberPage.getByRole("heading", { name: "Choose a new password" }),
          ).toBeVisible();
          await createPassword(memberPage, { password: NEW_PASSWORD });

          await expect(heading(memberPage)).toBeVisible();
          await openOrganization(member, memberPage);
          await expect(
            memberPage.getByLabel("Organization", { exact: true }),
          ).toContainText(MEMBER.email);
        },
        { args: [appLink] },
      );
    });

    await expect(server.signIn(MEMBER)).rejects.toThrow(
      "the sign-in was refused",
    );
    await expect(
      server.signIn({ ...MEMBER, password: NEW_PASSWORD }),
    ).resolves.toEqual(expect.any(String));
  });
});
