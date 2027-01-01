import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { NodeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter";
import type {
  ShellEnvironmentPort,
  ShellReadResult,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TIMED_OUT: ShellReadResult = {
  ok: false,
  reason: "timed-out",
  detail: "no answer",
  stderr: "",
};
const NO_OUTPUT: ShellReadResult = {
  ok: false,
  reason: "exited-without-output",
  detail: "exit code 0",
  stderr: "fish: oops",
};

function deferred(): PromiseWithResolvers<ShellReadResult> {
  return Promise.withResolvers<ShellReadResult>();
}

describe("ShellEnvironmentService", () => {
  let port: FakeShellEnvironmentAdapter;
  let logger: FakeLoggerAdapter;

  beforeEach(() => {
    port = new FakeShellEnvironmentAdapter();
    logger = new FakeLoggerAdapter();
  });

  function service({
    mode = "read",
    target = port,
  }: {
    mode?: "read" | "skip";
    target?: ShellEnvironmentPort;
  } = {}): ShellEnvironmentService {
    return new ShellEnvironmentService(
      target,
      new CoreConfigService({ VERDIKT_SHELL_ENV: mode }),
      new LoggingService(logger),
    );
  }

  it("starts at once with the known paths after the launch PATH", () => {
    port.results.push(deferred().promise);

    const path = service().agentEnvironment({}).PATH?.split(":") ?? [];

    expect(path[0]).toBe("/usr/bin");
    expect(path).toContain("/opt/homebrew/bin");
    expect(path).toContain("/home/fake/.local/bin");
  });

  it("tells the PATH a terminal has, without the folders it adds for agents", async () => {
    port.results.push({ ok: true, env: { PATH: "/shell", SHELL: "/bin/zsh" } });

    await expect(service().terminal()).resolves.toEqual({
      path: "/shell",
      home: "/home/fake",
      shell: "/bin/zsh",
    });
    await expect(service({ mode: "skip" }).terminal()).resolves.toMatchObject({
      path: "/usr/bin",
    });
  });

  it("gives the agent environment's SHELL as the login shell", () => {
    port.launchEnv = { PATH: "/usr/bin", SHELL: "/usr/bin/fish" };

    expect(service({ mode: "skip" }).loginShell()).toBe("/usr/bin/fish");
  });

  describe("Claude Code's own folder", () => {
    it("is the CLAUDE_CONFIG_DIR of the agent environment, its .claude.json inside", () => {
      port.launchEnv = {
        PATH: "/usr/bin",
        HOME: "/home/someone",
        CLAUDE_CONFIG_DIR: "/config/claude",
      };

      expect(service({ mode: "skip" }).claudeCodeFolder()).toStrictEqual({
        folder: "/config/claude",
        settingsFile: "/config/claude/.claude.json",
      });
    });

    it("is .claude in the agent environment's HOME, its .claude.json beside it, when CLAUDE_CONFIG_DIR is unset or blank", () => {
      for (const configured of [{}, { CLAUDE_CONFIG_DIR: "" }]) {
        port.launchEnv = {
          PATH: "/usr/bin",
          HOME: "/home/someone",
          ...configured,
        };

        expect(service({ mode: "skip" }).claudeCodeFolder()).toStrictEqual({
          folder: "/home/someone/.claude",
          settingsFile: "/home/someone/.claude.json",
        });
      }
    });

    it("is .claude in the home its reader gives, when CLAUDE_CONFIG_DIR is unset", () => {
      port.launchEnv = { PATH: "/usr/bin", HOME: "/home/someone" };

      expect(
        service({ mode: "skip" }).claudeCodeFolder("/home/reader"),
      ).toStrictEqual({
        folder: "/home/reader/.claude",
        settingsFile: "/home/reader/.claude.json",
      });
    });

    it("stays the CLAUDE_CONFIG_DIR whatever home its reader gives", () => {
      port.launchEnv = {
        PATH: "/usr/bin",
        CLAUDE_CONFIG_DIR: "/config/claude",
      };

      expect(
        service({ mode: "skip" }).claudeCodeFolder("/home/reader").folder,
      ).toBe("/config/claude");
    });

    it("falls back to the home of the launch when the agent environment has no HOME", () => {
      port.launchEnv = { PATH: "/usr/bin" };

      expect(service({ mode: "skip" }).claudeCodeFolder()).toStrictEqual({
        folder: "/home/fake/.claude",
        settingsFile: "/home/fake/.claude.json",
      });
    });
  });

  it.each([
    ["darwin", "/bin/zsh"],
    ["linux", "/bin/sh"],
  ] as const)(
    "falls back to the last-resort shell of %s, %s, with no SHELL",
    (platform, shell) => {
      const config = new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" });
      vi.spyOn(config, "getHostPlatform").mockReturnValue(platform);
      const target = new ShellEnvironmentService(
        port,
        config,
        new LoggingService(logger),
      );

      expect(target.loginShell()).toBe(shell);
    },
  );

  it("starts the read as the host starts, before anyone asks", () => {
    port.results.push(deferred().promise);

    service().onApplicationBootstrap();

    expect(port.reads.map((read) => read.mode)).toEqual(["interactive"]);
  });

  it("starts the read for whoever asks its state first", () => {
    port.results.push(deferred().promise);

    expect(service().state().status).toBe("reading");
    expect(port.reads).toHaveLength(1);
  });

  it("does not make agents wait during a retry once an answer is known", async () => {
    port.results.push(
      Promise.resolve({ ok: true, env: { PATH: "/first/bin" } }),
    );
    const target = service();
    await target.whenUsable();
    const answer = deferred();
    port.results.push(answer.promise);

    const retrying = target.retry();
    await target.whenUsable();

    expect(target.state().status).toBe("reading");
    expect(target.agentEnvironment({}).PATH).toContain("/first/bin");
    answer.resolve(TIMED_OUT);
    await retrying;
  });

  async function told(
    shell: Record<string, string>,
    { early }: { early: boolean },
  ): Promise<number> {
    port.results.push(
      Promise.resolve({ ok: true, env: { PATH: "/shell/bin", ...shell } }),
    );
    const target = service();
    const listener = vi.fn<() => void>();
    target.onEarlyReadsOutdated(listener);
    if (early) {
      target.earlyEnvironment();
    }
    await target.whenUsable();
    return listener.mock.calls.length;
  }

  describe("the early environment", () => {
    beforeEach(() => {
      port.launchEnv = {
        PATH: "/usr/bin",
        HOME: "/home/fake",
        CLAUDECODE: "1",
      };
    });

    it("is what the launch gave, while the shell is read, and ends no wait", async () => {
      const answer = deferred();
      port.results.push(answer.promise);
      const target = service();
      let usable = false;

      const waiting = (async () => {
        await target.whenUsable();
        usable = true;
      })();
      const early = target.earlyEnvironment();
      await new Promise((resolve) => setImmediate(resolve));

      expect(early).toEqual({
        HOME: "/home/fake",
        PATH: expect.stringMatching(/^\/usr\/bin:\/opt\/homebrew\/bin/u),
      });
      expect(usable).toBe(false);
      answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });
      await waiting;
    });

    it("is absent once the shell answered, failed or is skipped", async () => {
      const answered = service();
      await answered.whenUsable();
      port.results.push(TIMED_OUT, TIMED_OUT);
      const failed = service();
      await failed.whenUsable();

      expect(answered.earlyEnvironment()).toBeNull();
      expect(failed.earlyEnvironment()).toBeNull();
      expect(service({ mode: "skip" }).earlyEnvironment()).toBeNull();
    });

    it.each([
      { HOME: "/home/other" },
      { XDG_CONFIG_HOME: "/home/fake/dotfiles" },
      { CLAUDE_CONFIG_DIR: "/home/fake/work" },
      { GIT_CONFIG_GLOBAL: "/home/fake/dotfiles/gitconfig" },
    ])("is told outdated when the shell sets %j", async (moved) => {
      await expect(told(moved, { early: true })).resolves.toBe(1);
      await expect(told(moved, { early: false })).resolves.toBe(0);
    });

    it("is not when the shell changes only the PATH and names the usual folders", async () => {
      await expect(
        told(
          {
            HOME: "/home/fake/",
            XDG_CONFIG_HOME: "/home/fake/.config",
            CLAUDE_CONFIG_DIR: "/home/fake/.claude",
          },
          { early: true },
        ),
      ).resolves.toBe(0);
    });

    it("is told to a listener that comes late", async () => {
      port.results.push(
        Promise.resolve({ ok: true, env: { CLAUDE_CONFIG_DIR: "/work" } }),
      );
      const target = service();
      target.earlyEnvironment();
      await target.whenUsable();
      const listener = vi.fn<() => void>();

      target.onEarlyReadsOutdated(listener);

      expect(listener).toHaveBeenCalledOnce();
    });
  });

  it("makes agents wait for the first read", async () => {
    const answer = deferred();
    port.results.push(answer.promise);
    const target = service();
    let usable = false;

    const waiting = (async () => {
      await target.whenUsable();
      usable = true;
    })();
    await new Promise((resolve) => setImmediate(resolve));
    expect(usable).toBe(false);
    expect(target.state().status).toBe("reading");

    answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });
    await waiting;

    expect(target.state()).toEqual({
      status: "ready",
      source: "shell",
      attempts: [],
    });
  });

  it("gives agents the whole environment, the shell's PATH first", async () => {
    port.launchEnv = {
      PATH: "/usr/bin",
      FROM_LAUNCH: "yes",
    };
    port.results.push({
      ok: true,
      env: { PATH: "/shell/bin:/usr/bin", CLAUDE_CODE_OAUTH_TOKEN: "token" },
    });
    const target = service();

    await target.whenUsable();
    const env = target.agentEnvironment({ MARKER: "id" });

    expect(env).toMatchObject({
      FROM_LAUNCH: "yes",
      CLAUDE_CODE_OAUTH_TOKEN: "token",
      MARKER: "id",
    });
    expect(env.PATH?.startsWith("/shell/bin:/usr/bin:/opt/homebrew/bin")).toBe(
      true,
    );
  });

  it("tries again without -i when the first read fails", async () => {
    port.results.push(NO_OUTPUT, { ok: true, env: { PATH: "/login/bin" } });
    const target = service();

    await target.whenUsable();

    expect(port.reads.map((read) => read.mode)).toEqual([
      "interactive",
      "login",
    ]);
    expect(port.reads.every((read) => read.timeoutMs === 30_000)).toBe(true);
    expect(target.state().status).toBe("ready");
    expect(target.agentEnvironment({}).PATH).toContain("/login/bin");
  });

  it("keeps the real reasons when both reads fail, and agents still leave", async () => {
    port.results.push(TIMED_OUT, NO_OUTPUT);
    const target = service();

    await target.whenUsable();

    expect(target.state()).toEqual({
      status: "failed",
      source: "launch",
      attempts: [
        {
          mode: "interactive",
          reason: "timed-out",
          detail: "no answer",
          stderr: "",
        },
        {
          mode: "login",
          reason: "exited-without-output",
          detail: "exit code 0",
          stderr: "fish: oops",
        },
      ],
    });
    expect(target.agentEnvironment({}).PATH).toContain("/opt/homebrew/bin");
  });

  it("never logs what the shell wrote to stderr", async () => {
    port.results.push(NO_OUTPUT, NO_OUTPUT);

    await service().whenUsable();

    expect(JSON.stringify(logger)).not.toContain("fish: oops");
  });

  it("recovers through a retry, and shares a retry already running", async () => {
    port.results.push(TIMED_OUT, TIMED_OUT);
    const target = service();
    await target.whenUsable();
    const answer = deferred();
    port.results.push(answer.promise);

    const retries = [target.retry(), target.retry()];
    expect(target.state().status).toBe("reading");
    answer.resolve({ ok: true, env: { PATH: "/fixed/bin" } });
    const [state] = await Promise.all(retries);

    expect(state?.status).toBe("ready");
    expect(state?.attempts).toEqual([]);
    expect(port.reads).toHaveLength(3);
    expect(target.agentEnvironment({}).PATH).toContain("/fixed/bin");
  });

  it("makes agents wait during a retry when nothing is known yet", async () => {
    port.results.push(TIMED_OUT, TIMED_OUT);
    const target = service();
    await target.whenUsable();
    const answer = deferred();
    port.results.push(answer.promise);
    let usable = false;

    const retrying = target.retry();
    const waiting = (async () => {
      await target.whenUsable();
      usable = true;
    })();
    await new Promise((resolve) => setImmediate(resolve));
    expect(usable).toBe(false);
    answer.resolve({ ok: true, env: { PATH: "/fixed/bin" } });
    await Promise.all([retrying, waiting]);
  });

  it("keeps the last answer when a retry fails, and reports the failure", async () => {
    port.results.push(
      Promise.resolve({ ok: true, env: { PATH: "/first/bin" } }),
    );
    const target = service();
    await target.whenUsable();
    port.results.push(TIMED_OUT, TIMED_OUT);

    await target.retry();

    expect(target.state()).toMatchObject({ status: "failed", source: "shell" });
    expect(target.agentEnvironment({}).PATH).toContain("/first/bin");
  });

  describe("when the shell is not to be read", () => {
    it("keeps the launch PATH untouched and reads nothing", async () => {
      const target = service({ mode: "skip" });

      await target.whenUsable();
      await target.retry();

      expect(port.reads).toEqual([]);
      expect(target.state()).toEqual({
        status: "skipped",
        source: "launch",
        attempts: [],
      });
      expect(target.agentEnvironment({}).PATH).toBe("/usr/bin");
    });
  });

  describe("stopping", () => {
    it("is over only once the shell being read is gone", async () => {
      const gone = deferred();
      const target = service({
        target: {
          context: () => port.context(),
          read: () => gone.promise,
          runnable: () => Promise.resolve(false),
        },
      });
      target.onApplicationBootstrap();
      const ended: string[] = [];

      const stopping = target.stop().then(() => ended.push("stop"));
      await new Promise((resolve) => setImmediate(resolve));
      expect(ended).toEqual([]);

      gone.resolve({ ok: false, reason: "stopped", detail: "", stderr: "" });
      await stopping;
      expect(ended).toEqual(["stop"]);
    });

    it("cancels the read, frees waiting agents and does not read again", async () => {
      port.results.push(deferred().promise);
      const target = service();
      const waiting = target.whenUsable();

      await target.stop();
      await waiting;
      await target.retry();

      expect(port.reads).toHaveLength(1);
      expect(target.state().attempts).toEqual([
        { mode: "interactive", reason: "stopped", detail: "", stderr: "" },
      ]);
    });
  });

  describe("with a real adapter and a fake shell", () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), "verdikt-shell-service-"));
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it("gets through an exec fish", async () => {
      const shell = join(directory, "fake-shell");
      writeFileSync(
        shell,
        `#!/bin/sh
echo run >> ${join(directory, "runs")}
if [ "$1" = "-i" ]; then exec /bin/sh -c 'exit 0'; fi
export CLAUDE_CODE_OAUTH_TOKEN=from-rc
export PATH=/from/rc:$PATH
for last; do :; done
eval "$last"
`,
      );
      chmodSync(shell, 0o755);
      const real = new NodeShellEnvironmentAdapter({
        launchEnv: { HOME: directory, SHELL: shell, PATH: "/usr/bin:/bin" },
        fallbackShells: [],
        lastResortShell: "/bin/sh",
      });

      const first = service({ target: real });
      await first.whenUsable();

      expect(first.state()).toMatchObject({
        status: "ready",
        attempts: [{ mode: "interactive", reason: "exited-without-output" }],
      });
      expect(first.agentEnvironment({}).CLAUDE_CODE_OAUTH_TOKEN).toBe(
        "from-rc",
      );
      expect(readFileSync(join(directory, "runs"), "utf8")).toBe("run\nrun\n");
    });

    describe("an agent's environment", () => {
      const LAUNCH = {
        CLAUDECODE: "1",
        CLAUDE_CODE_OAUTH_TOKEN: "x",
        HTTPS_PROXY: "x",
        GIT_DIR: "/inherited",
        NODE_ENV: "production",
        ELECTRON_RUN_AS_NODE: "1",
        VERDIKT_DB_PATH: "/inherited.db",
        npm_config_user_agent: "pnpm",
        PNPM_SCRIPT_SRC_DIR: "/inherited",
        VSCODE_PID: "1",
      };

      function realAdapter(body: string): NodeShellEnvironmentAdapter {
        const shell = join(directory, "fake-shell");
        writeFileSync(
          shell,
          `#!/bin/sh\n${body}\nfor last; do :; done\neval "$last"\n`,
        );
        chmodSync(shell, 0o755);
        return new NodeShellEnvironmentAdapter({
          launchEnv: {
            ...LAUNCH,
            HOME: directory,
            SHELL: shell,
            PATH: "/usr/bin:/bin",
          },
          fallbackShells: [],
          lastResortShell: "/bin/sh",
        });
      }

      const MODES = [
        { name: "the read is skipped", mode: "skip", body: "" },
        { name: "the read succeeds", mode: "read", body: "" },
        { name: "the read fails", mode: "read", body: "exit 9" },
      ] as const;

      for (const { name, mode, body } of MODES) {
        it(`drops the inherited session and keeps the login when ${name}`, async () => {
          const target = service({ mode, target: realAdapter(body) });
          await target.whenUsable();

          const env = target.agentEnvironment({});

          expect(env).toMatchObject({
            CLAUDE_CODE_OAUTH_TOKEN: "x",
            HTTPS_PROXY: "x",
          });
          expect(
            [
              "CLAUDECODE",
              "GIT_DIR",
              "NODE_ENV",
              "ELECTRON_RUN_AS_NODE",
              "VERDIKT_DB_PATH",
              "npm_config_user_agent",
              "PNPM_SCRIPT_SRC_DIR",
              "VSCODE_PID",
            ].filter((key) => env[key] !== undefined),
          ).toEqual([]);
        });
      }

      it("lets a .zshrc set a polluting variable again, but never a session marker", async () => {
        const seen = join(directory, "seen");
        const target = service({
          target: realAdapter(
            `echo "\${GIT_DIR-unset} \${NODE_ENV-unset}" > ${seen}
export GIT_DIR=/from/zshrc
export CLAUDECODE=rc`,
          ),
        });
        await target.whenUsable();

        const env = target.agentEnvironment({});

        expect(readFileSync(seen, "utf8").trim()).toBe("unset unset");
        expect(env.GIT_DIR).toBe("/from/zshrc");
        expect(env.CLAUDECODE).toBeUndefined();
      });

      it("lets the caller set any variable on purpose", async () => {
        const target = service({
          target: realAdapter("export GIT_DIR=/from/zshrc"),
        });
        await target.whenUsable();

        expect(
          target.agentEnvironment({
            CLAUDECODE: "wanted",
            GIT_DIR: "/wanted",
            VERDIKT_PROCESS_ID: "id",
          }),
        ).toMatchObject({
          CLAUDECODE: "wanted",
          GIT_DIR: "/wanted",
          VERDIKT_PROCESS_ID: "id",
        });
      });
    });
  });

  describe("missing", () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), "verdikt-missing-"));
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    function real(path: string): NodeShellEnvironmentAdapter {
      return new NodeShellEnvironmentAdapter({
        launchEnv: { HOME: directory, PATH: path },
        fallbackShells: [],
        lastResortShell: "/bin/sh",
      });
    }

    it("names the commands no folder of the PATH runs", async () => {
      const bin = join(directory, "bin");
      mkdirSync(bin);
      writeFileSync(join(bin, "gh"), "#!/bin/sh\n");
      chmodSync(join(bin, "gh"), 0o755);
      writeFileSync(join(bin, "jq"), "not runnable\n");
      const target = real(`${join(directory, "empty")}:${bin}`);

      const missing = await service({ mode: "skip", target }).missing([
        "gh",
        "jq",
        "nope",
      ]);

      expect(missing).toStrictEqual(["jq", "nope"]);
    });

    it("finds nothing on an empty PATH", async () => {
      const missing = await service({ mode: "skip", target: real("") }).missing(
        ["sh"],
      );

      expect(missing).toStrictEqual(["sh"]);
    });

    it("names each missing command once", async () => {
      port.runnables.add("/usr/bin/gh");

      const missing = await service({ mode: "skip" }).missing([
        "gh",
        "jq",
        "jq",
      ]);

      expect(missing).toStrictEqual(["jq"]);
    });

    it("locates a command in the first folder of the PATH that runs it", async () => {
      port.launchEnv = { PATH: "/bin:/opt/bin:/usr/bin" };
      port.runnables.add("/opt/bin/codex");
      port.runnables.add("/usr/bin/codex");

      await expect(service({ mode: "skip" }).locate("codex")).resolves.toBe(
        "/opt/bin/codex",
      );
      await expect(service({ mode: "skip" }).locate("gh")).resolves.toBeNull();
    });

    it("looks only in the folders of the PATH that are absolute", async () => {
      port.launchEnv = { PATH: "bin:/usr/bin" };
      port.runnables.add("bin/codex");

      await expect(
        service({ mode: "skip" }).locate("codex"),
      ).resolves.toBeNull();
    });

    it("waits for the login shell's PATH before it names a command missing", async () => {
      const answer = deferred();
      port.results.push(answer.promise);
      port.runnables.add("/shell/bin/codex");
      const target = service();

      const missing = target.missing(["codex"]);
      const located = target.locate("codex");
      answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });

      await expect(missing).resolves.toStrictEqual([]);
      await expect(located).resolves.toBe("/shell/bin/codex");
    });
  });
});
