import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import {
  type ManagedPty,
  PtyService,
} from "@repo/core/modules/pty/pty.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SHELLS = ["/bin/zsh", "/bin/bash"].filter((shell) => existsSync(shell));
const HISTORY =
  "HISTFILE=$HOME/history HISTSIZE=100 SAVEHIST=100 HISTFILESIZE=100\n";
const DETACHES_A_CHILD = [
  'const { spawn } = require("node:child_process");',
  'const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { detached: true, stdio: "ignore" });',
  "child.unref();",
  'require("node:fs").writeFileSync("detached", String(child.pid));',
].join("\n");

function isRunning(pid: number): boolean {
  const { error, stdout } = spawnSync(
    "ps",
    ["-o", "stat=", "-p", String(pid)],
    { encoding: "utf8" },
  );
  if (error !== undefined) {
    throw error;
  }
  const state = stdout.trim();
  return state !== "" && !state.startsWith("Z");
}

async function wasKilledByForce(pty: ManagedPty): Promise<boolean> {
  return (await pty.exited).signal === "SIGKILL";
}

describe.each(SHELLS)("PtyService stopping a real %s", (shell) => {
  let bed: RealProcessBed;
  let home: string;
  let ptys: PtyService;
  let shown: ReturnType<NodePtyAdapter["spawn"]>[];

  beforeEach(async () => {
    bed = await bootRealProcessService();
    home = await mkdtemp(join(tmpdir(), "verdikt-shell-"));
    await writeFile(join(home, ".zshrc"), HISTORY);
    await writeFile(join(home, ".bash_profile"), HISTORY);
    shown = [];
    const real = new NodePtyAdapter(new FakeLoggerAdapter());
    const runtime = new FakePtyRuntimeAdapter(
      {
        spawn: (input) => {
          const pty = real.spawn(input);
          shown.push(pty);
          return pty;
        },
      },
      new FakePtyScreenAdapter(),
      new FakeLoggerAdapter(),
    );
    ptys = new PtyService(
      bed.service,
      bed.module.get(CoreConfigService),
      runtime,
      runtime,
    );
  });

  afterEach(async () => {
    await bed.close();
    await rm(home, { recursive: true, force: true });
  });

  async function openShell(): Promise<ManagedPty> {
    const pty = await ptys.start({
      owner: { kind: "worktree", id: "task-1" },
      terminalId: "terminal-1",
      command: shell,
      args: ["-l"],
      cwd: home,
      env: { HOME: home, ZDOTDIR: home },
      size: { cols: 80, rows: 24 },
      terminalPort: null,
      onPortClosed: () => {},
    });
    await run("echo $$ > ready", "ready");
    return pty;
  }

  async function run(command: string, file: string): Promise<number> {
    shown[0]?.write(`${command}\r`);
    return vi.waitFor(async () => {
      const pid = Number(await readFile(join(home, file), "utf8"));
      expect(pid).toBeGreaterThan(0);
      return pid;
    });
  }

  it("ends by itself on the hang-up, and saves its history", async () => {
    const pty = await openShell();

    await expect(ptys.stop(pty)).resolves.toBe("killed");

    expect(await wasKilledByForce(pty)).toBe(false);
    expect(isRunning(pty.pid)).toBe(false);
    expect(await readFile(join(home, "history"), "utf8")).toContain("ready");
  });

  it("ends by itself when the app stops", async () => {
    const pty = await openShell();

    await bed.service.stopAll();

    expect(await wasKilledByForce(pty)).toBe(false);
    expect(isRunning(pty.pid)).toBe(false);
  });

  it.each(["stop", "stop of the app"])(
    "takes along a running program that ignores the hang-up, on a %s",
    async (how) => {
      const pty = await openShell();
      const child = await run(
        `/bin/sh -c 'trap "" HUP; echo $$ > child; exec /bin/sleep 300'`,
        "child",
      );

      await (how === "stop" ? ptys.stop(pty) : bed.service.stopAll());

      expect([pty.pid, child].filter((pid) => isRunning(pid))).toEqual([]);
      expect(await wasKilledByForce(pty)).toBe(false);
    },
  );

  it("takes along a child that left its session", async () => {
    const pty = await openShell();
    await writeFile(join(home, "detach.cjs"), DETACHES_A_CHILD);
    const child = await run(`'${process.execPath}' detach.cjs`, "detached");
    await run("echo $$ > prompted", "prompted");

    await ptys.stop(pty);

    expect([pty.pid, child].filter((pid) => isRunning(pid))).toEqual([]);
    expect(await wasKilledByForce(pty)).toBe(false);
  });
});
