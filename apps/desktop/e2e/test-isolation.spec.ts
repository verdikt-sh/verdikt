import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";

import { expect, test } from "@playwright/test";

import { FAKE_CLAUDE_VERSION } from "./fake-claude.js";
import { fakeGhOf } from "./fake-gh.js";
import { withApp } from "./launch-app.js";

function agentLines(file: string): Map<string, string> {
  return new Map(
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line) => {
        const at = line.indexOf("=");
        return at === -1
          ? []
          : [[line.slice(0, at), line.slice(at + 1)] as const];
      }),
  );
}

test.describe("a test run of the app", () => {
  test("is cut from the real home, the git repo, the credentials, claude and gh", async () => {
    const userData = test.info().outputPath("user-data");
    const report = test.info().outputPath("agent.env");
    process.env.GIT_DIR = "/the/real/repo/.git";
    process.env.ANTHROPIC_API_KEY = "real-key";
    const paths = await withApp(
      userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(report)).toBe(true);
        return app.evaluate(({ app: electronApp }) => ({
          home: electronApp.getPath("home"),
          appData: electronApp.getPath("appData"),
          userData: electronApp.getPath("userData"),
        }));
      },
      {
        env: {
          VERDIKT_TEST_AGENTS: JSON.stringify([
            {
              command: "/bin/sh",
              args: [
                "-c",
                `echo "CLAUDE_PATH=$(command -v claude)" > ${report}.tmp; echo "GH_PATH=$(command -v gh)" >> ${report}.tmp; echo "CLAUDE_VERSION=$(claude --version 2>&1)" >> ${report}.tmp; /usr/bin/env >> ${report}.tmp; /bin/mv ${report}.tmp ${report}`,
              ],
              cwd: realpathSync(tmpdir()),
            },
          ]),
        },
      },
    ).finally(() => {
      delete process.env.GIT_DIR;
      delete process.env.ANTHROPIC_API_KEY;
    });

    const realHome = userInfo().homedir;
    expect(paths.home).not.toBe(realHome);
    expect(paths.appData.startsWith(paths.home)).toBe(true);
    expect(paths.userData).toBe(userData);

    const agent = agentLines(report);
    expect(agent.get("HOME")).toBe(paths.home);
    expect(agent.get("GIT_DIR")).toBeUndefined();
    expect(agent.get("ANTHROPIC_API_KEY")).toBeUndefined();
    expect(agent.get("CLAUDE_PATH")).toBe(
      join(
        dirname(userData),
        "default-fake-claude",
        "fake-claude-bin",
        "claude",
      ),
    );
    expect(agent.get("GH_PATH")).toBe(join(fakeGhOf(userData).bin, "gh"));
    expect(agent.get("CLAUDE_VERSION")).toBe(
      `${FAKE_CLAUDE_VERSION} (Claude Code)`,
    );
    expect(agent.get("CLAUDE_CODE_EXECUTABLE")).toBe("/usr/bin/false");
    expect(agent.get("PATH")?.split(":")).toContain(
      join(paths.home, ".verdikt-test-bin"),
    );
  });

  test("refuses to start when the expected home is the real one", async () => {
    const userData = test.info().outputPath("user-data");
    await expect(
      withApp(
        userData,
        async (app) => {
          await app.firstWindow({ timeout: 5_000 });
        },
        { env: { VERDIKT_TEST_HOME: userInfo().homedir } },
      ),
    ).rejects.toThrow();
    expect(existsSync(userData)).toBe(false);
  });

  test("refuses the data of a shipped channel, and leaves it untouched", async () => {
    const home = test.info().outputPath("fake-home");
    const shipped = join(
      home,
      ...(process.platform === "darwin"
        ? ["Library", "Application Support"]
        : [".config"]),
      "Verdikt",
    );
    mkdirSync(shipped, { recursive: true });
    await expect(
      withApp(
        shipped,
        async (app) => {
          await app.firstWindow({ timeout: 5_000 });
        },
        { env: { HOME: home, VERDIKT_TEST_HOME: home } },
      ),
    ).rejects.toThrow();
    expect(readdirSync(shipped)).toEqual([]);
  });
});
