import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page } from "@playwright/test";

import { focusTerminal } from "./terminal-screen.js";

const SLOW_MS = 30_000;

interface Said {
  code: string;
  out: string;
  err: string;
}

export function dialog(page: Page, name: string): Locator {
  return page.getByRole("dialog", { name });
}

export async function answer(question: Locator, name: string): Promise<void> {
  await expect(question).toBeVisible({ timeout: SLOW_MS });
  await expect(async () => {
    if ((await question.count()) > 0) {
      await question.getByRole("button", { name }).click({ timeout: 2000 });
    }
    await expect(question).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: SLOW_MS });
}

export function toolCommandsIn(page: Page, worktree: string) {
  let typed = 0;
  return async (words: string): Promise<() => Promise<Said>> => {
    typed += 1;
    const file = (kind: string): string => `${kind}${String(typed)}`;
    const [out, err, code] = [file("out"), file("err"), file("code")];
    await focusTerminal(page);
    await page.keyboard.type(
      `shell "$VERDIKT_COMMAND" tool ${words} >${out} 2>${err}; echo $? >${code}`,
    );
    await page.keyboard.press("Enter");
    const read = (name: string): string => {
      const path = join(worktree, name);
      return existsSync(path) ? readFileSync(path, "utf8").trimEnd() : "";
    };
    return async () => {
      await expect.poll(() => read(code), { timeout: SLOW_MS }).not.toBe("");
      return { code: read(code), out: read(out), err: read(err) };
    };
  };
}
