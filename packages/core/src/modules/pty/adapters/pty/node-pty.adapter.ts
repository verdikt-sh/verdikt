import { createRequire } from "node:module";
import { constants } from "node:os";

import { TERMINAL_NAME } from "@repo/core/libs/process/terminal-environment";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import {
  type NodePtyDescriptor,
  NodePtyInput,
} from "@repo/core/modules/pty/adapters/pty/node-pty-input.client";
import type {
  Pty,
  PtyPort,
  PtySize,
  PtySpawnInput,
} from "@repo/core/modules/pty/adapters/pty/pty.port";
import type { IDisposable, IPty } from "node-pty";

type NodePtyModule = Pick<typeof import("node-pty"), "spawn">;

const ENDED_WHILE_PAUSED_POLL_MS = 15;

function hasEnded(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

const SIGNAL_NAMES = new Map(
  Object.entries(constants.signals).map(([name, number]) => [number, name]),
);

function exitOf(exitCode: number, signal: number | undefined): ProcessExit {
  if (signal !== undefined && signal !== 0) {
    return {
      code: null,
      signal: SIGNAL_NAMES.get(signal) ?? String(signal),
      error: null,
    };
  }
  return { code: exitCode, signal: null, error: null };
}

function isNodePty(value: unknown): value is NodePtyModule {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "spawn") === "function"
  );
}

function requireNodePty(): unknown {
  return createRequire(import.meta.url)("node-pty");
}

function nodePtyOf(loaded: unknown): NodePtyModule {
  if (!isNodePty(loaded)) {
    throw new TypeError("node-pty has no spawn");
  }
  return loaded;
}

function descriptorOf(pty: IPty): NodePtyDescriptor {
  const fd: unknown = Reflect.get(pty, "fd");
  const socket: unknown = Reflect.get(pty, "_socket");
  if (
    typeof fd !== "number" ||
    typeof socket !== "object" ||
    socket === null ||
    typeof Reflect.get(socket, "destroyed") !== "boolean"
  ) {
    throw new TypeError("node-pty does not show its descriptor");
  }
  return {
    pid: pty.pid,
    fd,
    isClosed: () => Reflect.get(socket, "destroyed") === true,
  };
}

class NodePty implements Pty {
  public readonly pid: number;
  public readonly exited: Promise<ProcessExit>;
  private readonly subscriptions: IDisposable[] = [];
  private endWatch: ReturnType<typeof setInterval> | null = null;
  private readonly descriptor: NodePtyDescriptor;
  private readonly input: NodePtyInput;
  private over = false;

  public constructor(
    private readonly pty: IPty,
    private readonly served: {
      ended: (pid: number) => boolean;
      logger: Pick<LoggerPort, "warn">;
    },
  ) {
    this.pid = pty.pid;
    this.descriptor = descriptorOf(pty);
    this.input = new NodePtyInput(
      { ...this.descriptor, isClosed: () => this.isClosed() },
      served.logger,
    );
    this.exited = new Promise((resolve) => {
      pty.onExit(({ exitCode, signal }) => {
        this.stopEndWatch();
        this.over = true;
        resolve(exitOf(exitCode, signal));
      });
    });
  }

  public write(text: string): void {
    this.input.write(text);
  }

  public resize(size: PtySize): void {
    if (!this.isClosed()) {
      this.pty.resize(size.cols, size.rows);
    }
  }

  public onData(listener: (text: string) => void): void {
    if (!this.over) {
      this.subscriptions.push(this.pty.onData(listener));
    }
  }

  public pause(): void {
    if (this.over || this.endWatch !== null) {
      return;
    }
    this.pty.pause();
    this.endWatch = setInterval(() => {
      if (this.served.ended(this.pid)) {
        this.resume();
      }
    }, ENDED_WHILE_PAUSED_POLL_MS);
    this.endWatch.unref();
  }

  public resume(): void {
    this.stopEndWatch();
    if (!this.over) {
      this.pty.resume();
    }
  }

  public dispose(): void {
    this.stopEndWatch();
    this.over = true;
    for (const subscription of this.subscriptions.splice(0)) {
      subscription.dispose();
    }
  }

  private isClosed(): boolean {
    return this.over || this.descriptor.isClosed();
  }

  private stopEndWatch(): void {
    if (this.endWatch !== null) {
      clearInterval(this.endWatch);
      this.endWatch = null;
    }
  }
}

export class NodePtyAdapter implements PtyPort {
  private loaded: NodePtyModule | null = null;

  public constructor(
    private readonly logger: Pick<LoggerPort, "warn">,
    private readonly load: () => unknown = requireNodePty,
    private readonly ended: (pid: number) => boolean = hasEnded,
  ) {}

  public spawn(input: PtySpawnInput): Pty {
    this.loaded ??= nodePtyOf(this.load());
    return new NodePty(
      this.loaded.spawn(input.command, input.args, {
        name: TERMINAL_NAME,
        cols: input.size.cols,
        rows: input.size.rows,
        cwd: input.cwd,
        env: input.env,
        encoding: "utf8",
      }),
      { ended: this.ended, logger: this.logger },
    );
  }
}
