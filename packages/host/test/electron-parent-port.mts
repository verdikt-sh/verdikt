import { MessageChannel, type MessagePort } from "node:worker_threads";

import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import { HOST_CONNECT } from "@repo/host/host-protocol";
import type { HostClient } from "@repo/sdk/electron-client";
import { TERMINAL_PORT_FRAME } from "@repo/sdk/terminal-channel";

type ParentPortEvent = { data: unknown; ports: MessagePort[] };
type ParentPortListener = (event: ParentPortEvent) => void;
type HostConnection = { port: MessagePort; rpc: HostClient };
type Answer = {
  type: string;
  terminalId: string;
  call: () => Promise<unknown>;
};

const SEND_CHANNEL = "test:send-channel";
const CHANNEL_CLOSED = "test:channel-closed";
const OPEN_TERMINAL = "test:open-terminal";
const RESIZE_TERMINAL = "test:resize-terminal";
const EARLY_MESSAGE = "TEST_PARENT_PORT_EARLY_MESSAGE";

const listeners: ParentPortListener[] = [];
let client: HostConnection | null = null;

function sendToParent(message: unknown): void {
  if (process.send === undefined) {
    throw new Error("electron-parent-port needs an IPC channel to its parent");
  }
  process.send(message);
}

function deliver(data: unknown, ports: MessagePort[]): void {
  for (const listener of listeners) {
    listener({ data, ports });
  }
}

function fieldOf(message: unknown, key: string): unknown {
  if (typeof message !== "object" || message === null) {
    return null;
  }
  const field: unknown = Reflect.get(message, key);
  return field;
}

function stringFieldOf(message: unknown, key: string): string {
  const field = fieldOf(message, key);
  if (typeof field !== "string") {
    throw new TypeError(`the test message has no string "${key}"`);
  }
  return field;
}

Reflect.set(process, "parentPort", {
  on(event: string, listener: ParentPortListener): void {
    if (event !== "message") return;
    listeners.push(listener);
    const early = process.env[EARLY_MESSAGE];
    if (early !== undefined && early !== "") {
      listener({ data: { type: early }, ports: [] });
    }
  },
  postMessage(message: unknown): void {
    sendToParent(message);
  },
});

function hostClient(): HostConnection {
  if (client === null) {
    const { port1, port2 } = new MessageChannel();
    deliver({ type: HOST_CONNECT }, [port2]);
    port1.start();
    client = {
      port: port1,
      rpc: createORPCClient<HostClient>(new RPCLink({ port: port1 })),
    };
  }
  return client;
}

async function answer({ type, terminalId, call }: Answer): Promise<void> {
  try {
    await call();
    sendToParent({ type, terminalId, code: null });
  } catch (error) {
    sendToParent({
      type,
      terminalId,
      code: error instanceof ORPCError ? error.code : String(error),
    });
  }
}

function openTerminal(terminalId: string): void {
  const { port, rpc } = hostClient();
  const terminal = new MessageChannel();
  port.postMessage({ type: TERMINAL_PORT_FRAME, terminalId }, [terminal.port2]);
  void answer({
    type: OPEN_TERMINAL,
    terminalId,
    call: () =>
      rpc.terminal.open({
        terminalId,
        program: "claude",
        cols: 80,
        rows: 24,
        cwd: null,
      }),
  });
}

function resizeTerminal(terminalId: string): void {
  void answer({
    type: RESIZE_TERMINAL,
    terminalId,
    call: () =>
      hostClient().rpc.terminal.resize({ terminalId, cols: 100, rows: 30 }),
  });
}

function sendChannel(message: unknown): void {
  const { port1, port2 } = new MessageChannel();
  port1.on("close", () => {
    sendToParent({ type: CHANNEL_CLOSED });
  });
  deliver({ type: stringFieldOf(message, "channelType") }, [port2]);
  if (fieldOf(message, "closeOwnEnd") === true) port1.close();
}

process.on("message", (message: unknown) => {
  const type = fieldOf(message, "type");
  if (type === OPEN_TERMINAL) {
    openTerminal(stringFieldOf(message, "terminalId"));
  } else if (type === RESIZE_TERMINAL) {
    resizeTerminal(stringFieldOf(message, "terminalId"));
  } else if (type === SEND_CHANNEL) {
    sendChannel(message);
  }
});
