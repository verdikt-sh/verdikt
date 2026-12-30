import { ORPCError } from "@orpc/client";
import { postMessagePortMessage } from "@orpc/client/message-port";
import { implement } from "@orpc/server";
import { RPCHandler } from "@orpc/server/message-port";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HOST_PORT_MESSAGE } from "./electron-bridge.js";
import { connectElectronHost } from "./electron-client.js";
import type { ElectronHostConnection } from "./electron-client.js";
import {
  openTerminalInputSchema,
  systemContract,
  terminalContract,
} from "./index.js";
import {
  isTerminalPortFrame,
  isAcknowledgement,
  isResumeHint,
  isToPage,
  attachTerminal,
  MAX_INPUT_CHARS,
  openTerminal,
  TERMINAL_PORT_FRAME,
} from "./terminal-channel.js";
import type { TerminalHandle } from "./terminal-channel.js";

type HostEvent = "frame" | "open" | "attach" | "resize" | "close";

type FakeHost = {
  events: HostEvent[];
  openedFor: (string | null)[];
  openedSessions: (string | null)[];
  terminalPorts: Map<string, MessagePort>;
  openFails: boolean;
  closeFails: boolean;
  closeKeepsPort: boolean;
};

const openPorts: MessagePort[] = [];
const connections: ElectronHostConnection[] = [];

function isMessagePort(value: unknown): value is MessagePort {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "postMessage") === "function"
  );
}

function serveFakeHost(host: FakeHost): MessagePort {
  const os = implement({ system: systemContract, terminal: terminalContract });
  const router = os.router({
    system: {
      info: os.system.info.handler(() => ({
        version: "1",
        channel: "dev",
        platform: "test",
        pid: 1,
        startedAt: new Date(0).toISOString(),
        bootMs: 1,
      })),
      watchCommandWrites: os.system.watchCommandWrites.handler(
        async function* () {},
      ),
    },
    terminal: {
      open: os.terminal.open.handler(({ input }) => {
        host.events.push("open");
        host.openedFor.push(input.taskId);
        host.openedSessions.push(input.sessionId);
        const port = host.terminalPorts.get(input.terminalId) ?? null;
        if (host.openFails || port === null) {
          throw new ORPCError("GENERIC.ARGUMENT_INVALID");
        }
        port.addEventListener("message", (event) => {
          port.postMessage(event.data);
        });
        port.start();
        return null;
      }),
      attach: os.terminal.attach.handler(({ input }) => {
        host.events.push("attach");
        const port = host.terminalPorts.get(input.terminalId) ?? null;
        if (host.openFails || port === null) {
          throw new ORPCError("GENERIC.ARGUMENT_INVALID");
        }
        port.addEventListener("message", (event) => {
          if (typeof event.data === "string") {
            port.postMessage(event.data);
          }
        });
        port.start();
        port.postMessage({ snapshot: "kept screen" });
        return null;
      }),
      resize: os.terminal.resize.handler(() => {
        host.events.push("resize");
        return null;
      }),
      foregroundCommands: os.terminal.foregroundCommands.handler(() => ({
        commands: [],
      })),
      close: os.terminal.close.handler(({ input }) => {
        host.events.push("close");
        if (host.closeFails) {
          throw new ORPCError("GENERIC.ARGUMENT_INVALID");
        }
        if (!host.closeKeepsPort) {
          host.terminalPorts.get(input.terminalId)?.close();
        }
        return null;
      }),
    },
  });
  const page = new MessageChannel();
  const rpc = new MessageChannel();
  new RPCHandler(router).upgrade(rpc.port2, { context: {} });
  rpc.port2.start();
  page.port2.addEventListener("message", (event) => {
    if (isTerminalPortFrame(event.data)) {
      const [port] = event.ports;
      if (isMessagePort(port)) {
        host.events.push("frame");
        host.terminalPorts.set(event.data.terminalId, port);
        openPorts.push(port);
      }
      return;
    }
    rpc.port1.postMessage(event.data);
  });
  rpc.port1.addEventListener("message", (event) => {
    page.port2.postMessage(event.data);
  });
  page.port2.start();
  rpc.port1.start();
  openPorts.push(page.port1, page.port2, rpc.port1, rpc.port2);
  return page.port1;
}

function connectTo(port: MessagePort): ElectronHostConnection {
  const listeners = new Set<(event: MessageEvent) => void>();
  const target = {
    postMessage: () => {},
    addEventListener: (
      _type: string,
      listener: (event: MessageEvent) => void,
    ) => {
      listeners.add(listener);
    },
    removeEventListener: () => {},
  };
  const connection = connectElectronHost(target as unknown as Window);
  for (const listener of listeners) {
    listener({
      source: target,
      data: { type: HOST_PORT_MESSAGE },
      ports: [port],
    } as unknown as MessageEvent);
  }
  connections.push(connection);
  return connection;
}

function newHost(): FakeHost {
  return {
    events: [],
    openedFor: [],
    openedSessions: [],
    terminalPorts: new Map(),
    openFails: false,
    closeFails: false,
    closeKeepsPort: false,
  };
}

async function open(host: FakeHost): Promise<TerminalHandle> {
  return openTerminal(connectTo(serveFakeHost(host)), {
    program: "agent",
    cols: 80,
    rows: 24,
    cwd: null,
  });
}

function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

function closeOf(port: MessagePort): ReturnType<typeof vi.fn> {
  const closed = vi.fn();
  port.addEventListener("close", closed);
  port.start();
  return closed;
}

function hostPortOf(
  host: FakeHost,
  terminal: Pick<TerminalHandle, "terminalId">,
): MessagePort {
  const port = host.terminalPorts.get(terminal.terminalId);
  if (port === undefined) {
    throw new Error("the host has no port for this terminal");
  }
  return port;
}

async function delivering(
  host: FakeHost,
  text: string,
): Promise<{ terminal: TerminalHandle; frames: unknown[] }> {
  const terminal = await open(host);
  const port = hostPortOf(host, terminal);
  const frames: unknown[] = [];
  port.addEventListener("message", (event) => {
    frames.push(event.data);
  });
  const output: string[] = [];
  terminal.onOutput((piece) => {
    output.push(piece);
  });
  postMessagePortMessage(port, text);
  await vi.waitFor(() => {
    expect(output.join("")).toBe(text);
  });
  return { terminal, frames };
}

afterEach(() => {
  for (const connection of connections.splice(0)) {
    connection.dispose();
  }
  for (const port of openPorts.splice(0)) {
    port.close();
  }
});

describe("openTerminal", () => {
  it("sends the terminal port before the open call, on the same host port", async () => {
    const host = newHost();

    const terminal = await open(host);

    expect(host.events).toEqual(["frame", "open"]);
    expect(
      openTerminalInputSchema.shape.terminalId.safeParse(terminal.terminalId)
        .success,
    ).toBe(true);
  });

  it("opens a terminal for no task unless it names one", async () => {
    const host = newHost();
    const connection = connectTo(serveFakeHost(host));
    const taskId = "0190a3c2-7b1e-7c00-8000-000000000001";

    await open(host);
    await openTerminal(connection, {
      program: "shell",
      cols: 80,
      rows: 24,
      cwd: null,
      taskId,
    });

    expect(host.openedFor).toEqual([null, taskId]);
  });

  it("opens a terminal for no session unless it names one", async () => {
    const host = newHost();
    const connection = connectTo(serveFakeHost(host));
    const sessionId = "0190a3c2-7b1e-7c00-9000-000000000001";

    await open(host);
    await openTerminal(connection, {
      program: "agent",
      cols: 80,
      rows: 24,
      cwd: null,
      sessionId,
    });

    expect(host.openedSessions).toEqual([null, sessionId]);
  });

  it("carries input to the host and output back, without oRPC", async () => {
    const host = newHost();
    const terminal = await open(host);
    const output: string[] = [];
    terminal.onOutput((text) => {
      output.push(text);
    });

    terminal.input("hello\r");

    await vi.waitFor(() => {
      expect(output).toEqual(["hello\r"]);
    });
    expect(host.events).toEqual(["frame", "open"]);
  });

  it("sends an input over the limit in several frames, in order and before what is typed next", async () => {
    const host = newHost();
    const terminal = await open(host);
    const frames: string[] = [];
    terminal.onOutput((text) => {
      frames.push(text);
    });
    const pasted = `${"a".repeat(MAX_INPUT_CHARS)}${"b".repeat(MAX_INPUT_CHARS)}c`;

    terminal.input(pasted);
    terminal.input("\r");

    await vi.waitFor(() => {
      expect(frames.at(-1)).toBe("\r");
    });
    expect(frames.slice(0, -1).join("") === pasted).toBe(true);
    expect(frames.map((frame) => frame.length)).toEqual([
      MAX_INPUT_CHARS,
      MAX_INPUT_CHARS,
      1,
      1,
    ]);
  });

  it("sends an input of exactly the limit in one frame", async () => {
    const host = newHost();
    const terminal = await open(host);
    const frames: string[] = [];
    terminal.onOutput((text) => {
      frames.push(text);
    });

    terminal.input("a".repeat(MAX_INPUT_CHARS));
    terminal.input("\r");

    await vi.waitFor(() => {
      expect(frames.map((frame) => frame.length)).toEqual([MAX_INPUT_CHARS, 1]);
    });
  });

  it("never cuts an input between the two halves of a character", async () => {
    const host = newHost();
    const terminal = await open(host);
    const frames: string[] = [];
    terminal.onOutput((text) => {
      frames.push(text);
    });
    const pasted = `a${"😀".repeat(MAX_INPUT_CHARS)}`;

    terminal.input(pasted);

    await vi.waitFor(() => {
      expect(frames.join("") === pasted).toBe(true);
    });
    expect(frames.every((frame) => frame.isWellFormed())).toBe(true);
    expect(frames.every((frame) => frame.length <= MAX_INPUT_CHARS)).toBe(true);
  });

  it("keeps output that arrives before anyone listens", async () => {
    const host = newHost();
    const terminal = await open(host);
    postMessagePortMessage(hostPortOf(host, terminal), "early");
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    const output: string[] = [];
    terminal.onOutput((text) => {
      output.push(text);
    });

    expect(output).toEqual(["early"]);
  });

  it("tells the exit, and not a loss, when the program ends", async () => {
    const host = newHost();
    const terminal = await open(host);
    const lost = vi.fn();
    terminal.onLost(lost);
    const port = hostPortOf(host, terminal);

    port.postMessage({ exit: { code: 3, signal: null } });
    port.close();

    const exit = await new Promise((resolve) => {
      terminal.onExit(resolve);
    });
    expect(exit).toEqual({ code: 3, signal: null });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(lost).not.toHaveBeenCalled();
    const late = vi.fn();
    terminal.onExit(late);
    expect(late).toHaveBeenCalledWith({ code: 3, signal: null });
  });

  it("tells a loss when the port closes without an exit", async () => {
    const host = newHost();
    const terminal = await open(host);
    const lost = vi.fn();
    terminal.onLost(lost);

    hostPortOf(host, terminal).close();

    await vi.waitFor(() => {
      expect(lost).toHaveBeenCalledOnce();
    });
    const late = vi.fn();
    terminal.onLost(late);
    expect(late).toHaveBeenCalledOnce();
  });

  it("resizes and closes through the host, without calling itself lost", async () => {
    const host = newHost();
    const terminal = await open(host);
    const lost = vi.fn();
    terminal.onLost(lost);

    await terminal.resize({ cols: 100, rows: 30 });
    await terminal.close();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    expect(host.events).toEqual(["frame", "open", "resize", "close"]);
    expect(lost).not.toHaveBeenCalled();
  });

  it("closes its port when the host refuses to open", async () => {
    const host = newHost();
    host.openFails = true;

    await expect(open(host)).rejects.toBeInstanceOf(ORPCError);

    const [port] = host.terminalPorts.values();
    const closed = vi.fn();
    port?.addEventListener("close", closed);
    port?.start();
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("drops a frame that is neither output nor an exit", async () => {
    const host = newHost();
    const terminal = await open(host);
    const output: string[] = [];
    terminal.onOutput((text) => {
      output.push(text);
    });
    const exited = vi.fn();
    terminal.onExit(exited);
    const port = hostPortOf(host, terminal);

    port.postMessage(42);
    port.postMessage({ exit: "soon" });
    port.postMessage("after");

    await vi.waitFor(() => {
      expect(output).toEqual(["after"]);
    });
    expect(exited).not.toHaveBeenCalled();
  });

  it("gives held output to the first listener only", async () => {
    const host = newHost();
    const terminal = await open(host);
    postMessagePortMessage(hostPortOf(host, terminal), "early");
    await settle();

    const first: string[] = [];
    const second: string[] = [];
    terminal.onOutput((text) => {
      first.push(text);
    });
    terminal.onOutput((text) => {
      second.push(text);
    });

    expect(first).toEqual(["early"]);
    expect(second).toEqual([]);
  });

  it("holds output again once the last listener leaves", async () => {
    const host = newHost();
    const terminal = await open(host);
    terminal.onOutput(() => {})();
    postMessagePortMessage(hostPortOf(host, terminal), "meanwhile");
    await settle();

    const output: string[] = [];
    terminal.onOutput((text) => {
      output.push(text);
    });

    expect(output).toEqual(["meanwhile"]);
  });

  it("keeps its port, once the host answered the close, until the program's exit arrives", async () => {
    const host = { ...newHost(), closeKeepsPort: true };
    const terminal = await open(host);
    const port = hostPortOf(host, terminal);
    const closed = closeOf(port);
    const exited = vi.fn();
    terminal.onExit(exited);

    const closing = terminal.close();
    await vi.waitFor(() => {
      expect(host.events).toContain("close");
    });
    expect(closed).not.toHaveBeenCalled();
    port.postMessage({ exit: { code: null, signal: "SIGTERM" } });
    await closing;

    expect(exited).toHaveBeenCalledWith({ code: null, signal: "SIGTERM" });
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("closes its port a second after the host answered the close, when no exit comes", async () => {
    const host = { ...newHost(), closeKeepsPort: true };
    const terminal = await open(host);
    const closed = closeOf(hostPortOf(host, terminal));
    const started = performance.now();

    await terminal.close();

    expect(performance.now() - started).toBeGreaterThanOrEqual(900);
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("closes its port even when the host fails to close the terminal", async () => {
    const host = newHost();
    const terminal = await open(host);
    host.closeFails = true;
    const closed = closeOf(hostPortOf(host, terminal));

    await expect(terminal.close()).rejects.toBeInstanceOf(ORPCError);

    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("closes its port when the port cannot reach the host", async () => {
    const connection = connectTo(serveFakeHost(newHost()));
    const sent: MessagePort[] = [];

    await expect(
      openTerminal(
        {
          ...connection,
          transfer: (_frame, port) => {
            sent.push(port);
            return Promise.reject(new Error("no host"));
          },
        },
        { program: "agent", cols: 80, rows: 24, cwd: null },
      ),
    ).rejects.toThrow("no host");

    const [port] = sent;
    if (port === undefined) {
      throw new Error("no port was sent");
    }
    const closed = closeOf(port);
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("stops telling an exit or a loss to a listener that unsubscribed", async () => {
    const host = newHost();
    const ending = await open(host);
    const dropped = await open(host);
    const exited = vi.fn();
    const lost = vi.fn();
    ending.onExit(exited)();
    dropped.onLost(lost)();

    postMessagePortMessage(hostPortOf(host, ending), {
      exit: { code: 0, signal: null },
    });
    hostPortOf(host, dropped).close();
    await settle();

    expect(exited).not.toHaveBeenCalled();
    expect(lost).not.toHaveBeenCalled();
  });

  it("acknowledges what the page has read as a running total", async () => {
    const { terminal, frames } = await delivering(newHost(), "x".repeat(20));

    terminal.acknowledge(5);
    terminal.acknowledge(0);
    terminal.acknowledge(-3);
    terminal.acknowledge(1.5);
    terminal.acknowledge(Number.NaN);
    terminal.acknowledge(Number.POSITIVE_INFINITY);
    terminal.acknowledge(7);

    await vi.waitFor(() => {
      expect(frames).toEqual([5, 12]);
    });
  });

  it("never acknowledges more than the output it delivered", async () => {
    const { terminal, frames } = await delivering(newHost(), "abc");

    terminal.acknowledge(2);
    terminal.acknowledge(5);
    terminal.acknowledge(1);
    await settle();

    expect(frames).toEqual([2, 3]);
  });

  it("does not count output held for a listener that is not there yet", async () => {
    const host = newHost();
    const terminal = await open(host);
    const port = hostPortOf(host, terminal);
    const frames: unknown[] = [];
    port.addEventListener("message", (event) => {
      frames.push(event.data);
    });
    postMessagePortMessage(port, "held");
    await settle();

    terminal.acknowledge(4);
    terminal.onOutput(() => {});
    terminal.acknowledge(4);
    await settle();

    expect(frames).toEqual([4]);
  });

  it("refuses a count past the largest safe integer", async () => {
    const { terminal, frames } = await delivering(newHost(), "abc");

    terminal.acknowledge(2 ** 53);
    terminal.acknowledge(Number.MAX_SAFE_INTEGER);
    await settle();

    expect(frames).toEqual([3]);
  });

  it("acknowledges what the page reads after the exit, until the port closes", async () => {
    const host = newHost();
    const { terminal, frames } = await delivering(host, "tail");
    const port = hostPortOf(host, terminal);
    const exited = vi.fn();
    terminal.onExit(exited);
    postMessagePortMessage(port, { exit: { code: 0, signal: null } });
    await vi.waitFor(() => {
      expect(exited).toHaveBeenCalledOnce();
    });

    terminal.acknowledge(4);
    await vi.waitFor(() => {
      expect(frames).toEqual([4]);
    });
  });

  it("acknowledges nothing once its port closed, it was lost or it is closing", async () => {
    const host = newHost();
    const ended = await delivering(host, "abc");
    const dropped = await delivering(host, "abc");
    const closing = await delivering(host, "abc");
    const exited = vi.fn();
    const lost = vi.fn();
    ended.terminal.onExit(exited);
    dropped.terminal.onLost(lost);
    const endedPort = hostPortOf(host, ended.terminal);
    postMessagePortMessage(endedPort, { exit: { code: 0, signal: null } });
    endedPort.close();
    hostPortOf(host, dropped.terminal).close();
    await vi.waitFor(() => {
      expect([exited.mock.calls.length, lost.mock.calls.length]).toEqual([
        1, 1,
      ]);
    });
    await settle();
    const closed = closing.terminal.close();
    const posted = vi.spyOn(MessagePort.prototype, "postMessage");

    ended.terminal.acknowledge(3);
    dropped.terminal.acknowledge(3);
    closing.terminal.acknowledge(3);

    expect(posted).not.toHaveBeenCalled();
    posted.mockRestore();
    await closed;
  });

  it("tells the host when the page hides and shows the terminal", async () => {
    const { terminal, frames } = await delivering(newHost(), "x");

    terminal.setVisible(false);
    terminal.setVisible(true);

    await vi.waitFor(() => {
      expect(frames).toEqual([{ visible: false }, { visible: true }]);
    });
  });

  it("gives a snapshot to its listener, holding it until one listens, and never counts it as output read", async () => {
    const host = newHost();
    const { terminal, frames } = await delivering(host, "abc");
    const port = hostPortOf(host, terminal);
    postMessagePortMessage(port, { snapshot: "the whole screen" });
    await settle();

    const snapshots: string[] = [];
    const stop = terminal.onSnapshot((snapshot) => {
      snapshots.push(snapshot);
    });
    terminal.acknowledge(20);
    postMessagePortMessage(port, { snapshot: "again" });
    await vi.waitFor(() => {
      expect(snapshots).toEqual(["the whole screen", "again"]);
    });
    stop();
    postMessagePortMessage(port, { snapshot: "unheard" });
    await settle();

    expect(snapshots).toEqual(["the whole screen", "again"]);
    expect(frames).toEqual([]);
  });

  it("never lets output that came after a held snapshot reach the page before it", async () => {
    const host = newHost();
    const terminal = await open(host);
    const port = hostPortOf(host, terminal);
    const seen: string[] = [];
    terminal.onOutput((text) => {
      seen.push(`output ${text}`);
    });

    postMessagePortMessage(port, "before");
    postMessagePortMessage(port, { snapshot: "screen" });
    postMessagePortMessage(port, "after");
    await settle();
    terminal.onSnapshot((snapshot) => {
      seen.push(`snapshot ${snapshot}`);
    });

    expect(seen).toEqual(["output before", "snapshot screen", "output after"]);
  });

  it("drops held output and an older held snapshot once a snapshot arrives, and keeps what follows it", async () => {
    const host = newHost();
    const terminal = await open(host);
    const port = hostPortOf(host, terminal);

    postMessagePortMessage(port, "stale");
    postMessagePortMessage(port, { snapshot: "old screen" });
    postMessagePortMessage(port, "also stale");
    postMessagePortMessage(port, { snapshot: "screen" });
    postMessagePortMessage(port, "after");
    await settle();
    const seen: string[] = [];
    terminal.onOutput((text) => {
      seen.push(`output ${text}`);
    });
    terminal.onSnapshot((snapshot) => {
      seen.push(`snapshot ${snapshot}`);
    });

    expect(seen).toEqual(["snapshot screen", "output after"]);
  });

  it("counts, after a snapshot, from everything the host sent before it, so the page's acknowledgements still free the window", async () => {
    const host = newHost();
    const { terminal, frames } = await delivering(
      host,
      "read but never acknowledged",
    );
    const port = hostPortOf(host, terminal);
    terminal.onOutput(() => {})();
    postMessagePortMessage(port, "dropped");
    postMessagePortMessage(port, { snapshot: "screen" });
    terminal.onSnapshot(() => {});
    terminal.onOutput(() => {});
    postMessagePortMessage(port, "new");
    await settle();

    terminal.acknowledge(3);

    await vi.waitFor(() => {
      expect(frames).toEqual([
        "read but never acknowledged".length + "dropped".length + 3,
      ]);
    });
  });

  it("stops calling a listener that unsubscribed", async () => {
    const host = newHost();
    const terminal = await open(host);
    const output = vi.fn();
    terminal.onOutput(output)();

    terminal.input("ignored");
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    expect(output).not.toHaveBeenCalled();
  });
});

describe("attachTerminal", () => {
  const TERMINAL_ID = "01890a5d-ac96-774b-bcce-b302099a8057";

  it("sends the new port before the attach call, then gives the snapshot first and the live output after it", async () => {
    const host = newHost();
    const connection = connectTo(serveFakeHost(host));

    const terminal = await attachTerminal(connection, TERMINAL_ID);
    const seen: string[] = [];
    terminal.onOutput((text) => {
      seen.push(`output:${text}`);
    });
    terminal.onSnapshot((snapshot) => {
      seen.push(`snapshot:${snapshot}`);
    });
    terminal.input("again");

    await vi.waitFor(() => {
      expect(seen).toEqual(["snapshot:kept screen", "output:again"]);
    });
    expect(host.events).toEqual(["frame", "attach"]);
    expect(terminal.terminalId).toBe(TERMINAL_ID);
  });

  it("acknowledges from zero on the new port", async () => {
    const host = newHost();
    const terminal = await attachTerminal(
      connectTo(serveFakeHost(host)),
      TERMINAL_ID,
    );
    const port = hostPortOf(host, terminal);
    const frames: unknown[] = [];
    port.addEventListener("message", (event) => {
      frames.push(event.data);
    });
    terminal.onSnapshot(() => {});
    terminal.onOutput(() => {});
    postMessagePortMessage(port, "abc");
    await settle();

    terminal.acknowledge(3);

    await vi.waitFor(() => {
      expect(frames).toEqual([3]);
    });
  });

  it("shares one attach between calls for the same terminal while it is in flight, as React's strict mode makes", async () => {
    const host = newHost();
    const connection = connectTo(serveFakeHost(host));

    const first = attachTerminal(connection, TERMINAL_ID);
    const second = attachTerminal(connection, TERMINAL_ID);

    expect(second).toBe(first);
    const terminal = await first;
    const seen: string[] = [];
    terminal.onSnapshot((snapshot) => {
      seen.push(snapshot);
    });
    terminal.input("again");
    terminal.onOutput((text) => {
      seen.push(text);
    });
    await vi.waitFor(() => {
      expect(seen).toEqual(["kept screen", "again"]);
    });
    expect(host.events).toEqual(["frame", "attach"]);

    await attachTerminal(connection, TERMINAL_ID);
    expect(host.events).toEqual(["frame", "attach", "frame", "attach"]);
  });

  it("attaches again once an attach that failed is done", async () => {
    const host = newHost();
    const connection = connectTo(serveFakeHost(host));
    host.openFails = true;
    await expect(attachTerminal(connection, TERMINAL_ID)).rejects.toThrow(
      "GENERIC.ARGUMENT_INVALID",
    );
    host.openFails = false;

    await expect(
      attachTerminal(connection, TERMINAL_ID),
    ).resolves.toMatchObject({ terminalId: TERMINAL_ID });
  });

  it("closes its port when the host refuses to attach", async () => {
    const host = newHost();
    host.openFails = true;

    await expect(
      attachTerminal(connectTo(serveFakeHost(host)), TERMINAL_ID),
    ).rejects.toBeInstanceOf(ORPCError);

    const closed = closeOf(hostPortOf(host, { terminalId: TERMINAL_ID }));
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledOnce();
    });
  });
});

describe("terminal frames", () => {
  it("knows a terminal port frame", () => {
    expect(
      isTerminalPortFrame({ type: TERMINAL_PORT_FRAME, terminalId: "a" }),
    ).toBe(true);
    expect(isTerminalPortFrame({ type: TERMINAL_PORT_FRAME })).toBe(false);
    expect(isTerminalPortFrame("verdikt:terminal-port")).toBe(false);
    expect(isTerminalPortFrame(null)).toBe(false);
  });

  it("takes a whole count of zero or more as an acknowledgement, and nothing else", () => {
    expect(isAcknowledgement(0)).toBe(true);
    expect(isAcknowledgement(42)).toBe(true);
    expect(isAcknowledgement(-1)).toBe(false);
    expect(isAcknowledgement(1.5)).toBe(false);
    expect(isAcknowledgement(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isAcknowledgement(Number.NaN)).toBe(false);
    expect(isAcknowledgement("42")).toBe(false);
  });

  it("accepts output, a snapshot and an exit towards the page", () => {
    expect(isToPage("text")).toBe(true);
    expect(isToPage({ exit: { code: null, signal: "SIGHUP" } })).toBe(true);
    expect(isToPage({ exit: { code: "3", signal: null } })).toBe(false);
    expect(isToPage({ exit: { code: 3, signal: 9 } })).toBe(false);
    expect(isToPage({ exit: null })).toBe(false);
    expect(isToPage({ snapshot: "screen" })).toBe(true);
    expect(isToPage({ snapshot: 3 })).toBe(false);
    expect(isToPage(3)).toBe(false);
  });
});

const RESUMED = "0190a4c0-0000-7000-9000-000000000001";

function rowsOf(...rows: string[]) {
  return rows.map((row) => ({
    isWrapped: row.startsWith("+"),
    translateToString: () => row.replace(/^\+/u, ""),
  }));
}

describe("isResumeHint", () => {
  it("knows what Claude Code says when it exits, whatever the width", () => {
    expect(
      isResumeHint(
        rowsOf(
          "",
          "Resume this session with:",
          `claude --resume ${RESUMED}`,
          "",
        ),
      ),
    ).toBe(true);
    expect(
      isResumeHint(
        rowsOf(
          "Resume this session with:",
          `claude --resume ${RESUMED.slice(0, 10)}`,
          `+${RESUMED.slice(10)}`,
        ),
      ),
    ).toBe(true);
    expect(
      isResumeHint(
        rowsOf("Resume this session with:", 'claude --resume "fix the login"'),
      ),
    ).toBe(true);
  });

  it("does not take anything said beside it for the hint", () => {
    expect(isResumeHint(rowsOf("", ""))).toBe(false);
    expect(isResumeHint(rowsOf("It crashed"))).toBe(false);
    expect(
      isResumeHint(
        rowsOf(
          "It crashed",
          "Resume this session with:",
          `claude --resume ${RESUMED}`,
        ),
      ),
    ).toBe(false);
    expect(
      isResumeHint(
        rowsOf(
          "Resume this session with:",
          `claude --resume ${RESUMED}`,
          "It crashed",
        ),
      ),
    ).toBe(false);
  });
});
