import { basename } from "node:path";

import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import type {
  Pty,
  PtyPort,
  PtySize,
  PtySpawnInput,
} from "@repo/core/modules/pty/adapters/pty/pty.port";

const FIRST_FAKE_PTY_PID = 8000;
const NOT_FOUND_CODE = 1;
const EXIT_SCRIPT = /^exit (\d+)$/;

export const FAKE_INSTALLED_PROGRAMS = ["cat", "sh", "claude", "zsh", "bash"];

export class FakePty implements Pty {
  public readonly exited: Promise<ProcessExit>;
  public readonly written: string[] = [];
  public size: PtySize;
  public paused = false;
  public disposed = false;
  private readonly listeners: ((text: string) => void)[] = [];
  private held: string[] = [];
  private finished = false;
  private readonly finish: (exit: ProcessExit) => void;

  public constructor(
    public readonly pid: number,
    public readonly input: PtySpawnInput,
  ) {
    this.size = input.size;
    const { promise, resolve } = Promise.withResolvers<ProcessExit>();
    this.exited = promise;
    this.finish = resolve;
  }

  public write(text: string): void {
    if (this.finished || this.disposed) {
      return;
    }
    this.written.push(text);
    this.emit(text);
  }

  public resize(size: PtySize): void {
    if (!this.finished && !this.disposed) {
      this.size = size;
    }
  }

  public onData(listener: (text: string) => void): void {
    if (!this.disposed) {
      this.listeners.push(listener);
    }
  }

  public pause(): void {
    this.paused = true;
  }

  public resume(): void {
    this.paused = false;
    for (const text of this.held.splice(0)) {
      this.deliver(text);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.listeners.length = 0;
    this.held = [];
  }

  public emit(text: string): void {
    if (this.paused) {
      this.held.push(text);
    } else {
      this.deliver(text);
    }
  }

  public exit(exit: ProcessExit): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    if (this.paused) {
      this.resume();
    }
    this.finish(exit);
  }

  private deliver(text: string): void {
    for (const listener of this.listeners) {
      listener(text);
    }
  }
}

export class FakePtyAdapter implements PtyPort {
  public readonly spawned: FakePty[] = [];
  public spawnFailure: string | null = null;
  private nextPid = FIRST_FAKE_PTY_PID;

  public constructor(
    private readonly installed: readonly string[] = FAKE_INSTALLED_PROGRAMS,
  ) {}

  public spawn(input: PtySpawnInput): FakePty {
    if (this.spawnFailure !== null) {
      throw new Error(this.spawnFailure);
    }
    const pty = new FakePty(this.nextPid, input);
    this.nextPid += 1;
    this.spawned.push(pty);
    const code = this.exitCodeOf(input);
    if (code !== null) {
      setImmediate(() => {
        pty.exit({ code, signal: null, error: null });
      });
    }
    return pty;
  }

  private exitCodeOf(input: PtySpawnInput): number | null {
    if (!this.installed.includes(basename(input.command))) {
      return NOT_FOUND_CODE;
    }
    const script = input.args[0] === "-c" ? (input.args[1] ?? "") : "";
    const match = EXIT_SCRIPT.exec(script);
    return match === null ? null : Number(match[1]);
  }
}
