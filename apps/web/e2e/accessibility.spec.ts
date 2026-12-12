import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { loseHost, pretendDesktopShell } from "./desktop-bridge";

type Screen = {
  name: string;
  path: string;
  desktop: boolean;
  ready: string;
  prepare?: (page: Page) => Promise<void>;
  reach?: (page: Page) => Promise<void>;
};

const SCREENS: Screen[] = [
  { name: "no host", path: "/", desktop: false, ready: "No host connected" },
  { name: "loading", path: "/", desktop: true, ready: "Loading" },
  { name: "insights", path: "/insights", desktop: true, ready: "Loading" },
  {
    name: "not found",
    path: "/missing",
    desktop: true,
    ready: "Page not found",
  },
  {
    name: "host lost",
    path: "/",
    desktop: true,
    ready: "stopped unexpectedly several times",
    reach: loseHost,
  },
  {
    name: "slow start",
    path: "/",
    desktop: true,
    ready: "taking longer than usual",
    prepare: (page) => page.clock.install(),
    reach: (page) => page.clock.runFor(10_000),
  },
  {
    name: "restarting",
    path: "/",
    desktop: true,
    ready: "Restarting…",
    reach: async (page) => {
      await loseHost(page);
      await page.getByRole("button", { name: "Restart" }).click();
    },
  },
];

const THEMES = ["light", "dark"] as const;

for (const screen of SCREENS) {
  for (const theme of THEMES) {
    test(`the ${screen.name} screen in the ${theme} theme meets WCAG 2.2 AA`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await screen.prepare?.(page);
      if (screen.desktop) await pretendDesktopShell(page);
      await page.goto(screen.path);
      await screen.reach?.(page);
      await expect(page.getByText(screen.ready).first()).toBeVisible();

      await expectNoAccessibilityViolations(page);
    });
  }
}
