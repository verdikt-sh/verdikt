import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { numberField, readLog, waitForLine } from "./log-files.js";
import {
  connectTo,
  ORGANIZATION,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization, sidebar } from "./server-screen.js";

const OWNER = { email: "marie@northwind.dev", password: "owner-password-1" };
const BOOT_BUDGET_MS = Number(
  process.env.VERDIKT_APP_HOST_BOOT_BUDGET_MS ?? 400,
);

useRealPostgres();

test(
  "the owner connects to a real server, and stays connected after a relaunch",
  { tag: TIMING_TAG },
  async () => {
    await withRealServer(async (server) => {
      await server.createOwner(OWNER);
      const host = new URL(server.origin).host;
      const userData = test.info().outputPath("user-data");

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);

        await connectTo(page, server, OWNER);

        const card = page.getByLabel("Organization", { exact: true });
        await expect(card).toContainText(ORGANIZATION);
        await expect(card).toContainText(host);
        await expect(card).toContainText(OWNER.email);
        await expect(card).toContainText("Owner");
        await expect(card).not.toContainText("Unreachable");
        await expect(
          page
            .getByRole("region", { name: "Your signed-in devices" })
            .getByText("This Mac"),
        ).toBeVisible();
      });

      const secrets = join(userData, "secrets.json");
      expect(statSync(secrets).mode & 0o777).toBe(0o600);
      const kept = readFileSync(secrets, "utf8");
      expect(kept).not.toContain(OWNER.email);
      const tokens = await server.sessionTokensOf(OWNER.email);
      expect(tokens.length).toBeGreaterThan(0);
      for (const token of tokens) {
        expect(kept).not.toContain(token);
      }

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await expect(
          sidebar(page).locator("footer").getByText("Northwind"),
        ).toBeVisible();
        await openOrganization(app, page);
        const card = page.getByLabel("Organization", { exact: true });
        await expect(card).toContainText(OWNER.email);
        await expect(card).toContainText("Owner");

        const logsDir = join(userData, "logs");
        await waitForLine(logsDir, {
          file: "main.log",
          match: (line) => line.msg === "host ready",
        });
        const ready = readLog(logsDir, "main.log").findLast(
          (line) => line.service === "main" && line.msg === "host ready",
        );
        const bootMs =
          ready === undefined ? 0 : (numberField(ready, "bootMs") ?? 0);
        expect(bootMs).toBeGreaterThan(0);
        recordPerfFigure({
          name: "App relaunch connected to a server: the host's boot (one launch)",
          value: bootMs,
          budget: BOOT_BUDGET_MS,
        });
        expect(bootMs).toBeLessThan(BOOT_BUDGET_MS);
      });
    });
  },
);

test("a wrong password says so under Connect, and never calls the server unreachable", async () => {
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);

    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);

      await connectTo(page, server, { ...OWNER, password: "not-the-password" });

      await expect(page.getByRole("alert")).toHaveText(
        `Wrong email or password for ${new URL(server.origin).host}.`,
      );
      await expect(page.getByLabel("Email")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(page.getByText(/Can't reach/)).toHaveCount(0);
    });
  });
});
