import { tmpdir } from "node:os";
import { MessageChannel } from "node:worker_threads";

import { ChannelPtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/channel-pty-runtime.adapter";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import type {
  PtyRuntimePort,
  SpawnedPty,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import type { PtyPort } from "@repo/core/modules/pty/adapters/pty/pty.port";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it, vi } from "vitest";

const SPAWN_FAILURE = "posix_spawnp failed";

interface Page {
  frames: unknown[];
  closed: boolean;
  send(frame: string): void;
}

interface Runtime {
  runtime: PtyRuntimePort;
  end(): void;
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

function inProcess(ptys: PtyPort): Runtime {
  return {
    runtime: new FakePtyRuntimeAdapter(
      ptys,
      new FakePtyScreenAdapter(),
      new FakeLoggerAdapter(),
    ),
    end: () => {},
  };
}

function overChannel(ptys: PtyPort): Runtime {
  const link = new MessageChannel();
  void new PtyRunnerService(
    ptys,
    new FakePtyScreenAdapter(),
    new FakeLoggerAdapter(),
  ).serve(link.port2);
  const runtime = new ChannelPtyRuntimeAdapter(new FakeLoggerAdapter());
  runtime.connect(link.port1);
  return {
    runtime,
    end: () => {
      link.port1.close();
    },
  };
}

function endFromOutside(ptys: PtyPort, pid: number): void {
  if (ptys instanceof FakePtyAdapter) {
    for (const pty of ptys.spawned.filter((entry) => entry.pid === pid)) {
      pty.exit({ code: null, signal: "SIGKILL", error: null });
    }
    return;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

function askForBracketedPaste(ptys: PtyPort): void {
  if (ptys instanceof FakePtyAdapter) {
    ptys.spawned.at(-1)?.emit("\u001B[?2004h");
  }
}

function connectPage(): { page: Page; channel: MessageChannel } {
  const channel = new MessageChannel();
  const page: Page = {
    frames: [],
    closed: false,
    send: (frame) => {
      channel.port1.postMessage(frame);
    },
  };
  channel.port1.on("message", (frame: unknown) => {
    page.frames.push(frame);
  });
  channel.port1.on("close", () => {
    page.closed = true;
  });
  return { page, channel };
}

function spawnInput({
  channel,
  command,
  args,
  onPortClosed = () => {},
}: {
  channel: MessageChannel | null;
  command: string;
  args: string[];
  onPortClosed?: () => void;
}) {
  return {
    terminalId: "terminal-1",
    terminalPort: channel?.port2 ?? null,
    command,
    args,
    cwd: tmpdir(),
    env: { PATH: "/usr/bin:/bin" },
    size: { cols: 80, rows: 24 },
    onPortClosed,
  };
}

describe.each([
  {
    name: "FakePtyRuntimeAdapter on FakePtyAdapter",
    ptyPort: (): PtyPort => new FakePtyAdapter(),
    failing: failingFake,
    runtimeOf: inProcess,
  },
  {
    name: "FakePtyRuntimeAdapter on NodePtyAdapter",
    ptyPort: (): PtyPort => new NodePtyAdapter(new FakeLoggerAdapter()),
    failing: failingNode,
    runtimeOf: inProcess,
  },
  {
    name: "ChannelPtyRuntimeAdapter on FakePtyAdapter",
    ptyPort: (): PtyPort => new FakePtyAdapter(),
    failing: failingFake,
    runtimeOf: overChannel,
  },
  {
    name: "ChannelPtyRuntimeAdapter on NodePtyAdapter",
    ptyPort: (): PtyPort => new NodePtyAdapter(new FakeLoggerAdapter()),
    failing: failingNode,
    runtimeOf: overChannel,
  },
])(
  "$name keeps the pty runtime port's contract",
  ({ ptyPort, failing, runtimeOf }) => {
    const running: { ptys: PtyPort; spawned: SpawnedPty }[] = [];
    const runtimes: Runtime[] = [];

    afterEach(async () => {
      for (const { ptys, spawned } of running.splice(0)) {
        endFromOutside(ptys, spawned.pid);
        await spawned.exited;
        spawned.dispose();
      }
      for (const runtime of runtimes.splice(0)) {
        runtime.end();
      }
    });

    function runtimeOver(ptys: PtyPort): PtyRuntimePort {
      const made = runtimeOf(ptys);
      runtimes.push(made);
      return made.runtime;
    }

    async function open(
      command: string,
      args: string[],
    ): Promise<{ page: Page; spawned: SpawnedPty; channel: MessageChannel }> {
      return openWatched({ command, args, onPortClosed: () => {} });
    }

    function lastPtys(): PtyPort {
      const last = running.at(-1);
      if (last === undefined) {
        throw new Error("nothing was opened");
      }
      return last.ptys;
    }

    async function openWatched({
      command,
      args,
      onPortClosed,
    }: {
      command: string;
      args: string[];
      onPortClosed: () => void;
    }): Promise<{ page: Page; spawned: SpawnedPty; channel: MessageChannel }> {
      const { page, channel } = connectPage();
      const ptys = ptyPort();
      const spawned = await runtimeOver(ptys).spawn(
        spawnInput({ channel, command, args, onPortClosed }),
      );
      running.push({ ptys, spawned });
      return { page, spawned, channel };
    }

    it("echoes text sent on the port back on the port", async () => {
      const { page, spawned } = await open("/bin/cat", []);

      page.send("hello\r");

      await vi.waitFor(() => {
        expect(page.frames.join("")).toContain("hello");
      });
      expect(spawned.pid).toBeGreaterThan(0);
    });

    it("refuses a message for a program that never asked for bracketed paste", async () => {
      const { spawned } = await open("/bin/cat", []);

      await expect(
        spawned.type({ kind: "message", text: "hello" }),
      ).resolves.toBe("not-ready");
    });

    it("types a message into a program that asked for bracketed paste", async () => {
      const { page, spawned } = await open("/bin/sh", [
        "-c",
        "printf '\\033[?2004h'; exec cat",
      ]);
      askForBracketedPaste(lastPtys());
      await vi.waitFor(() => {
        expect(page.frames.join("")).toContain("\u001B[?2004h");
      });

      await expect(
        spawned.type({ kind: "message", text: "pasted words" }),
      ).resolves.toBe("typed");
      await vi.waitFor(() => {
        expect(page.frames.join("")).toContain("pasted words");
      });
    });

    it("presses keys into any program", async () => {
      const { page, spawned } = await open("/bin/cat", []);

      await expect(
        spawned.type({ kind: "keys", keys: ["7", "Enter"] }),
      ).resolves.toBe("typed");
      await vi.waitFor(() => {
        expect(page.frames.join("")).toContain("7");
      });
    });

    it("has the last screen of a program that runs before it answers that it was handed over", async () => {
      const ptys = ptyPort();
      const screens: string[] = [];
      const spawned = await runtimeOver(ptys).spawn({
        ...spawnInput({
          channel: null,
          command: "/bin/sh",
          args: ["-c", "printf 'the answer'; exec /bin/cat"],
        }),
        onLastScreen: (screen) => {
          screens.push(screen);
        },
      });
      running.push({ ptys, spawned });
      if (ptys instanceof FakePtyAdapter) {
        ptys.spawned[0]?.emit("the answer");
      }

      await expect(spawned.handOverScreen()).resolves.toBe(true);

      expect(screens).toEqual(["the answer"]);
    });

    it("sends an exit frame, then closes the port, when the program exits", async () => {
      const { page, spawned } = await open("/bin/sh", ["-c", "exit 3"]);

      await expect(spawned.exited).resolves.toMatchObject({ code: 3 });
      await vi.waitFor(() => {
        expect(page.closed).toBe(true);
      });
      expect(page.frames.at(-1)).toEqual({ exit: { code: 3, signal: null } });
    });

    it("tells its owner each time the page's port closes, and an attach brings the screen and the echo back on a new port", async () => {
      const portClosed = vi.fn();
      const { page, spawned, channel } = await openWatched({
        command: "/bin/cat",
        args: [],
        onPortClosed: portClosed,
      });
      page.send("before\r");
      await vi.waitFor(() => {
        expect(page.frames.join("")).toContain("before");
      });

      channel.port1.close();
      await vi.waitFor(() => {
        expect(portClosed).toHaveBeenCalledTimes(1);
      });
      const again = connectPage();
      spawned.attach(again.channel.port2);

      await vi.waitFor(() => {
        expect(again.page.frames[0]).toEqual({
          snapshot: expect.stringContaining("before"),
        });
      });
      again.page.send("after\r");
      await vi.waitFor(() => {
        expect(again.page.frames.slice(1).join("")).toContain("after");
      });
      again.channel.port1.close();
      await vi.waitFor(() => {
        expect(portClosed).toHaveBeenCalledTimes(2);
      });
    });

    it("runs a program no page watches, whose first attach brings the screen it kept and the echo", async () => {
      const portClosed = vi.fn();
      const ptys = ptyPort();
      const spawned = await runtimeOver(ptys).spawn({
        ...spawnInput({
          channel: null,
          command: "/bin/sh",
          args: ["-c", "echo early; exec /bin/cat"],
          onPortClosed: portClosed,
        }),
      });
      running.push({ ptys, spawned });
      if (ptys instanceof FakePtyAdapter) {
        ptys.spawned[0]?.emit("early");
      }
      const { page, channel } = connectPage();

      spawned.attach(channel.port2);

      await vi.waitFor(() => {
        const [first, ...rest] = page.frames;
        expect(`${JSON.stringify(first)}${rest.join("")}`).toContain("early");
      });
      page.send("after\r");
      await vi.waitFor(() => {
        expect(page.frames.slice(1).join("")).toContain("after");
      });
      expect(portClosed).not.toHaveBeenCalled();
      channel.port1.close();
      await vi.waitFor(() => {
        expect(portClosed).toHaveBeenCalledTimes(1);
      });
    });

    it("gives the final screen and the exit to the first attach of a program that ended with no page", async () => {
      const ptys = ptyPort();
      const spawned = await runtimeOver(ptys).spawn(
        spawnInput({
          channel: null,
          command: "/bin/sh",
          args: ["-c", "exit 3"],
        }),
      );
      if (ptys instanceof FakePtyAdapter) {
        ptys.spawned[0]?.exit({ code: 3, signal: null, error: null });
      }
      await expect(spawned.exited).resolves.toMatchObject({ code: 3 });
      const { page, channel } = connectPage();

      spawned.attach(channel.port2);

      await vi.waitFor(() => {
        expect(page.closed).toBe(true);
      });
      expect(page.frames.at(-1)).toEqual({ exit: { code: 3, signal: null } });
      spawned.dispose();
    });

    it("rejects when the pty cannot be made, and the port ends closed once its owner closes it", async () => {
      const { page, channel } = connectPage();

      await expect(
        runtimeOver(failing()).spawn(
          spawnInput({ channel, command: "/bin/cat", args: [] }),
        ),
      ).rejects.toThrow(SPAWN_FAILURE);
      channel.port2.close();

      await vi.waitFor(() => {
        expect(page.closed).toBe(true);
      });
    });
  },
);
