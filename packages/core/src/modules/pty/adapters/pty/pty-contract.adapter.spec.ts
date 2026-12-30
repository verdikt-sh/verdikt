import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

import {
  FakePty,
  FakePtyAdapter,
} from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import type {
  Pty,
  PtyPort,
  PtySpawnInput,
} from "@repo/core/modules/pty/adapters/pty/pty.port";
import { afterEach, describe, expect, it, vi } from "vitest";

const SIZE = { cols: 100, rows: 24 };
const SETTLE_MS = 200;
const SPAWN_FAILURE = "posix_spawnp failed";

function input(command: string, args: string[] = []): PtySpawnInput {
  return {
    command,
    args,
    cwd: tmpdir(),
    env: { PATH: "/usr/bin:/bin" },
    size: SIZE,
  };
}

function collect(pty: Pty): { text: () => string } {
  let text = "";
  pty.onData((chunk) => {
    text += chunk;
  });
  return { text: () => text };
}

function failingFake(): PtyPort {
  const ptys = new FakePtyAdapter();
  ptys.spawnFailure = SPAWN_FAILURE;
  return ptys;
}

function failingNode(): PtyPort {
  return new NodePtyAdapter(() => ({
    spawn: () => {
      throw new Error(SPAWN_FAILURE);
    },
  }));
}

function endFromOutside(pty: Pty, signal: NodeJS.Signals): void {
  if (pty instanceof FakePty) {
    pty.exit({ code: null, signal, error: null });
    return;
  }
  try {
    process.kill(pty.pid, signal);
  } catch {
    return;
  }
}

function settled(pty: Pty): Promise<boolean> {
  return Promise.race([
    pty.exited.then(() => true),
    new Promise<boolean>((resolve) => {
      setTimeout(() => {
        resolve(false);
      }, SETTLE_MS);
    }),
  ]);
}

describe.each([
  {
    name: "FakePtyAdapter",
    create: (): PtyPort => new FakePtyAdapter(),
    failing: failingFake,
  },
  {
    name: "NodePtyAdapter",
    create: (): PtyPort => new NodePtyAdapter(),
    failing: failingNode,
  },
])("$name keeps the pty port's contract", ({ create, failing }) => {
  const started: { pty: Pty; ended: boolean }[] = [];

  function spawn(spawnInput: PtySpawnInput): Pty {
    const pty = create().spawn(spawnInput);
    const entry = { pty, ended: false };
    void pty.exited.then(() => {
      entry.ended = true;
    });
    started.push(entry);
    return pty;
  }

  afterEach(async () => {
    for (const { pty, ended } of started.splice(0)) {
      pty.dispose();
      if (!ended) {
        endFromOutside(pty, "SIGKILL");
        await pty.exited;
      }
    }
  });

  it("echoes what is written to it", async () => {
    const pty = spawn(input("/bin/cat"));
    const output = collect(pty);

    pty.write("hello\r");

    await vi.waitFor(() => {
      expect(output.text()).toContain("hello");
    });
  });

  it("holds its output while paused, and gives it back on resume", async () => {
    const pty = spawn(input("/bin/cat"));
    const output = collect(pty);
    pty.pause();

    pty.write("held\r");
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(output.text()).toBe("");
    pty.resume();
    await vi.waitFor(() => {
      expect(output.text()).toContain("held");
    });
  });

  it("gives back the output it held while paused when the program ends", async () => {
    const pty = spawn(input("/bin/cat"));
    const output = collect(pty);
    pty.pause();
    pty.write("held\r");
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    endFromOutside(pty, "SIGTERM");
    await pty.exited;

    expect(output.text()).toContain("held");
  });

  it("resolves exited with the program's code", async () => {
    const pty = spawn(input("/bin/sh", ["-c", "exit 3"]));

    await expect(pty.exited).resolves.toEqual({
      code: 3,
      signal: null,
      error: null,
    });
  });

  it("exits at once when the program is not on the PATH", async () => {
    const pty = spawn(input("verdikt-missing-program"));

    const exit = await pty.exited;

    expect(exit.code).not.toBe(0);
  });

  it("throws when the pty cannot be made", () => {
    expect(() => failing().spawn(input("/bin/cat"))).toThrow(SPAWN_FAILURE);
  });

  it("ignores what is asked of it once its program ended", async () => {
    const pty = spawn(input("/bin/sh", ["-c", "exit 0"]));
    await pty.exited;

    expect(() => {
      pty.resize({ cols: 80, rows: 30 });
      pty.write("after\r");
      pty.pause();
      pty.resume();
    }).not.toThrow();
  });

  it("sends no signal and reports nothing more once disposed", async () => {
    const pty = spawn(input("/bin/cat"));
    const output = collect(pty);

    pty.dispose();
    pty.write("after\r");

    expect(await settled(pty)).toBe(false);
    expect(output.text()).toBe("");
    endFromOutside(pty, "SIGTERM");
    await expect(pty.exited).resolves.toEqual({
      code: null,
      signal: "SIGTERM",
      error: null,
    });
  });
});

describe("NodePtyAdapter on a real terminal", () => {
  const started: Pty[] = [];

  afterEach(async () => {
    for (const pty of started.splice(0)) {
      endFromOutside(pty, "SIGKILL");
      await pty.exited;
      pty.dispose();
    }
  });

  function spawn(spawnInput: PtySpawnInput): Pty {
    const pty = new NodePtyAdapter().spawn(spawnInput);
    started.push(pty);
    return pty;
  }

  it("starts the program as the leader of its own group", () => {
    const pty = spawn(input("/bin/cat"));

    const [pid, pgid] = execFileSync("/bin/ps", [
      "-o",
      "pid=,pgid=",
      "-p",
      String(pty.pid),
    ])
      .toString()
      .trim()
      .split(/\s+/)
      .map(Number);

    expect(pgid).toBe(pid);
    expect(pid).toBe(pty.pid);
  });

  it("shows a resize to the program", async () => {
    const pty = spawn(input("/bin/sh", ["-c", "read line; stty size"]));
    const output = collect(pty);

    pty.resize({ cols: 80, rows: 30 });
    pty.write("\r");

    await vi.waitFor(() => {
      expect(output.text()).toContain("30 80");
    });
  });

  it("names a terminating signal", async () => {
    const pty = spawn(input("/bin/sh", ["-c", "kill -TERM $$"]));

    await expect(pty.exited).resolves.toEqual({
      code: null,
      signal: "SIGTERM",
      error: null,
    });
  });
});
