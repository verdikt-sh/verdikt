import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import {
  ADDRESS,
  appLink,
  connectedApp,
  connectionLine,
  devicesGroup,
  disconnectButton,
  EMAIL,
  followLink,
  joinScreen,
  publicScheme,
  type Theme,
  tokenColor,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const INVITATION_URL = `${ADDRESS}/invite/k7Qm2x9RtVbA4nLp`;

const RESET_URL = `${ADDRESS}/reset/Zp4cW8sJ1uYd6HqE`;

const AS_ADMIN: TestServerScript = {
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
      id: "lea",
      name: "Léa Moreau",
      email: "lea@northwind.dev",
      role: "admin",
      deviceCount: 1,
    },
    {
      id: "alex",
      name: "Alex Martin",
      email: EMAIL,
      role: "admin",
      deviceCount: 2,
    },
    {
      id: "thomas",
      name: "Thomas Petit",
      email: "thomas@northwind.dev",
      role: "member",
      deviceCount: 2,
    },
    {
      id: "ines",
      name: "Inès Laurent",
      email: "ines@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
};

function withNorthwind(
  script: TestServerScript,
  use: (app: ElectronApplication) => Promise<void>,
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(script);
  return withApp(test.info().outputPath("user-data"), use, {
    env: server.env,
  });
}

function membersSection(page: Page): Locator {
  return page.getByRole("region", { name: "Members" });
}

function row(page: Page, name: string): Locator {
  return membersSection(page).getByRole("listitem").filter({ hasText: name });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

async function openMenu(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

async function heightOf(locator: Locator): Promise<number> {
  await locator.evaluate((element) =>
    Promise.all(element.getAnimations().map(({ finished }) => finished)),
  );
  return (await locator.boundingBox())?.height ?? 0;
}

async function clipboardOf(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

for (const theme of ["light", "dark"] satisfies Theme[]) {
  test(`settings-admin matches the mockup in the ${theme} theme`, async () => {
    await withNorthwind(AS_ADMIN, async (app) => {
      const page = await connectedApp(app, theme);
      const section = membersSection(page);

      await expect(section.getByRole("heading", { name: "Members" })).toHaveCSS(
        "font-size",
        "13px",
      );
      await expect(section.getByText("5", { exact: true })).toBeVisible();
      await expect(section.getByRole("listitem")).toHaveCount(5);
      const thomas = row(page, "Thomas Petit");
      await expect(thomas).toHaveCSS("height", "52px");
      const avatar = thomas.getByText("T", { exact: true });
      await expect(avatar).toHaveCSS("width", "28px");
      await expect(avatar).toHaveCSS("height", "28px");
      await expect(avatar).toHaveCSS("font-size", "11px");
      await expect(avatar).toHaveCSS("font-weight", "600");
      await expect(avatar).toHaveCSS(
        "background-color",
        await tokenColor(page, "var(--muted)"),
      );
      await expect(thomas.getByText("Thomas Petit")).toHaveCSS(
        "font-size",
        "13px",
      );
      await expect(thomas.getByText("Thomas Petit")).toHaveCSS(
        "font-weight",
        "400",
      );
      await expect(thomas.getByText("thomas@northwind.dev")).toHaveCSS(
        "font-size",
        "12.5px",
      );
      const role = thomas.getByText("Member", { exact: true });
      await expect(role).toHaveCSS("font-size", "12.5px");
      await expect(role).toHaveCSS(
        "color",
        await tokenColor(page, "var(--muted-foreground)"),
      );
      await expect(row(page, "Alex Martin").getByText("You")).toBeVisible();
      const locked = {
        "Alex Martin":
          "This is you. To leave on this device, disconnect below.",
        "Marie Dubois": "An owner can't be changed from here.",
      };
      for (const [name, why] of Object.entries(locked)) {
        const actions = row(page, name).getByRole("button", {
          name: `Actions for ${name}: ${why}`,
        });
        await expect(actions).toHaveAttribute("aria-disabled", "true");
        await actions.focus();
        await expect(
          page.getByRole("tooltip").filter({ hasText: why }),
        ).toBeVisible();
        await actions.press("Enter");
        await expect(page.getByRole("menu")).toHaveCount(0);
      }
      await expect(
        thomas.getByRole("button", { name: "Actions for Thomas Petit" }),
      ).toHaveCSS("width", "28px");
      const invite = section.getByRole("button", { name: "Invite" });
      await expect(invite).toHaveCSS("height", "28px");
      await expect(
        page.getByText("Admin", { exact: true }).first(),
      ).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });

  test(`members-menu matches the mockup in the ${theme} theme`, async () => {
    await withNorthwind(AS_ADMIN, async (app) => {
      const page = await connectedApp(app, theme);

      const menu = await openMenu(page, "Thomas Petit");

      await expect(menu).toHaveCSS("width", "224px");
      const reset = menu.getByRole("menuitem", { name: "Reset password…" });
      await expect(reset).toHaveCSS("font-size", "13px");
      expect(await heightOf(menu)).toBeCloseTo(70.1, 0);
      expect(await heightOf(reset)).toBeCloseTo(26.6, 0);
      await expect(menu.getByRole("separator")).toBeVisible();
      const remove = menu.getByRole("menuitem", {
        name: "Remove from Northwind",
      });
      await expect(remove).toHaveCSS(
        "color",
        await tokenColor(page, "var(--destructive-ink)"),
      );
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });

  test(`members-invite matches the mockup in the ${theme} theme, and ⌘↵ copies the link`, async () => {
    await withNorthwind(AS_ADMIN, async (app) => {
      const page = await connectedApp(app, theme);

      await membersSection(page)
        .getByRole("button", { name: "Invite" })
        .click();

      const dialog = page.getByRole("dialog", { name: "Invite to Northwind" });
      await expect(dialog).toHaveCSS("width", "480px");
      const title = dialog.getByRole("heading", {
        name: "Invite to Northwind",
      });
      await expect(title).toHaveCSS("font-size", "15px");
      await expect(title).toHaveCSS("font-weight", "600");
      const text = dialog.getByText(
        "Send this link yourself. It works once, for 7 days, and the person joins as a member. It is not shown again.",
      );
      await expect(text).toHaveCSS("font-size", "13px");
      await expect(text).toHaveCSS(
        "color",
        await tokenColor(page, "var(--muted-foreground)"),
      );
      const link = dialog.getByLabel("Link");
      await expect(link).toHaveText(INVITATION_URL);
      await expect(link).toHaveCSS("font-size", "12px");
      await expect(link).toHaveCSS("font-family", /JetBrains Mono/);
      await expect(link).toHaveCSS("text-overflow", "ellipsis");
      const box = await dialog.boundingBox();
      const once = await dialog
        .getByText("Works once", { exact: true })
        .boundingBox();
      expect((once?.x ?? 0) + (once?.width ?? 0)).toBeLessThanOrEqual(
        (box?.x ?? 0) + (box?.width ?? 0) - 20,
      );
      await expect(dialog.getByText("Works once", { exact: true })).toHaveCSS(
        "font-size",
        "11px",
      );
      expect(await heightOf(dialog)).toBeCloseTo(200.1, 0);
      expect(
        await heightOf(dialog.getByText("Works once", { exact: true })),
      ).toBeCloseTo(21.7, 0);
      expect(await heightOf(link)).toBeCloseTo(17.1, 0);
      expect(await heightOf(title)).toBeCloseTo(21.4, 0);
      expect(await heightOf(text)).toBeCloseTo(38, 0);
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: /^Copy link/ }),
      ).toHaveCSS("height", "28px");
      await expectNoAccessibilityViolations(page, { electron: true });

      await page.keyboard.press("ControlOrMeta+Enter");

      await expect(dialog).toHaveCount(0);
      await expect(toast(page, "Invitation link copied")).toContainText(
        "It works once: send it to the person you invite.",
      );
      expect(await clipboardOf(app)).toBe(INVITATION_URL);
    });
  });

  test(`members-reset matches the mockup in the ${theme} theme`, async () => {
    await withNorthwind(AS_ADMIN, async (app) => {
      const page = await connectedApp(app, theme);
      const menu = await openMenu(page, "Thomas Petit");

      await menu.getByRole("menuitem", { name: "Reset password…" }).click();

      const dialog = page.getByRole("dialog", {
        name: "Reset Thomas Petit's password?",
      });
      await expect(dialog).toHaveCSS("width", "480px");
      await expect(
        dialog.getByText(
          "Their password stops working and their 2 devices are signed out at once. You get a link to send them: it opens Verdikt on a new password.",
        ),
      ).toBeVisible();
      await expect(dialog.getByLabel("Link")).toHaveText(RESET_URL);
      await expect(dialog.getByRole("button", { name: "Close" })).toHaveCount(
        0,
      );
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expectNoAccessibilityViolations(page, { electron: true });

      await dialog
        .getByRole("button", { name: /^Reset and copy link/ })
        .click();

      await expect(dialog).toHaveCount(0);
      await expect(toast(page, "Reset link copied")).toContainText(
        "Send it to Thomas Petit. Their old password no longer works.",
      );
      expect(await clipboardOf(app)).toBe(RESET_URL);
      await expect(
        page.getByRole("button", { name: "Actions for Léa Moreau" }),
      ).toBeEnabled();
    });
  });

  test(`members-removed matches the mockup once the removal is confirmed in the ${theme} theme`, async () => {
    await withNorthwind(AS_ADMIN, async (app) => {
      const page = await connectedApp(app, theme);
      const menu = await openMenu(page, "Thomas Petit");

      await menu
        .getByRole("menuitem", { name: "Remove from Northwind" })
        .click();

      const dialog = page.getByRole("dialog", {
        name: "Remove Thomas Petit from Northwind?",
      });
      await expect(dialog).toHaveCSS("width", "480px");
      await expect(
        dialog.getByText(
          "They are signed out of every device at once. Their documents stay.",
        ),
      ).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Close" })).toHaveCount(
        0,
      );
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expect(page.getByText("thomas@northwind.dev")).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });

      await dialog.getByRole("button", { name: /^Remove/ }).click();

      await expect(dialog).toHaveCount(0);
      await expect(membersSection(page).getByRole("listitem")).toHaveCount(4);
      await expect(row(page, "Thomas Petit")).toHaveCount(0);
      await expect(
        membersSection(page).getByText("4", { exact: true }),
      ).toBeVisible();
      const removed = toast(page, "Thomas Petit removed");
      await expect(removed).toContainText(
        "Signed out of their 2 devices at once.",
      );
      await expect(removed).toHaveCSS("opacity", "1");
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });
}

test("Cancel revokes the invitation the dialog issued", async () => {
  await withNorthwind(AS_ADMIN, async (app) => {
    const page = await connectedApp(app, "light");
    const invite = membersSection(page).getByRole("button", { name: "Invite" });

    await invite.click();
    const dialog = page.getByRole("dialog", { name: "Invite to Northwind" });
    await expect(dialog.getByLabel("Link")).toHaveText(INVITATION_URL);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    expect(
      await followLink(
        app,
        appLink({ scheme: await publicScheme(app), token: "k7Qm2x9RtVbA4nLp" }),
      ),
    ).toBe(true);
    await expect(joinScreen(page)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "This invitation no longer works" }),
    ).toBeVisible();
  });
});

test("focus goes back to Invite, to the row's menu, or to the next row after a confirmed removal", async () => {
  await withNorthwind(AS_ADMIN, async (app) => {
    const page = await connectedApp(app, "light");
    const invite = membersSection(page).getByRole("button", { name: "Invite" });

    await invite.click();
    const inviting = page.getByRole("dialog", { name: "Invite to Northwind" });
    await expect(inviting.getByLabel("Link")).toHaveText(INVITATION_URL);
    await page.keyboard.press("Escape");
    await expect(inviting).toHaveCount(0);
    await expect(invite).toBeFocused();

    const menu = await openMenu(page, "Thomas Petit");
    await menu.getByRole("menuitem", { name: "Reset password…" }).click();
    const resetting = page.getByRole("dialog", {
      name: "Reset Thomas Petit's password?",
    });
    await expect(resetting.getByLabel("Link")).toHaveText(RESET_URL);
    await resetting.getByRole("button", { name: "Cancel" }).click();
    await expect(resetting).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Actions for Thomas Petit" }),
    ).toBeFocused();

    const again = await openMenu(page, "Thomas Petit");
    await again
      .getByRole("menuitem", { name: "Remove from Northwind" })
      .click();
    const removing = page.getByRole("dialog", {
      name: "Remove Thomas Petit from Northwind?",
    });
    await expect(
      removing.getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(removing).toHaveCount(0);
    await expect(row(page, "Thomas Petit")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Actions for Thomas Petit" }),
    ).toBeFocused();

    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Remove from Northwind" }).click();
    await expect(
      removing.getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(removing).toHaveCount(0);
    await expect(row(page, "Thomas Petit")).toHaveCount(0);
    await expect(page.locator(":focus")).toHaveAttribute(
      "aria-label",
      /^Actions for /,
    );
  });
});

test("a member sees no members", async () => {
  await withNorthwind(
    { ...AS_ADMIN, accounts: NORTHWIND.accounts },
    async (app) => {
      const page = await connectedApp(app, "light");

      await expect(devicesGroup(page)).toBeVisible();
      await expect(connectionLine(page, "You")).toContainText(
        `${EMAIL} · Member`,
      );
      await expect(disconnectButton(page)).toBeVisible();
      await expect(membersSection(page)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Invite" })).toHaveCount(0);
    },
  );
});
