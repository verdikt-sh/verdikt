import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import {
  CONVERSATIONS_FEATURE,
  SEND_RULES_FEATURE,
} from "@repo/server-contract/protocol";

import { withApp } from "./launch-app.js";
import { NEW_TASK_URL, heading as newTaskHeading } from "./new-task-screen.js";
import {
  APP_URL,
  appLink,
  connectedApp,
  createPassword,
  EMAIL,
  followLink,
  joinScreen,
  openApp,
  openOrganization,
  organizationCard,
  publicScheme,
  type Theme,
  tokenColor,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

type ScriptedLink = TestServerScript["links"][number];

const PASSWORD = "staple-battery-horse";

const LINKS = {
  join: {
    token: "join",
    kind: "invitation",
    state: "valid",
    invitedBy: "Léa Moreau",
    email: EMAIL,
  },
  open: {
    token: "open",
    kind: "invitation",
    state: "valid",
    invitedBy: "Léa Moreau",
    email: null,
  },
  used: {
    token: "used",
    kind: "invitation",
    state: "used",
    invitedBy: null,
    email: null,
  },
  expired: {
    token: "expired",
    kind: "invitation",
    state: "expired",
    invitedBy: null,
    email: null,
  },
  firstAdmin: {
    token: "first-admin",
    kind: "first-admin",
    state: "valid",
    invitedBy: null,
    email: null,
  },
  reset: {
    token: "reset",
    kind: "reset",
    state: "valid",
    invitedBy: "Léa Moreau",
    email: EMAIL,
  },
} satisfies Record<string, ScriptedLink>;

const SCRIPT: TestServerScript = { ...NORTHWIND, links: Object.values(LINKS) };

const JOIN_TEXT =
  "Léa Moreau invited you to Northwind on verdikt.northwind.dev. Create your password to sign in.";

const USED_TEXT =
  "An invitation link works once. Ask an admin of Northwind for a new one. If you already created your password, connect with it in Settings › Organization.";

async function open(
  app: ElectronApplication,
  page: Page,
  token: string,
  kind: "join" | "reset" = "join",
): Promise<void> {
  expect(
    await followLink(
      app,
      appLink({ scheme: await publicScheme(app), kind, token }),
    ),
  ).toBe(true);
  await expect(joinScreen(page)).toBeVisible();
  await expect(page).toHaveURL(`${APP_URL}join`);
}

function withNorthwind(
  use: (app: ElectronApplication, server: TestServer) => Promise<void>,
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(SCRIPT);
  return withApp(
    test.info().outputPath("user-data"),
    (app) => use(app, server),
    { env: server.env },
  );
}

for (const theme of ["light", "dark"] satisfies Theme[]) {
  test(`join matches the mockup in the ${theme} theme`, async () => {
    await withNorthwind(async (app) => {
      const page = await openApp(app, theme);
      await open(app, page, LINKS.join.token);

      const screen = joinScreen(page);
      const heading = page.getByRole("heading", { name: "Join Northwind" });
      await expect(heading).toBeVisible();
      await expect(screen.getByText(JOIN_TEXT)).toBeVisible();
      const email = page.getByLabel("Email");
      await expect(email).toHaveValue(EMAIL);
      await expect(email).toHaveAttribute("readonly");
      await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
      await expect(
        page.getByLabel("Password", { exact: true }),
      ).toHaveAttribute("placeholder", "At least 12 characters");
      await expect(page.getByLabel("Confirm password")).toHaveAttribute(
        "placeholder",
        "Once more",
      );
      await expect(
        page.getByRole("button", { name: /^Create password and join/ }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Not now" })).toBeVisible();
      await expect(
        screen.getByText("Connecting shares what is already on this device"),
      ).toHaveCount(0);

      await expect(screen.locator("> div")).toHaveCSS("max-width", "528px");
      const tile = screen.getByText("N", { exact: true });
      await expect(tile).toHaveCSS("width", "44px");
      await expect(tile).toHaveCSS("height", "44px");
      await expect(tile).toHaveCSS("font-size", "20px");
      await expect(tile).toHaveCSS("font-weight", "600");
      await expect(tile).toHaveCSS("border-radius", "22%");
      await expect(tile).toHaveCSS(
        "background-color",
        await tokenColor(page, "var(--foreground)"),
      );
      await expect(tile).toHaveCSS(
        "color",
        await tokenColor(page, "var(--background)"),
      );
      await expect(heading).toHaveCSS("font-size", "22px");
      await expect(heading).toHaveCSS("font-weight", "600");
      await expect(heading).toHaveCSS("line-height", "30.8px");
      await expect(heading).toHaveCSS("letter-spacing", "-0.33px");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColor(page, "var(--foreground)"),
      );
      const intro = screen.getByText(JOIN_TEXT);
      await expect(intro).toHaveCSS("font-size", "13px");
      await expect(intro).toHaveCSS("line-height", "20px");
      await expect(intro).toHaveCSS(
        "color",
        await tokenColor(page, "var(--muted-foreground)"),
      );
      const host = screen.getByText("verdikt.northwind.dev");
      await expect(host).toHaveCSS("font-size", "12px");
      await expect(host).toHaveCSS("line-height", "20px");
      await expect(page.getByText("Email", { exact: true })).toHaveCSS(
        "font-size",
        "12.5px",
      );
      for (const field of [
        email,
        page.getByLabel("Password", { exact: true }),
        page.getByLabel("Confirm password"),
      ]) {
        await expect(field).toHaveCSS("height", "32px");
      }
      await expect(email).toHaveCSS(
        "color",
        await tokenColor(page, "var(--muted-foreground)"),
      );
      const password = await page
        .getByLabel("Password", { exact: true })
        .boundingBox();
      const confirm = await page.getByLabel("Confirm password").boundingBox();
      const column = await email.boundingBox();
      expect(password?.y).toBe(confirm?.y);
      expect(password?.width).toBe(confirm?.width);
      expect((password?.width ?? 0) * 2 + 12).toBeCloseTo(
        column?.width ?? 0,
        0,
      );
      await expect(
        page.getByRole("button", { name: /^Create password and join/ }),
      ).toHaveCSS("height", "28px");
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });

  test(`join-used matches the mockup in the ${theme} theme`, async () => {
    await withNorthwind(async (app) => {
      const page = await openApp(app, theme);
      await open(app, page, LINKS.used.token);

      const heading = page.getByRole("heading", {
        name: "This invitation was already used",
      });
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS("font-size", "22px");
      await expect(page.getByText(USED_TEXT)).toBeVisible();
      await expect(
        joinScreen(page).getByText("N", { exact: true }),
      ).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });

      await page
        .getByRole("link", { name: "Open Settings › Organization" })
        .click();
      await expect(page).toHaveURL(`${APP_URL}settings/organization`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Organization",
      );
    });
  });
}

test("Continue solo leaves a used link for the app", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.used.token);

    await page.getByRole("link", { name: "Continue solo" }).click();

    await expect(newTaskHeading(page)).toBeVisible();
    await expect(page).toHaveURL(NEW_TASK_URL);
  });
});

test("Join lists what is sent to the organization, conversations only when the server keeps them", async () => {
  await withNorthwind(async (app, server) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.open.token);
    await expect(
      page.getByRole("button", { name: /^Create password and join/ }),
    ).toBeVisible();
    const sent = joinScreen(page).getByRole("region", {
      name: "What is sent to Northwind",
    });
    await expect(sent.getByText("Documents")).toBeVisible();
    await expect(sent.getByText("Conversations", { exact: true })).toHaveCount(
      0,
    );
    await page.getByRole("link", { name: "Not now" }).click();
    await expect(newTaskHeading(page)).toBeVisible();

    server.write({ ...SCRIPT, features: [CONVERSATIONS_FEATURE] });
    await open(app, page, LINKS.open.token);
    await expect(
      sent.getByText("Conversations", { exact: true }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});

test("Join tells what the organization requires, what stays a choice, and leaves out what it does not accept", async () => {
  await withNorthwind(async (app, server) => {
    server.write({
      ...SCRIPT,
      features: [CONVERSATIONS_FEATURE, SEND_RULES_FEATURE],
      sending: {
        rules: { frictions: "never", load: "choice", documents: "required" },
        full: [],
        revision: 1,
      },
    });
    const page = await openApp(app, "light");
    await open(app, page, LINKS.open.token);

    const sent = joinScreen(page)
      .getByRole("region", { name: "What is sent to Northwind" })
      .getByRole("listitem");
    await expect(sent.filter({ hasText: "Tasks, comments" })).toContainText(
      "Always",
    );
    await expect(sent.filter({ hasText: "Documents" })).toContainText("Always");
    await expect(
      sent.filter({ hasText: "Load of the computer" }),
    ).toContainText("Your choice, off");
    await expect(sent.filter({ hasText: "Frictions" })).toHaveCount(0);
  });
});

test("a reset link asks for a new password only, and signs the member in", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.reset.token, "reset");

    await expect(
      page.getByRole("heading", { name: "Choose a new password" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        `For ${EMAIL} in Northwind on verdikt.northwind.dev. Your old password no longer works.`,
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveCount(0);
    await createPassword(page, { password: PASSWORD });

    await expect(newTaskHeading(page)).toBeVisible();
    await openOrganization(app, page);
    await expect(organizationCard(page)).toContainText(EMAIL);
  });
});

test("the first admin types an email, then joins as the owner", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.firstAdmin.token);

    await expect(
      page.getByText(
        "You are the owner of Northwind on verdikt.northwind.dev. Create your password to sign in.",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Email")).toBeFocused();
    await expect(page.getByLabel("Email")).not.toHaveAttribute("readonly");
    await createPassword(page, {
      email: "marie@northwind.dev",
      password: PASSWORD,
    });

    await expect(newTaskHeading(page)).toBeVisible();
    await openOrganization(app, page);
    const card = organizationCard(page);
    await expect(card).toContainText("marie@northwind.dev");
    await expect(card).toContainText("Owner");
  });
});

test("an expired link and an unknown one say they no longer work", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.expired.token);
    await expect(
      page.getByRole("heading", { name: "This invitation no longer works" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "It expired or was cancelled. Ask an admin of Northwind for a new one.",
      ),
    ).toBeVisible();

    await open(app, page, "forged");

    await expect(
      page.getByRole("heading", { name: "This link doesn't work" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "verdikt.northwind.dev doesn't know this link. Ask an admin for a new one.",
      ),
    ).toBeVisible();
    await page.getByRole("link", { name: "Continue solo" }).click();
    await expect(newTaskHeading(page)).toBeVisible();
  });
});

test("a server out of reach says so, then Try again opens the link", async () => {
  await withNorthwind(async (app, server) => {
    const page = await openApp(app, "light");
    server.write({ ...SCRIPT, answers: "unreachable" });
    await open(app, page, LINKS.open.token);

    await expect(
      page.getByRole("heading", { name: "Can't reach verdikt.northwind.dev." }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Check your network, then try again. The link still works.",
      ),
    ).toBeVisible();
    server.write(SCRIPT);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(
      page.getByRole("heading", { name: "Join Northwind" }),
    ).toBeVisible();
  });
});

test("a reset link to a server out of reach still asks for a new password", async () => {
  await withNorthwind(async (app, server) => {
    const page = await openApp(app, "light");
    server.write({ ...SCRIPT, answers: "unreachable" });
    await open(app, page, LINKS.reset.token, "reset");

    await expect(
      page.getByRole("main", { name: "Choose a new password" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Can't reach verdikt.northwind.dev." }),
    ).toBeVisible();
    server.write(SCRIPT);
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(
      page.getByRole("heading", { name: "Choose a new password" }),
    ).toBeVisible();
  });
});

test("the form says what is missing, and ⌘↵ creates the password and joins", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.open.token);
    await expect(page.getByLabel("Email")).toBeFocused();

    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByText("Enter your email.")).toBeVisible();
    await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
    await page.getByLabel("Email").fill("sam@northwind.dev");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(`${PASSWORD}!`);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(
      page.getByText("The two passwords don't match."),
    ).toBeVisible();
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(newTaskHeading(page)).toBeVisible();
    await openOrganization(app, page);
    const card = organizationCard(page);
    await expect(card).toContainText("sam@northwind.dev");
    await expect(card).toContainText("Member");
  });
});

test("Not now leaves the link and goes back to the app", async () => {
  await withNorthwind(async (app) => {
    const page = await openApp(app, "light");
    await open(app, page, LINKS.open.token);

    await page.getByRole("link", { name: "Not now" }).click();

    await expect(newTaskHeading(page)).toBeVisible();
    await expect(page).toHaveURL(NEW_TASK_URL);
  });
});

test("an invitation that arrives while connected says this Mac is already in Northwind, and Back to Verdikt keeps the session", async () => {
  await withNorthwind(async (app) => {
    const page = await connectedApp(app, "light");
    await open(app, page, LINKS.open.token);
    await expect(
      page.getByRole("heading", { name: "You're already in Northwind" }),
    ).toBeVisible();
    await expect(joinScreen(page)).toContainText(EMAIL);
    await expect(
      page.getByRole("form", { name: "Create your password" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Back to Verdikt/u }),
    ).toBeFocused();
    await expectNoAccessibilityViolations(page, { electron: true });

    await page.getByRole("button", { name: /Back to Verdikt/u }).click();

    await expect(newTaskHeading(page)).toBeVisible();
    await openOrganization(app, page);
    await expect(organizationCard(page)).toContainText(EMAIL);
  });
});
