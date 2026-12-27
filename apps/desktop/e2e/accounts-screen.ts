import { expect, type Locator, type Page } from "@playwright/test";

import { TERMINAL_ACCOUNT } from "./fake-claude-accounts.js";
import { APP_URL, sidebar } from "./server-screen.js";

export const WORK_ACCOUNT = "robin@northwind.example.com";

export type RunningChoice =
  | "Keep them running"
  | "Restart them now"
  | "Decide in each session";

type SpaceAccount = { space: string; email: string };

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
    page.getByRole("region", { name: "Claude accounts" }),
  ).toContainText(TERMINAL_ACCOUNT);
}

export async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(new RegExp(`^${APP_URL}settings`, "u"));
}

export async function addAccount(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByRole("button", { name: "Enter a code" }).click();
  await page.getByLabel("Code from Claude").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("button", { name: `Actions for ${email}`, exact: true }),
  ).toBeVisible();
}

export function accountOf(page: Page, space: string): Locator {
  return page.getByRole("combobox", {
    name: new RegExp(`^Claude account of ${space}: `, "u"),
  });
}

export async function pickAccount(
  page: Page,
  { space, email }: SpaceAccount,
): Promise<void> {
  await accountOf(page, space).click();
  await page
    .getByRole("option", { name: new RegExp(`^${email}`, "u") })
    .click();
}

export function changeQuestion(
  page: Page,
  { space, email }: SpaceAccount,
): Locator {
  return page.getByRole("dialog", { name: `Use ${email} in ${space}?` });
}

export async function changeAccount(
  page: Page,
  change: SpaceAccount & { running: RunningChoice },
): Promise<void> {
  await pickAccount(page, change);
  const question = changeQuestion(page, change);
  await question.getByRole("radio", { name: change.running }).click();
  await question.getByRole("button", { name: /^Change/u }).click();
  await expect(question).toHaveCount(0);
  await expect(accountOf(page, change.space)).toContainText(change.email);
}

export function accountShown(page: Page, email: string): Locator {
  return page
    .getByRole("banner")
    .getByRole("link", { name: `Claude account: ${email}`, exact: true });
}

export function keepButton(page: Page, email: string): Locator {
  return page.getByRole("button", { name: `Keep ${email}` });
}

export function switchButton(page: Page, email: string): Locator {
  return page.getByRole("button", { name: `Switch to ${email}` });
}
