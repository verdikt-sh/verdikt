import { join } from "node:path";

import { type ElectronApplication, expect, test } from "@playwright/test";

import { MACOS_TAG, runSecondInstance, withApp } from "./launch-app.js";
import { readLog, waitForLine } from "./log-files.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  APP_URL,
  appLink,
  followLink,
  joinScreen,
  publicScheme,
} from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const TOKEN = "k7Qm2x9RtVbA4nLpk7Qm2x9RtVbA4nLpk7Qm2x9RtVb";

const INVITED = {
  ...NORTHWIND,
  links: [
    {
      token: TOKEN,
      kind: "invitation" as const,
      state: "valid" as const,
      invitedBy: "Léa Moreau",
      email: null,
    },
  ],
};

function launchScheme(): string {
  return process.env.VERDIKT_E2E_EXECUTABLE === undefined
    ? "verdikt-dev"
    : "verdikt-test";
}

function windowCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
  );
}

test.describe("a deep link", () => {
  test("brings back a closed window", { tag: MACOS_TAG }, async () => {
    test.skip(
      process.platform !== "darwin",
      "only macOS keeps the app with no window",
    );
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      await app.firstWindow();
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.close();
      });
      await expect.poll(() => windowCount(app)).toBe(0);

      const scheme = await publicScheme(app);
      expect(await followLink(app, `${scheme}://open`)).toBe(true);

      await expect.poll(() => windowCount(app)).toBe(1);
      await waitForLine(join(userData, "logs"), {
        file: "main.log",
        match: (line) => line.msg === "deep link" && line.route === "open",
      });
    });
  });

  test("is ignored when it is not ours, and never loaded or logged", async () => {
    const userData = test.info().outputPath("user-data");
    const logs = join(userData, "logs");
    const secret = "do-not-log-this";
    const ignored = (): number =>
      readLog(logs, "main.log").filter(
        (line) => line.msg === "ignored a deep link",
      ).length;
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(NEW_TASK_URL);
      const url = page.url();
      const scheme = await publicScheme(app);
      const links = [
        `${scheme}://elsewhere?token=${secret}`,
        `${scheme}://open?next=https://evil.example/${secret}`,
        `https://evil.example/${secret}`,
      ];
      for (const link of links) {
        expect(await followLink(app, link)).toBe(true);
      }
      await expect.poll(ignored).toBe(links.length);
      expect(page.url()).toBe(url);
      expect(JSON.stringify(readLog(logs, "main.log"))).not.toContain(secret);
    });
  });

  test(
    "that is not ours opens no window when none is open",
    { tag: MACOS_TAG },
    async () => {
      test.skip(
        process.platform !== "darwin",
        "only macOS keeps the app with no window",
      );
      const userData = test.info().outputPath("user-data");
      const logs = join(userData, "logs");
      const secret = "do-not-log-this";
      await withApp(userData, async (app) => {
        await app.firstWindow();
        const scheme = await publicScheme(app);
        await app.evaluate(({ BrowserWindow }) => {
          BrowserWindow.getAllWindows()[0]?.close();
        });
        await expect.poll(() => windowCount(app)).toBe(0);

        expect(
          await followLink(app, `${scheme}://elsewhere?token=${secret}`),
        ).toBe(true);

        await expect
          .poll(
            () =>
              readLog(logs, "main.log").filter(
                (line) => line.msg === "ignored a deep link",
              ).length,
          )
          .toBe(1);
        expect(await windowCount(app)).toBe(0);
        expect(JSON.stringify(readLog(logs, "main.log"))).not.toContain(secret);
      });
    },
  );

  test("opens the app on the join screen when it starts with a link", async () => {
    const userData = test.info().outputPath("user-data");
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(INVITED);
    const link = appLink({ scheme: launchScheme(), token: TOKEN });
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();

        await expect(joinScreen(page)).toBeVisible();
        await expect(page).toHaveURL(`${APP_URL}join`);
        await expect(
          page.getByRole("heading", { name: "Join Northwind" }),
        ).toBeVisible();
        await waitForLine(join(userData, "logs"), {
          file: "main.log",
          match: (line) => line.msg === "deep link" && line.route === "join",
        });
        expect(
          JSON.stringify(readLog(join(userData, "logs"), "main.log")),
        ).not.toContain(TOKEN);
      },
      { env: server.env, args: [link] },
    );
  });

  test("a second instance hands its link to the first, and quits", async () => {
    const userData = test.info().outputPath("user-data");
    const logs = join(userData, "logs");
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(INVITED);
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(page).toHaveURL(NEW_TASK_URL);
        const link = appLink({ scheme: await publicScheme(app), token: TOKEN });

        const exitCode = await runSecondInstance(userData, {
          env: server.env,
          args: [link],
        });

        expect(exitCode).toBe(0);
        await expect(
          page.getByRole("heading", { name: "Join Northwind" }),
        ).toBeVisible();
        await waitForLine(logs, {
          file: "main.log",
          match: (line) =>
            line.msg === "another instance is running, handing over to it",
        });
        expect(JSON.stringify(readLog(logs, "main.log"))).not.toContain(TOKEN);
      },
      { env: server.env },
    );
  });

  test("a link that arrives while the page runs opens the join screen at once", async () => {
    const userData = test.info().outputPath("user-data");
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(INVITED);
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(page).toHaveURL(NEW_TASK_URL);

        expect(
          await followLink(
            app,
            appLink({ scheme: await publicScheme(app), token: TOKEN }),
          ),
        ).toBe(true);

        await expect(
          page.getByRole("heading", { name: "Join Northwind" }),
        ).toBeVisible();
        expect(page.url()).not.toContain(TOKEN);
      },
      { env: server.env },
    );
  });
});
