import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { ReadStream } from "node:tty";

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
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { spawn as spawnRaw } from "node-pty";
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
  return new NodePtyAdapter(new FakeLoggerAdapter(), () => ({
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
    create: (): PtyPort => new NodePtyAdapter(new FakeLoggerAdapter()),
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
    const pty = new NodePtyAdapter(new FakeLoggerAdapter()).spawn(spawnInput);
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

interface Descriptor {
  fd: number;
  close: () => void;
}

function descriptorOf(raw: object): Descriptor {
  const socket: unknown = Reflect.get(raw, "_socket");
  if (!(socket instanceof ReadStream)) {
    throw new TypeError("node-pty has no socket");
  }
  return {
    fd: Number(Reflect.get(raw, "fd")),
    close: () => {
      socket.destroy();
    },
  };
}

describe("NodePtyAdapter once another terminal took over its descriptor", () => {
  const TERMINALS = 6;
  const LONG_INPUT = "x".repeat(200_000);
  const NEVER_READS = "stty raw -echo; echo ready; exec sleep 60";
  const started: Pty[] = [];

  afterEach(async () => {
    for (const pty of started.splice(0)) {
      endFromOutside(pty, "SIGKILL");
      await pty.exited;
      pty.dispose();
    }
  });

  function open(spawnInput: PtySpawnInput): Descriptor & { pty: Pty } {
    const raws: object[] = [];
    const pty = new NodePtyAdapter(new FakeLoggerAdapter(), () => ({
      spawn: (...args: Parameters<typeof spawnRaw>) => {
        const raw = spawnRaw(...args);
        raws.push(raw);
        return raw;
      },
    })).spawn(spawnInput);
    started.push(pty);
    return { pty, ...descriptorOf(raws[0] ?? {}) };
  }

  function openMany(spawnInput: PtySpawnInput) {
    return Array.from({ length: TERMINALS }, () => open(spawnInput));
  }

  function takeOver(closed: Descriptor[], spawnInput: PtySpawnInput) {
    for (const { close } of closed) {
      close();
    }
    const numbers = new Set(closed.map(({ fd }) => fd));
    const next = openMany(spawnInput);
    expect(next.some(({ fd }) => numbers.has(fd))).toBe(true);
    return next.map(({ pty }) => collect(pty));
  }

  it("sends no input there, though its exit is not known yet", async () => {
    const closed = openMany(input("/bin/cat"));

    const outputs = takeOver(closed, input("/bin/cat"));
    for (const { pty } of closed) {
      pty.write("stray\r");
    }
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(outputs.map(({ text }) => text().slice(0, 9)).join("")).toBe("");
  });

  it("drops the input its program had not read", async () => {
    const closed = openMany(input("/bin/sh", ["-c", NEVER_READS]));
    const before = closed.map(({ pty }) => collect(pty));
    await vi.waitFor(() => {
      expect(before.every(({ text }) => text().includes("ready"))).toBe(true);
    });
    for (const { pty } of closed) {
      pty.write(LONG_INPUT);
    }
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    const outputs = takeOver(closed, input("/bin/cat"));
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(outputs.map(({ text }) => text().slice(0, 9)).join("")).toBe("");
  });

  it("leaves its size alone", async () => {
    const closed = openMany(input("/bin/cat"));

    const outputs = takeOver(
      closed,
      input("/bin/sh", ["-c", "sleep 0.3; stty size; exec sleep 60"]),
    );
    for (const { pty } of closed) {
      pty.resize({ cols: 41, rows: 11 });
    }

    await vi.waitFor(
      () => {
        expect(outputs.map(({ text }) => text().trim())).toEqual(
          outputs.map(() => `${SIZE.rows} ${SIZE.cols}`),
        );
      },
      { timeout: 5000 },
    );
  });
});

describe("NodePtyAdapter with a program slow to read", () => {
  const LONG_PASTE = "é€😀a".repeat(60_000);
  const started: Pty[] = [];

  afterEach(async () => {
    for (const pty of started.splice(0)) {
      endFromOutside(pty, "SIGKILL");
      await pty.exited;
      pty.dispose();
    }
  });

  async function ready(
    script: string,
  ): Promise<{ pty: Pty; text: () => string }> {
    const pty = new NodePtyAdapter(new FakeLoggerAdapter()).spawn(
      input("/bin/sh", ["-c", `stty raw -echo; echo ready; ${script}`]),
    );
    started.push(pty);
    const { text } = collect(pty);
    await vi.waitFor(() => {
      expect(text()).toContain("ready");
    });
    return { pty, text };
  }

  it("gives it every byte of a long paste and what was typed after, in order", async () => {
    const typed = [LONG_PASTE, "then", " this"];
    const bytes = Buffer.from(typed.join(""));
    const { pty, text } = await ready(
      `sleep 0.3; head -c ${bytes.length} | cksum; exec sleep 60`,
    );

    for (const part of typed) {
      pty.write(part);
    }

    const sum = execFileSync("cksum", { input: bytes }).toString().trim();
    await vi.waitFor(
      () => {
        expect(text()).toContain(sum);
      },
      { timeout: 10_000 },
    );
  });

  it("still serves the other terminals when it never reads", async () => {
    const stuck = await ready("exec sleep 60");
    const other = await ready("exec cat");
    stuck.pty.write(LONG_PASTE);

    other.pty.write("hello");

    await vi.waitFor(() => {
      expect(other.text()).toContain("hello");
    });
  });
});
