import { expect, type Locator, type Page } from "@playwright/test";

import type { ServerDump, ServerRow } from "./real-server.js";
import { APP_URL, sidebar } from "./server-screen.js";

export const OWNER = {
  email: "marie@northwind.dev",
  password: "owner-password-1",
};

export function syncStatus(page: Page): Locator {
  return sidebar(page).locator("footer").getByTitle(/ · /u);
}

export function serverRow(page: Page): Locator {
  return page
    .getByLabel("Organization", { exact: true })
    .locator("> div")
    .filter({ has: page.getByText("Server", { exact: true }) });
}

export async function leaveSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(`${APP_URL}settings/organization`);
}

export function rowsOf(dump: ServerDump, table: string): ServerRow[] {
  return dump[table] ?? [];
}

export function idsOf(rows: readonly ServerRow[]): string[] {
  return rows.map(({ id }) => String(id));
}

export function memberOf(dump: ServerDump, email: string): string {
  const user = rowsOf(dump, "auth_user").find((row) => row.email === email);
  return String(user?.id);
}

export function organisationOf(dump: ServerDump): string {
  const setting = rowsOf(dump, "server_setting").find(
    (row) => row.name === "organization-id",
  );
  return String(setting?.value);
}

export function argsOf(row: ServerRow): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replaceAll(/_([a-z])/gu, (_, letter: string) => letter.toUpperCase()),
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}
