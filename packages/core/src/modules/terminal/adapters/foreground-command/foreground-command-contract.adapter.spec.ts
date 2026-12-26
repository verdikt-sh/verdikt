import { tmpdir } from "node:os";

import { FakeForegroundCommandAdapter } from "@repo/core/modules/terminal/adapters/foreground-command/fake-foreground-command.adapter";
import type { ForegroundCommandPort } from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";
import { PsForegroundCommandAdapter } from "@repo/core/modules/terminal/adapters/foreground-command/ps-foreground-command.adapter";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { realShellIn } from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SHOWS_MS = 5000;
const INTERRUPT = "\u0003";
const FAKE_SHELL_PID = 4000;

interface ShellBed {
  commands: ForegroundCommandPort;
  pid: number;
  run: (command: string) => void;
  interrupt: () => void;
  close: () => Promise<void>;
}

function fakeShell(): Promise<ShellBed> {
  const commands = new FakeForegroundCommandAdapter();
  return Promise.resolve({
    commands,
    pid: FAKE_SHELL_PID,
    run: (command) => {
      commands.commands.set(FAKE_SHELL_PID, command);
    },
    interrupt: () => {
      commands.commands.delete(FAKE_SHELL_PID);
    },
    close: () => Promise.resolve(),
  });
}

async function realShell(): Promise<ShellBed> {
  const processes = await bootRealProcessService();
  const shell = realShellIn(tmpdir());
  let shown = "";
  shell.onData((text) => {
    shown += text;
  });
  await expect.poll(() => shown, { timeout: SHOWS_MS }).toContain("$");
  return {
    commands: new PsForegroundCommandAdapter(processes.service),
    pid: shell.pid,
    run: (command) => {
      shell.write(`${command}\n`);
    },
    interrupt: () => {
      shell.write(INTERRUPT);
    },
    close: async () => {
      process.kill(shell.pid, "SIGKILL");
      await shell.exited;
      shell.dispose();
      await processes.close();
    },
  };
}

describe.each([
  { name: "FakeForegroundCommandAdapter", open: fakeShell },
  { name: "PsForegroundCommandAdapter", open: realShell },
])("ForegroundCommandPort, by $name", ({ open }) => {
  let bed: ShellBed;

  beforeEach(async () => {
    bed = await open();
  });

  afterEach(async () => {
    await bed.close();
  });

  it("names the command that holds the shell, and nothing at its prompt", async () => {
    const { commands, pid } = bed;
    await expect(commands.of([pid])).resolves.toEqual([]);

    bed.run("sleep 72");
    await expect
      .poll(() => commands.of([pid]), { timeout: SHOWS_MS })
      .toEqual(["sleep 72"]);

    bed.interrupt();
    await expect
      .poll(() => commands.of([pid]), { timeout: SHOWS_MS })
      .toEqual([]);
  });

  it("asks nothing without a shell", async () => {
    await expect(bed.commands.of([])).resolves.toEqual([]);
  });
});
