import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

import { sendKeys, shortcut } from "./key-events.js";
import { waitForLine } from "./log-files.js";
import { heading } from "./new-task-screen.js";

export const APP_URL = "verdikt-app://app/";
export const ADDRESS = "https://verdikt.northwind.dev";
export const EMAIL = "alex@northwind.dev";
const PASSWORD = "correct-horse";

export type Theme = "light" | "dark";

export async function openApp(
  app: ElectronApplication,
  theme: Theme,
): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  await page.emulateMedia({ colorScheme: theme });
  await expect(page.locator("html")).toHaveClass(
    theme === "dark" ? /dark/ : /^(?!.*dark)/,
  );
  return page;
}

export async function reopenApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  const userData = await app.evaluate(({ app: electronApp }) =>
    electronApp.getPath("userData"),
  );
  await waitForLine(join(userData, "logs"), {
    file: "main.log",
    match: (line) => line.service === "main" && line.msg === "host ready",
  });
  return page;
}

async function leaveTheTerminal(page: Page): Promise<void> {
  await page.evaluate(() => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest(".xterm") !== null) {
      focused.blur();
    }
  });
}

export function organizationCard(page: Page): Locator {
  return page.getByRole("region", { name: "Connection", exact: true });
}

export function connectionLine(page: Page, title: "Server" | "You"): Locator {
  return organizationCard(page)
    .locator("> div > div")
    .filter({ has: page.getByText(title, { exact: true }) });
}

export function devicesGroup(page: Page): Locator {
  return page.getByRole("region", { name: "Your devices" });
}

export function linkForm(page: Page): Locator {
  return page.getByRole("form", { name: "Use a link" });
}

export function disconnectButton(page: Page): Locator {
  return page
    .getByRole("region", { name: "Join or leave" })
    .getByRole("button", { name: "Disconnect" });
}

export async function openOrganization(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  const shown = await shownOrganisation(page);
  await expect(async () => {
    await leaveTheTerminal(page);
    await sendKeys(app, shortcut("settings").slice(0, 1));
    await expect(page).toHaveURL(/\/settings\//u, { timeout: 1000 });
  }).toPass();
  await openOrganizationSection(page, shown);
}

async function shownOrganisation(page: Page): Promise<string | null> {
  if (page.url().includes("/settings/")) {
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/\/settings\//u);
  }
  const footer = sidebar(page).locator("footer");
  const solo = footer.getByRole("link", { name: /Personal/u });
  const menu = footer.locator("[aria-haspopup='menu']");
  await expect(solo.or(menu)).toBeVisible();
  if (await solo.isVisible()) return null;
  const name = await menu.evaluate((trigger) =>
    [...trigger.children]
      .find((child) => child.getAttribute("aria-hidden") !== "true")
      ?.textContent?.trim(),
  );
  return name === undefined || name === "Personal" ? null : name;
}

async function openOrganizationSection(
  page: Page,
  shown: string | null,
): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Settings" });
  if (shown === null) {
    await nav.getByRole("link", { name: "Organizations", exact: true }).click();
    await expect(page).toHaveURL(`${APP_URL}settings/organizations`);
    await expect(linkForm(page)).toBeVisible();
    return;
  }
  await nav
    .getByRole("group", { name: shown, exact: true })
    .getByRole("link", { name: "Organization", exact: true })
    .click();
  await expect(page).toHaveURL(ORGANIZATION_PAGE);
  await expect(organizationCard(page)).toBeVisible();
}

const ORGANIZATION_PAGE = new RegExp(
  `^${APP_URL}settings/organizations/[^/]+$`,
  "u",
);

export async function connect(
  page: Page,
  values: { server?: string; password?: string } = {},
): Promise<void> {
  await page.getByLabel("Server").fill(values.server ?? ADDRESS);
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(values.password ?? PASSWORD);
  await page
    .getByRole("form", { name: "Connect with an existing account" })
    .getByRole("button", { name: /^(Connect|Try again)\b/u })
    .click();
}

export async function connectedApp(
  app: ElectronApplication,
  theme: Theme,
): Promise<Page> {
  const page = await openApp(app, theme);
  await openOrganization(app, page);
  await connect(page);
  await expect(organizationCard(page)).toBeVisible();
  return page;
}

export async function comeToTheFront(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
  });
}

export function tokenColor(page: Page, value: string): Promise<string> {
  return page.evaluate((color) => {
    const probe = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    return computed;
  }, value);
}

export function sidebar(page: Page): Locator {
  return page.getByRole("complementary", { name: "Sidebar" });
}

export async function openSpaceMenu(
  page: Page,
  shown: string,
): Promise<Locator> {
  await sidebar(page)
    .locator("footer")
    .getByRole("button", { name: shown })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

function shownSpace(page: Page, name: string): Locator {
  return sidebar(page).locator("footer").getByRole("button", { name });
}

export function moveQuestion(page: Page, organization: string): Locator {
  return page.getByRole("dialog", { name: `Move to ${organization}?` });
}

export async function confirmMove(
  page: Page,
  organization: string,
): Promise<void> {
  const question = moveQuestion(page, organization);
  await question.getByRole("button", { name: /^Move/u }).click();
  await expect(question).toHaveCount(0);
}

export async function moveToOrganization(
  page: Page,
  { title, organization }: { title: string; organization: string },
): Promise<void> {
  const spaces = await openSpaceMenu(page, organization);
  await spaces.getByRole("menuitemradio", { name: /Personal/u }).click();
  await expect(shownSpace(page, "Personal")).toBeVisible();
  await expect(spaces).toHaveCount(0);
  await sidebar(page)
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: title, exact: true })
    .or(
      sidebar(page).getByRole("treeitem", {
        level: 1,
        name: `${title}, off`,
        exact: true,
      }),
    )
    .click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: `Move to ${organization}` })
    .click();
  await confirmMove(page, organization);
  await page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: `Moved to ${organization}` })
    .getByRole("button", { name: "Open" })
    .click();
  await expect(shownSpace(page, organization)).toBeVisible();
}

export async function openOrganizationFromFoot(
  page: Page,
  shown: string,
): Promise<void> {
  await leaveTheTerminal(page);
  await expect
    .poll(() =>
      page.evaluate(
        () => (document.activeElement?.closest(".xterm") ?? null) !== null,
      ),
    )
    .toBe(false);
  await expect(shownSpace(page, shown)).toBeVisible();
  await sidebar(page)
    .locator("footer")
    .getByRole("link", { name: "Settings" })
    .click();
  await openOrganizationSection(page, shown === "Personal" ? null : shown);
}

export function insightsRow(page: Page): Locator {
  return sidebar(page)
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: /^Insights/u });
}

export async function publicScheme(app: ElectronApplication): Promise<string> {
  const packaged = await app.evaluate(
    ({ app: electronApp }) => electronApp.isPackaged,
  );
  return packaged ? "verdikt-test" : "verdikt-dev";
}

export function appLink({
  scheme,
  kind = "join",
  server = ADDRESS,
  token,
}: {
  scheme: string;
  kind?: "join" | "reset";
  server?: string;
  token: string;
}): string {
  const query = new URLSearchParams({ server, token });
  return `${scheme}://${kind}?${query.toString()}`;
}

export async function followLink(
  app: ElectronApplication,
  url: string,
): Promise<boolean> {
  return app.evaluate(({ app: electronApp }, link) => {
    let handled = false;
    electronApp.emit(
      "open-url",
      {
        preventDefault: () => {
          handled = true;
        },
      },
      link,
    );
    return handled;
  }, url);
}

export function joinScreen(page: Page): Locator {
  return page.getByRole("main", {
    name: /^(Join an organization|Choose a new password)$/,
  });
}

export const NAME_TYPED_ON_JOIN = "Sam Rivera";

export async function createPassword(
  page: Page,
  values: { email?: string; password: string },
): Promise<void> {
  if (values.email !== undefined) {
    await page.getByLabel("Email").fill(values.email);
  }
  const name = page.getByLabel("Your name");
  if ((await name.count()) > 0) {
    await name.fill(NAME_TYPED_ON_JOIN);
  }
  await page.getByLabel("Password", { exact: true }).fill(values.password);
  await page.getByLabel("Confirm password").fill(values.password);
  await page
    .getByRole("button", {
      name: /^(Create password and join|Save password and sign in)/,
    })
    .click();
}

export function docLink({
  scheme,
  server = ADDRESS,
  taskId,
  path,
}: {
  scheme: string;
  server?: string;
  taskId: string;
  path: string;
}): string {
  const query = new URLSearchParams({ server, task: taskId, path });
  return `${scheme}://doc?${query.toString()}`;
}

export function commandMenu(page: Page): Locator {
  return page.getByRole("dialog", { name: "Command menu" });
}

export async function pasteInCommandMenu(
  app: ElectronApplication,
  page: Page,
  text: string,
): Promise<Locator> {
  await expect(async () => {
    await sendKeys(app, shortcut("command-menu"));
    await expect(commandMenu(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.getByRole("combobox")).toBeFocused();
  await app.evaluate(async ({ BrowserWindow, clipboard }, pasted) => {
    await clipboard.writeText(pasted);
    BrowserWindow.getAllWindows()[0]?.webContents.paste();
  }, text);
  await expect(page.getByRole("combobox")).toHaveValue(text);
  return commandMenu(page).getByRole("group", { name: "Verdikt link" });
}
