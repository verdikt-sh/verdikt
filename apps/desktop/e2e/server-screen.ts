import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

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

export async function openOrganization(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await expect(async () => {
    await leaveTheTerminal(page);
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.sendInputEvent({
        type: "keyDown",
        keyCode: ",",
        modifiers: ["meta"],
      });
    });
    await expect(page).toHaveURL(`${APP_URL}settings/organization`, {
      timeout: 1000,
    });
  }).toPass();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Organization",
  );
}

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
  await expect(page.getByLabel("Organization", { exact: true })).toBeVisible();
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
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    contents?.sendInputEvent({
      type: "keyDown",
      keyCode: "k",
      modifiers: ["meta"],
    });
    contents?.sendInputEvent({
      type: "keyUp",
      keyCode: "k",
      modifiers: ["meta"],
    });
  });
  await expect(commandMenu(page)).toBeVisible();
  await expect(page.getByRole("combobox")).toBeFocused();
  await app.evaluate(async ({ BrowserWindow, clipboard }, pasted) => {
    await clipboard.writeText(pasted);
    BrowserWindow.getAllWindows()[0]?.webContents.paste();
  }, text);
  await expect(page.getByRole("combobox")).toHaveValue(text);
  return commandMenu(page).getByRole("group", { name: "Verdikt link" });
}
