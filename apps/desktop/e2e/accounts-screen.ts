import { expect, type Locator, type Page } from "@playwright/test";

import { TERMINAL_ACCOUNT } from "./fake-claude-accounts.js";
import { APP_URL, sidebar } from "./server-screen.js";

export const WORK_ACCOUNT = "robin@northwind.example.com";

export type RunningChoice =
  | "Keep it running"
  | "Restart it now"
  | "Decide in the session";

export type AgentLabel = "Claude" | "Codex" | "Grok";

type SpaceAccountInput = { space: string; email: string; agent?: AgentLabel };

export async function openAgents(page: Page): Promise<void> {
  await sidebar(page)
    .locator("footer")
    .getByRole("link", { name: "Settings" })
    .click();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Agents" })
    .click();
  await expect(
    page.getByRole("region", { name: "Agent accounts" }),
  ).toContainText(TERMINAL_ACCOUNT);
}

export async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(new RegExp(`^${APP_URL}settings`, "u"));
}

export async function addAccountOf(
  page: Page,
  agent: AgentLabel,
): Promise<Locator> {
  await page.getByRole("button", { name: "Add account" }).click();
  await page
    .getByRole("menuitem", { name: new RegExp(`^${agent}`, "u") })
    .click();
  const adding = page.getByRole("group", { name: `New ${agent} account` });
  await expect(adding).toContainText("Finish in your browser.");
  return adding;
}

export async function addAccount(
  page: Page,
  email: string,
  { amongAgents = false }: { amongAgents?: boolean } = {},
): Promise<void> {
  if (amongAgents) {
    await addAccountOf(page, "Claude");
  } else {
    await page.getByRole("button", { name: "Add account" }).click();
  }
  await page.getByRole("button", { name: "Enter a code" }).click();
  await page.getByLabel("Sign-in code").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("button", { name: `Actions for ${email}`, exact: true }),
  ).toBeVisible();
}

export function accountsOf(page: Page, agent: AgentLabel): Locator {
  return page.getByRole("list", { name: `${agent} accounts`, exact: true });
}

export function accountOf(
  page: Page,
  space: string,
  agent: AgentLabel = "Claude",
): Locator {
  return page.getByRole("combobox", {
    name: new RegExp(`^${agent} account of ${space}: `, "u"),
  });
}

export async function pickAccount(
  page: Page,
  { space, email, agent }: SpaceAccountInput,
): Promise<void> {
  await accountOf(page, space, agent).click();
  await page
    .getByRole("option", { name: new RegExp(`^${email}`, "u") })
    .click();
}

export function changeQuestion(
  page: Page,
  { space, email }: SpaceAccountInput,
): Locator {
  return page.getByRole("dialog", { name: `Use ${email} in ${space}?` });
}

export async function changeAccount(
  page: Page,
  change: SpaceAccountInput & { running: RunningChoice },
): Promise<void> {
  await pickAccount(page, change);
  const question = changeQuestion(page, change);
  await question.getByRole("radio", { name: change.running }).click();
  await question.getByRole("button", { name: /^Change/u }).click();
  await expect(question).toHaveCount(0);
  await expect(accountOf(page, change.space, change.agent)).toContainText(
    change.email,
  );
}

export function accountShown(
  page: Page,
  email: string,
  agent: AgentLabel = "Claude",
): Locator {
  return page
    .getByRole("banner")
    .getByRole("link", { name: `${agent} account: ${email}`, exact: true });
}

export function keepButton(page: Page, email: string): Locator {
  return page.getByRole("button", { name: `Keep ${email}` });
}

export function switchButton(page: Page, email: string): Locator {
  return page.getByRole("button", { name: `Switch to ${email}` });
}
