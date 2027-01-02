import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeGhOf } from "./fake-gh.js";
import { withoutInstalledAgents } from "./fake-program.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import { readLog, waitForLine } from "./log-files.js";
import {
  addGitRepository,
  flowOption,
  openNewTask,
  pressNewTask,
} from "./new-task-screen.js";
import { commitAll, repoWithoutLaunch } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";

const RUN_COMMAND = 'for last; do :; done; eval "$last"';

type Scene = {
  root: string;
  userData: string;
  agentEnv: string;
  shell: string;
};

function scene(): Scene {
  const root = test.info().outputPath("shell-environment");
  mkdirSync(root, { recursive: true });
  return {
    root,
    userData: join(root, "user-data"),
    agentEnv: join(root, "agent.env"),
    shell: join(root, "fake-shell"),
  };
}

function writeShell({ shell, root }: Scene, body: string): void {
  writeFileSync(
    shell,
    `#!/bin/sh\necho "$$" >> ${join(root, "shell-pids")}\n${body}\n`,
  );
  chmodSync(shell, 0o755);
}

function launchEnv(
  { shell, agentEnv }: Scene,
  mode: "read" | "skip" = "read",
): Record<string, string> {
  return {
    SHELL: shell,
    VERDIKT_SHELL_ENV: mode,
    VERDIKT_TEST_AGENTS: JSON.stringify([
      {
        command: "/bin/sh",
        args: [
          "-c",
          `/usr/bin/env > ${agentEnv}.tmp; /bin/mv ${agentEnv}.tmp ${agentEnv}`,
        ],
        cwd: realpathSync(tmpdir()),
      },
    ]),
  };
}

function readAgentEnv({ agentEnv }: Scene): Map<string, string> {
  return new Map(
    readFileSync(agentEnv, "utf8")
      .split("\n")
      .flatMap((line) => {
        const at = line.indexOf("=");
        return at === -1
          ? []
          : [[line.slice(0, at), line.slice(at + 1)] as const];
      }),
  );
}

function shellPids({ root }: Scene): number[] {
  const file = join(root, "shell-pids");
  return existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n").map(Number)
    : [];
}

function filesHolding(folder: string, text: string): string[] {
  const entries = readdirSync(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file).includes(text));
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test.describe("the login shell's environment in the real app", () => {
  test("reaches an agent, through what a .zshrc prints, and no secret reaches the disk", async () => {
    const at = scene();
    writeShell(
      at,
      `echo "Welcome to my shell"
export PATH=/from/the/zshrc:$PATH
export CLAUDE_CODE_OAUTH_TOKEN=from-the-zshrc
export NODE_EXTRA_CA_CERTS=/corp/ca.pem
export NODE_OPTIONS=--no-warnings
${RUN_COMMAND}`,
    );

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      { env: launchEnv(at) },
    );

    const env = readAgentEnv(at);
    expect(env.get("PATH")?.split(":")[0]).toBe("/from/the/zshrc");
    expect(env.get("CLAUDE_CODE_OAUTH_TOKEN")).toBe("from-the-zshrc");
    expect(env.get("NODE_EXTRA_CA_CERTS")).toBe("/corp/ca.pem");
    expect(env.get("NODE_OPTIONS")).toBe("--no-warnings");
    expect(env.get("ELECTRON_RUN_AS_NODE")).toBeUndefined();
    expect(env.get("VERDIKT_RESOLVING_ENVIRONMENT")).toBeUndefined();
    expect(env.get("VERDIKT_AGENT_COMMAND_EXECUTABLE")).toBeUndefined();
    expect(filesHolding(at.userData, "from-the-zshrc")).toEqual([]);
  });

  test("a parent session does not reach the agent, and its login does", async () => {
    const at = scene();
    writeShell(
      at,
      `export CLAUDECODE=rc
export GIT_DIR=/from/the/zshrc
export CLAUDE_CODE_OAUTH_TOKEN=from-the-zshrc
${RUN_COMMAND}`,
    );

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      {
        env: {
          ...launchEnv(at),
          CLAUDECODE: "1",
          CLAUDE_CODE_SESSION_ID: "parent",
          HTTPS_PROXY: "http://proxy.test",
          NODE_ENV: "polluted",
        },
      },
    );

    const env = readAgentEnv(at);
    expect(env.get("CLAUDECODE")).toBeUndefined();
    expect(env.get("CLAUDE_CODE_SESSION_ID")).toBeUndefined();
    expect(env.get("NODE_ENV")).toBeUndefined();
    expect(env.get("GIT_DIR")).toBe("/from/the/zshrc");
    expect(env.get("CLAUDE_CODE_OAUTH_TOKEN")).toBe("from-the-zshrc");
    expect(env.get("HTTPS_PROXY")).toBe("http://proxy.test");
    expect(env.get("VERDIKT_PROCESS_ID")).toBeDefined();
  });

  test("a launch with values the host cannot use still starts, and the agent keeps them", async () => {
    const at = scene();
    writeShell(at, RUN_COMMAND);

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      {
        env: {
          ...launchEnv(at, "skip"),
          NODE_ENV: "staging",
          PORT: "not-a-port",
          LOG_LEVEL: "verbose",
        },
      },
    );

    const env = readAgentEnv(at);
    expect(env.get("NODE_ENV")).toBeUndefined();
    expect(env.get("PORT")).toBe("not-a-port");
    expect(env.get("LOG_LEVEL")).toBe("verbose");
    expect(
      readLog(join(at.userData, "logs"), "host.log").some((line) =>
        String(line.msg).includes("is not a log level"),
      ),
    ).toBe(true);
  });

  test("never holds the window back, and the agent waits for a slow shell", async () => {
    const at = scene();
    const release = join(at.root, "release");
    writeShell(
      at,
      `while [ ! -e ${release} ]; do /bin/sleep 0.1; done
export PATH=/slow/shell:$PATH
${RUN_COMMAND}`,
    );

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await waitForLine(join(at.userData, "logs"), {
          file: "main.log",
          match: (line) => line.msg === "host ready",
        });
        await expect.poll(() => shellPids(at).length).toBeGreaterThan(0);

        expect(existsSync(at.agentEnv)).toBe(false);

        writeFileSync(release, "");
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      { env: launchEnv(at) },
    );

    expect(readAgentEnv(at).get("PATH")?.split(":")[0]).toBe("/slow/shell");
  });

  test("the agent waits again on the next launch, and quitting stops the shell still reading", async () => {
    const at = scene();
    writeShell(at, `export PATH=/first/read:$PATH\n${RUN_COMMAND}`);
    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      { env: launchEnv(at) },
    );
    rmSync(at.agentEnv);
    const firstRuns = shellPids(at).length;
    writeShell(at, "/bin/sleep 300");

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect
          .poll(() => shellPids(at).length)
          .toBeGreaterThan(firstRuns);
        const hung = shellPids(at).slice(firstRuns);
        expect(hung.some((pid) => isAlive(pid))).toBe(true);
        expect(existsSync(at.agentEnv)).toBe(false);
        await app.close();
        await expect.poll(() => hung.filter((pid) => isAlive(pid))).toEqual([]);
        expect(existsSync(at.agentEnv)).toBe(false);
      },
      { env: launchEnv(at) },
    );
  });

  test("a shell that fails leaves its reason in the log, and the agent still leaves", async () => {
    const at = scene();
    writeShell(at, "exit 9");

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        const failed = await waitForLine(join(at.userData, "logs"), {
          file: "host.log",
          match: (line) => line.msg === "shell environment read failed",
        });
        expect(failed).toMatchObject({
          reason: "exited-without-output",
          detail: "exit code 9",
        });
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      { env: launchEnv(at) },
    );

    expect(readAgentEnv(at).get("PATH")).toContain("/opt/homebrew/bin");
  });

  test("a launch that asks to skip keeps its PATH and runs no shell", async () => {
    const at = scene();
    writeShell(at, RUN_COMMAND);

    await withApp(
      at.userData,
      async (app) => {
        await app.firstWindow();
        await expect.poll(() => existsSync(at.agentEnv)).toBe(true);
      },
      { env: launchEnv(at, "skip") },
    );

    expect(shellPids(at)).toEqual([]);
    const path = readAgentEnv(at).get("PATH");
    expect(path).toContain(withoutInstalledAgents(process.env.PATH ?? ""));
    expect(path?.split(":")[0]).toBe(fakeGhOf(at.userData).bin);
  });

  test("a shell that hangs hides no flow of a repo, and still holds the agent", async () => {
    const at = scene();
    const repo = repoWithoutLaunch();
    const home = prepareTestHome();
    try {
      mkdirSync(join(repo.root, ".verdikt/flows"), { recursive: true });
      writeFileSync(
        join(repo.root, ".verdikt/flows/ship.yaml"),
        "description: Ships\nsteps:\n  - skill: tidy\n",
      );
      mkdirSync(join(repo.root, ".claude/skills/tidy"), { recursive: true });
      writeFileSync(
        join(repo.root, ".claude/skills/tidy/SKILL.md"),
        "---\nname: tidy\ndescription: Tidies\n---\nTidy.\n",
      );
      commitAll(repo.root, "a flow");
      git(repo.root, "update-ref", "refs/remotes/origin/main", "HEAD");
      await withApp(
        at.userData,
        async (app) => {
          const page = await app.firstWindow();
          await openNewTask(app, page);
          await addGitRepository(app, page, repo.root);
          await pressNewTask(app);
          await expect(flowOption(page, "/ship")).toBeVisible();
        },
        { env: launchEnv(at, "skip"), home },
      );

      rmSync(at.agentEnv, { force: true });
      writeShell(at, "/bin/sleep 300");

      await withApp(
        at.userData,
        async (app) => {
          const page = await reopenApp(app);
          await pressNewTask(app);
          await expect(flowOption(page, "/ship")).toBeVisible();
          expect(shellPids(at).some((pid) => isAlive(pid))).toBe(true);
          expect(existsSync(at.agentEnv)).toBe(false);
        },
        { env: launchEnv(at), home },
      );
    } finally {
      repo.remove();
      rmSync(home.home, { recursive: true, force: true });
    }
  });
});
