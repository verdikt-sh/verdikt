import { postMessagePortMessage } from "@orpc/client/message-port";

import type { ElectronHostConnection } from "./electron-client.js";
import type { TerminalProgram, TerminalSize } from "./terminal.contract.js";
import { createUuidV7 } from "./uuid-v7.js";

export const TERMINAL_PORT_FRAME = "verdikt:terminal-port";

export const MAX_INPUT_CHARS = 65_536;

const RESUME_HINT =
  /^Resume this session with:\s*\S+ (?:--resume|-r) (?:"[^"]*"|\S+)$/u;

type ScreenLine = {
  isWrapped: boolean;
  translateToString(trimRight: boolean): string;
};

export function isResumeHint(lines: Iterable<ScreenLine | undefined>): boolean {
  let text = "";
  for (const line of lines) {
    if (line !== undefined) {
      text += `${line.isWrapped ? "" : "\n"}${line.translateToString(true)}`;
    }
  }
  return RESUME_HINT.test(text.trim());
}

export function isAcknowledgement(frame: unknown): frame is number {
  return Number.isSafeInteger(frame) && Number(frame) >= 0;
}

export type TerminalPortFrame = {
  type: typeof TERMINAL_PORT_FRAME;
  terminalId: string;
};

export function isTerminalPortFrame(
  value: unknown,
): value is TerminalPortFrame {
  return (
    typeof value === "object" &&
    value !== null &&
    Reflect.get(value, "type") === TERMINAL_PORT_FRAME &&
    typeof Reflect.get(value, "terminalId") === "string"
  );
}

export type TerminalExit = { code: number | null; signal: string | null };

export type ToPage = string | { snapshot: string } | { exit: TerminalExit };

export type ToPty = string | number | { visible: boolean };

const EXIT_AFTER_CLOSE_MS = 1000;

export type OpenTerminalOptions = TerminalSize & {
  program: TerminalProgram;
  cwd: string | null;
  taskId?: string | null;
  sessionId?: string | null;
};

export interface TerminalHandle {
  readonly terminalId: string;
  input(text: string): void;
  acknowledge(readChars: number): void;
  setVisible(visible: boolean): void;
  resize(size: TerminalSize): Promise<void>;
  onOutput(listener: (text: string) => void): () => void;
  onSnapshot(listener: (snapshot: string) => void): () => void;
  onExit(listener: (exit: TerminalExit) => void): () => void;
  onLost(listener: () => void): () => void;
  close(): Promise<void>;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === "number";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isTerminalExit(value: unknown): value is TerminalExit {
  return (
    isObject(value) &&
    isNullableNumber(Reflect.get(value, "code")) &&
    isNullableString(Reflect.get(value, "signal"))
  );
}

function isSnapshot(value: unknown): value is { snapshot: string } {
  return isObject(value) && typeof Reflect.get(value, "snapshot") === "string";
}

export function isToPage(value: unknown): value is ToPage {
  return (
    typeof value === "string" ||
    isSnapshot(value) ||
    (isObject(value) && isTerminalExit(Reflect.get(value, "exit")))
  );
}

class Listeners<T> {
  private readonly listeners = new Set<(value: T) => void>();

  public add(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public get size(): number {
    return this.listeners.size;
  }

  public emit(value: T): void {
    for (const listener of this.listeners) {
      listener(value);
    }
  }
}

type HeldFrame = { output: string } | { snapshot: string };

const HIGH_SURROGATE_AT_THE_END = /[\uD800-\uDBFF]$/;

function inputFrames(text: string): string[] {
  const frames: string[] = [];
  let rest = text;
  while (rest.length > MAX_INPUT_CHARS) {
    const full = rest.slice(0, MAX_INPUT_CHARS);
    const frame = HIGH_SURROGATE_AT_THE_END.test(full)
      ? full.slice(0, -1)
      : full;
    frames.push(frame);
    rest = rest.slice(frame.length);
  }
  frames.push(rest);
  return frames;
}

class TerminalChannel implements TerminalHandle {
  private readonly output = new Listeners<string>();
  private readonly snapshots = new Listeners<string>();
  private readonly exits = new Listeners<TerminalExit>();
  private readonly lost = new Listeners<null>();
  private readonly held: HeldFrame[] = [];
  private exit: TerminalExit | null = null;
  private acknowledged = 0;
  private delivered = 0;
  private portClosed = false;
  private wasLost = false;
  private closing = false;
  private readonly ended = Promise.withResolvers<void>();

  public constructor(
    public readonly terminalId: string,
    private readonly port: MessagePort,
    private readonly connection: ElectronHostConnection,
  ) {
    port.addEventListener("message", (event: MessageEvent) => {
      this.receive(event.data);
    });
    port.addEventListener("close", () => {
      this.portClosed = true;
      this.ended.resolve();
      if (this.exit === null && !this.closing) {
        this.wasLost = true;
        this.lost.emit(null);
      }
    });
    port.start();
  }

  public input(text: string): void {
    for (const frame of inputFrames(text)) {
      postMessagePortMessage(this.port, frame);
    }
  }

  public acknowledge(readChars: number): void {
    if (
      !Number.isSafeInteger(readChars) ||
      readChars <= 0 ||
      this.portClosed ||
      this.wasLost ||
      this.closing
    ) {
      return;
    }
    const acknowledged = Math.min(
      this.acknowledged + readChars,
      this.delivered,
    );
    if (acknowledged === this.acknowledged) {
      return;
    }
    this.acknowledged = acknowledged;
    postMessagePortMessage(this.port, acknowledged);
  }

  public setVisible(visible: boolean): void {
    postMessagePortMessage(this.port, { visible });
  }

  public async resize(size: TerminalSize): Promise<void> {
    await this.connection.client.terminal.resize({
      terminalId: this.terminalId,
      ...size,
    });
  }

  public onOutput(listener: (text: string) => void): () => void {
    const remove = this.output.add(listener);
    this.deliverHeld();
    return remove;
  }

  public onSnapshot(listener: (snapshot: string) => void): () => void {
    const remove = this.snapshots.add(listener);
    this.deliverHeld();
    return remove;
  }

  public onExit(listener: (exit: TerminalExit) => void): () => void {
    if (this.exit !== null) {
      listener(this.exit);
    }
    return this.exits.add(listener);
  }

  public onLost(listener: () => void): () => void {
    if (this.wasLost) {
      listener();
    }
    return this.lost.add(() => {
      listener();
    });
  }

  public async close(): Promise<void> {
    this.closing = true;
    try {
      await this.connection.client.terminal.close({
        terminalId: this.terminalId,
      });
      await this.exitOrTimeout();
    } finally {
      this.port.close();
    }
  }

  private async exitOrTimeout(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, EXIT_AFTER_CLOSE_MS);
    });
    try {
      await Promise.race([this.ended.promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  public abandon(): void {
    this.closing = true;
    this.port.close();
  }

  private receive(frame: unknown): void {
    if (!isToPage(frame)) {
      return;
    }
    if (typeof frame === "string") {
      this.held.push({ output: frame });
      this.deliverHeld();
      return;
    }
    if (isSnapshot(frame)) {
      for (const dropped of this.held.splice(0)) {
        if ("output" in dropped) {
          this.delivered += dropped.output.length;
        }
      }
      this.acknowledged = this.delivered;
      this.held.push(frame);
      this.deliverHeld();
      return;
    }
    this.exit = frame.exit;
    this.exits.emit(frame.exit);
    this.ended.resolve();
  }

  private deliverHeld(): void {
    for (let next = this.held[0]; next !== undefined; next = this.held[0]) {
      if ("output" in next) {
        if (this.output.size === 0) {
          return;
        }
        this.held.shift();
        this.delivered += next.output.length;
        this.output.emit(next.output);
      } else {
        if (this.snapshots.size === 0) {
          return;
        }
        this.held.shift();
        this.snapshots.emit(next.snapshot);
      }
    }
  }
}

async function connectTerminal(
  connection: ElectronHostConnection,
  terminalId: string,
  call: () => Promise<unknown>,
): Promise<TerminalHandle> {
  const { port1, port2 } = new MessageChannel();
  const channel = new TerminalChannel(terminalId, port1, connection);
  const frame: TerminalPortFrame = { type: TERMINAL_PORT_FRAME, terminalId };
  try {
    await connection.transfer(frame, port2);
    await call();
  } catch (error) {
    channel.abandon();
    throw error;
  }
  return channel;
}

export function openTerminal(
  connection: ElectronHostConnection,
  options: OpenTerminalOptions,
): Promise<TerminalHandle> {
  const terminalId = createUuidV7();
  return connectTerminal(connection, terminalId, () =>
    connection.client.terminal.open({
      terminalId,
      program: options.program,
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      taskId: options.taskId ?? null,
      sessionId: options.sessionId ?? null,
    }),
  );
}

const attaching = new WeakMap<
  ElectronHostConnection,
  Map<string, Promise<TerminalHandle>>
>();

export function attachTerminal(
  connection: ElectronHostConnection,
  terminalId: string,
): Promise<TerminalHandle> {
  const inFlight =
    attaching.get(connection) ?? new Map<string, Promise<TerminalHandle>>();
  attaching.set(connection, inFlight);
  const pending = inFlight.get(terminalId) ?? null;
  if (pending !== null) {
    return pending;
  }
  const attached = connectTerminal(connection, terminalId, () =>
    connection.client.terminal.attach({ terminalId }),
  ).finally(() => {
    inFlight.delete(terminalId);
  });
  inFlight.set(terminalId, attached);
  return attached;
}
