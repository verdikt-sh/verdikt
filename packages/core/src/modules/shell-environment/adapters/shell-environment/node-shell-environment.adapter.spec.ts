import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { NodeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter";
import type {
  ShellReadMode,
  ShellReadResult,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

const RUN_COMMAND = 'for last; do :; done; eval "$last"';
const LONG_TIMEOUT_MS = 20_000;
const SHORT_TIMEOUT_MS = 100;
const LONG_GRACE_MS = 10_000;
const FILE_WAIT_MS = 15_000;
const LONGER_THAN_THE_DRAIN_MS = 1000;
const WRITTEN_WAIT_MS = 15_000;

function busyUntilWritten(path: string): void {
  const deadline = performance.now() + WRITTEN_WAIT_MS;
  while (!existsSync(path)) {
    if (performance.now() > deadline) {
      throw new Error(`nothing wrote ${path} in time`);
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForPids(path: string): Promise<number[]> {
  return vi.waitFor(
    () => {
      const written = readFileSync(path, "utf8");
      expect(written).toMatch(/^\d+( \d+)*\n$/u);
      return written.trim().split(" ").map(Number);
    },
    { timeout: FILE_WAIT_MS },
  );
}

function expectFailure(result: ShellReadResult) {
  if (result.ok) {
    throw new Error("the read should have failed");
  }
  return result;
}

function expectEnv(result: ShellReadResult): Record<string, string> {
  if (!result.ok) {
    throw new Error(`the read failed: ${result.reason} ${result.detail}`);
  }
  return result.env;
}

function read(
  target: NodeShellEnvironmentAdapter,
  {
    mode = "interactive",
    timeoutMs = LONG_TIMEOUT_MS,
    signal = new AbortController().signal,
  }: { mode?: ShellReadMode; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ShellReadResult> {
  return target.read({ mode, timeoutMs, signal });
}

describe("NodeShellEnvironmentAdapter, with a fake shell", () => {
  let directory: string;
  let shell: string;
  const started: number[] = [];

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-shell-env-")));
    shell = join(directory, "fake-shell");
  });

  afterEach(() => {
    for (const pid of started.splice(0)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        continue;
      }
    }
    rmSync(directory, { recursive: true, force: true });
  });

  function writeShell(body: string, name = shell): void {
    writeFileSync(name, `#!/bin/sh\n${body}\n`);
    chmodSync(name, 0o755);
  }

  function adapter(
    launch: NodeJS.ProcessEnv = {},
    options: Partial<
      ConstructorParameters<typeof NodeShellEnvironmentAdapter>[0]
    > = {},
  ): NodeShellEnvironmentAdapter {
    return new NodeShellEnvironmentAdapter({
      launchEnv: {
        HOME: directory,
        SHELL: shell,
        PATH: "/usr/bin:/bin",
        ...launch,
      },
      fallbackShells: [],
      lastResortShell: "/bin/sh",
      killGraceMs: 200,
      drainMs: 50,
      ...options,
    });
  }

  it("isolates the value from what a .zshrc prints", async () => {
    writeShell(`
echo "Welcome back! {\\"PATH\\":\\"/evil\\"}"
export PATH=/custom/bin:$PATH
export CLAUDE_CODE_OAUTH_TOKEN=secret-token
export MULTILINE='one
two'
${RUN_COMMAND}
echo "goodbye"
`);

    const env = expectEnv(await read(adapter()));

    expect(env.PATH).toBe("/custom/bin:/usr/bin:/bin");
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("secret-token");
    expect(env.MULTILINE).toBe("one\ntwo");
  });

  it("keeps the variables Electron would clear from its own process", async () => {
    writeShell(`
export NODE_EXTRA_CA_CERTS=/corp/ca.pem
export NODE_OPTIONS=--no-warnings
${RUN_COMMAND}
`);

    expect(expectEnv(await read(adapter()))).toMatchObject({
      NODE_EXTRA_CA_CERTS: "/corp/ca.pem",
      NODE_OPTIONS: "--no-warnings",
    });
  });

  it("does not force the tools of a .zshrc to run as Node", async () => {
    const seen = join(directory, "seen");
    writeShell(`
echo "[$ELECTRON_RUN_AS_NODE]" > ${seen}
${RUN_COMMAND}
`);

    await read(adapter({ ELECTRON_RUN_AS_NODE: "1" }));

    expect(readFileSync(seen, "utf8").trim()).toBe("[]");
  });

  it("keeps the environment of a .zshrc that ends in error", async () => {
    writeShell(`${RUN_COMMAND}\nexit 3`);

    expect((await read(adapter())).ok).toBe(true);
  });

  it("removes a .zshrc that got into the PATH", async () => {
    const rc = join(directory, ".zshrc");
    writeFileSync(rc, "echo hello\nexport FOO=bar\n");
    writeShell(`
export PATH="${rc}:$(cat ${rc}):/custom/bin:relative/bin:$PATH:/custom/bin"
${RUN_COMMAND}
`);

    const env = expectEnv(await read(adapter()));

    expect(env.PATH).toBe("/custom/bin:/usr/bin:/bin");
  });

  it("fails with no-path when the shell leaves no usable PATH", async () => {
    writeShell(`export PATH="relative/bin"\n${RUN_COMMAND}`);

    const result = expectFailure(await read(adapter()));

    expect(result.reason).toBe("no-path");
  });

  it("drops what only made sense for the read", async () => {
    writeShell(`export SHLVL=4\n${RUN_COMMAND}`);

    const env = expectEnv(
      await read(
        adapter({ VERDIKT_RUN_ID: "run", ELECTRON_NO_ATTACH_CONSOLE: "1" }),
      ),
    );

    for (const key of [
      "SHLVL",
      "PWD",
      "VERDIKT_RUN_ID",
      "VERDIKT_RESOLVING_ENVIRONMENT",
      "ELECTRON_RUN_AS_NODE",
      "ELECTRON_NO_ATTACH_CONSOLE",
      "DISABLE_AUTO_UPDATE",
      "ZSH_TMUX_AUTOSTART",
      "ZSH_TMUX_AUTOSTARTED",
    ]) {
      expect(env[key]).toBeUndefined();
    }
  });

  it("warns the shell, gives it the launch PATH and no stdin", async () => {
    const seen = join(directory, "seen");
    writeShell(`
read input
echo "$? $VERDIKT_RESOLVING_ENVIRONMENT $ZSH_TMUX_AUTOSTARTED $PATH $PWD" > ${seen}
${RUN_COMMAND}
`);

    await read(adapter());

    expect(readFileSync(seen, "utf8").trim()).toBe(
      `1 1 true /usr/bin:/bin ${directory}`,
    );
  });

  it.each([
    { name: "fake-shell", mode: "interactive", flags: "-i -l -c" },
    { name: "fake-shell", mode: "login", flags: "-l -c" },
    { name: "csh", mode: "interactive", flags: "-ic" },
    { name: "tcsh", mode: "login", flags: "-c" },
  ] as const)(
    "runs $name in $mode mode with $flags",
    async ({ name, mode, flags }) => {
      const seen = join(directory, "seen");
      const target = join(directory, name);
      writeShell(
        `echo "$@" | sed 's/ [^-].*//' > ${seen}
${RUN_COMMAND}`,
        target,
      );

      await read(adapter({ SHELL: target }), { mode });

      expect(readFileSync(seen, "utf8").trim()).toBe(flags);
    },
  );

  it("calls the executable with ^ in nu", async () => {
    const target = join(directory, "nu");
    const seen = join(directory, "seen");
    writeShell(`for last; do :; done; echo "$last" > ${seen}`, target);

    await read(adapter({ SHELL: target }));

    expect(readFileSync(seen, "utf8")).toMatch(/^\^\/bin\/sh /u);
  });

  it("reports an exec fish as a shell that gave nothing", async () => {
    writeShell(`
if [ "$1" = "-i" ]; then echo "bad things" >&2; exec /bin/sh -c 'exit 0'; fi
${RUN_COMMAND}
`);
    const target = adapter();

    const first = expectFailure(await read(target));

    expect(first).toMatchObject({
      reason: "exited-without-output",
      detail: "exit code 0",
      stderr: "bad things\n",
    });
    expect((await read(target, { mode: "login" })).ok).toBe(true);
  });

  it("waits for a slow shell", async () => {
    writeShell(`sleep 1\n${RUN_COMMAND}`);

    expect((await read(adapter())).ok).toBe(true);
  });

  it("gives up on a shell that does not answer in time", async () => {
    writeShell("exec /bin/sleep 60");

    const result = expectFailure(
      await read(adapter(), { timeoutMs: SHORT_TIMEOUT_MS }),
    );

    expect(result.reason).toBe("timed-out");
  });

  it("lets the group clean up before it is stopped", async () => {
    const lock = join(directory, "lock");
    const pids = join(directory, "pids");
    writeShell(`
touch ${lock}
trap 'rm -f ${lock}; exit 143' TERM
sleep 60 &
echo "$$ $!" > ${pids}
wait
`);
    const abort = new AbortController();

    const reading = read(adapter({}, { killGraceMs: LONG_GRACE_MS }), {
      signal: abort.signal,
    });
    const running = await waitForPids(pids);
    abort.abort();

    expect(expectFailure(await reading).reason).toBe("stopped");
    expect(existsSync(lock)).toBe(false);
    await vi.waitFor(() => {
      expect(running.filter(isAlive)).toEqual([]);
    });
  });

  it("kills a shell that ignores SIGTERM, as an interactive one does", async () => {
    const pids = join(directory, "pids");
    writeShell(`
trap '' TERM
echo "$$" > ${pids}
while :; do sleep 1; done
`);
    const abort = new AbortController();

    const reading = read(adapter(), { signal: abort.signal });
    const running = await waitForPids(pids);
    abort.abort();

    expect(expectFailure(await reading).reason).toBe("stopped");
    await vi.waitFor(() => {
      expect(running.filter(isAlive)).toEqual([]);
    });
  });

  it("says when something else killed the shell", async () => {
    writeShell("kill -9 $$");

    const result = expectFailure(await read(adapter()));

    expect(result).toMatchObject({
      reason: "exited-without-output",
      detail: "killed by SIGKILL",
    });
  });

  it("does not wait for or kill a daemon started by the .zshrc", async () => {
    const pids = join(directory, "pids");
    writeShell(`
sleep 30 &
echo "$!" > ${pids}
${RUN_COMMAND}
`);

    const result = await read(adapter());
    const daemon = Number(readFileSync(pids, "utf8").trim());
    started.push(daemon);

    expect(result.ok).toBe(true);
    expect(isAlive(daemon)).toBe(true);
  });

  it("does not hang on a daemon that holds stdout after the shell exits", async () => {
    const pids = join(directory, "pids");
    writeShell(`
sleep 30 &
echo "$!" > ${pids}
exit 7
`);

    const result = expectFailure(await read(adapter()));
    started.push(Number(readFileSync(pids, "utf8").trim()));

    expect(result).toMatchObject({
      reason: "exited-without-output",
      detail: "exit code 7",
    });
  });

  it("reads what the shell wrote before its end, even when the host was too busy to read it", async () => {
    const asked = join(directory, "asked");
    const written = join(directory, "written");
    writeShell(`
(while [ ! -e ${asked} ]; do sleep 0.01; done
${RUN_COMMAND}
: > ${written}) &
exit 0
`);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const reading = read(adapter());
    while (vi.getTimerCount() === 0) {
      await eventLoopTurn();
    }
    const untilItsEnd = vi.getTimerCount();
    while (vi.getTimerCount() === untilItsEnd) {
      await eventLoopTurn();
    }
    writeFileSync(asked, "");
    busyUntilWritten(written);
    vi.advanceTimersByTime(LONGER_THAN_THE_DRAIN_MS);

    const env = expectEnv(await reading);

    expect(env.PATH).toBe("/usr/bin:/bin");
  });

  it("stops the shell when the read is cancelled", async () => {
    const pids = join(directory, "pids");
    writeShell(`echo "$$" > ${pids}\nsleep 60`);
    const abort = new AbortController();

    const reading = read(adapter(), { signal: abort.signal });
    const running = await waitForPids(pids);
    abort.abort();

    expect(expectFailure(await reading).reason).toBe("stopped");
    await vi.waitFor(() => {
      expect(running.filter(isAlive)).toEqual([]);
    });
  });

  it("stops a shell that prints without end", async () => {
    writeShell("while :; do echo noise; done");

    const result = expectFailure(
      await read(adapter({}, { maxOutputChars: 1000 })),
    );

    expect(result.reason).toBe("output-too-large");
  });

  it("fails with the real reason when the shell cannot start", async () => {
    const result = expectFailure(
      await read(adapter({ SHELL: join(directory, "gone") })),
    );

    expect(result.reason).toBe("spawn-failed");
    expect(result.detail).toContain("ENOENT");
  });

  it("tries the next shell when $SHELL is stale", async () => {
    writeShell(RUN_COMMAND);

    const target = adapter(
      { SHELL: join(directory, "gone") },
      { fallbackShells: [join(directory, "also-gone"), shell] },
    );

    expect((await read(target)).ok).toBe(true);
  });
});
