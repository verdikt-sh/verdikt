import {
  type ChildProcess,
  spawn,
  type StdioOptions,
} from "node:child_process";
import { stat } from "node:fs/promises";
import { uptime } from "node:os";
import type { Readable } from "node:stream";

import type { OnModuleInit } from "@nestjs/common";
import { sendSignal } from "@repo/core/libs/process/process-signal";
import type {
  ProcessRow,
  ProcessSignal,
  SignalOutcome,
  SignalTarget,
} from "@repo/core/libs/process/process-tree";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  CapturingProcess,
  DialogueProcess,
  OutputPiece,
  ProcessDetails,
  ProcessExit,
  ProcessPort,
  ReadingProcess,
  SpawnCapturingInput,
  SpawnDialogueInput,
  SpawnedProcess,
  SpawnFollowingInput,
  SpawnInput,
  SpawnReadingInput,
} from "@repo/core/modules/process/adapters/process/process.port";
import { ProcfsProcessTableClient } from "@repo/core/modules/process/adapters/process/procfs-process-table.client";
import { PsProcessTableClient } from "@repo/core/modules/process/adapters/process/ps-process-table.client";
import { SocketPeerClient } from "@repo/core/modules/process/adapters/process/socket-peer.client";
import { SysctlProcessTableClient } from "@repo/core/modules/process/adapters/process/sysctl-process-table.client";

const NO_DETAILS: ProcessDetails = { command: null, cwd: null, marker: null };

interface NativeProcessTable {
  load(): Promise<void>;
  read(): ProcessRow[] | Promise<ProcessRow[]>;
  inspect(pid: number, markerName: string): ProcessDetails;
}

const NATIVE_TABLES: Record<HostPlatform, () => NativeProcessTable> = {
  darwin: () => new SysctlProcessTableClient(),
  linux: () => new ProcfsProcessTableClient(),
};
const DRAIN_MS = 100;

const CLOSED_INPUT_CODES: ReadonlySet<string> = new Set([
  "EPIPE",
  "ERR_STREAM_DESTROYED",
]);

function isClosedInput(error: NodeJS.ErrnoException): boolean {
  return error.code !== undefined && CLOSED_INPUT_CODES.has(error.code);
}

export class NodeProcessAdapter implements ProcessPort, OnModuleInit {
  private readonly ps = new PsProcessTableClient();
  private readonly peers: SocketPeerClient;
  private native: NativeProcessTable | null = null;

  public constructor(
    private readonly logger: Pick<LoggerPort, "warn">,
    private readonly platform: HostPlatform,
  ) {
    this.peers = new SocketPeerClient(platform);
  }

  public async onModuleInit(): Promise<void> {
    const client = NATIVE_TABLES[this.platform]();
    try {
      await client.load();
      this.native = client;
    } catch (error) {
      this.logger.warn("process table falls back to ps", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  public spawn(input: SpawnInput): Promise<SpawnedProcess> {
    return this.started(this.launch(input, "ignore"));
  }

  public async spawnReading(input: SpawnReadingInput): Promise<ReadingProcess> {
    const child = this.launch(input, ["ignore", "pipe", "ignore"]);
    const output = this.readOutput(child.stdout, input.maxBytes);
    const started = await this.started(child);
    return { ...started, output };
  }

  public async spawnCapturing(
    input: SpawnCapturingInput,
  ): Promise<CapturingProcess> {
    const child = this.launch(input, [
      input.input === undefined ? "ignore" : "pipe",
      "pipe",
      "pipe",
    ]);
    this.written(child, input.input);
    const stdout = this.capture(child.stdout, input.maxBytes);
    const stderr = this.capture(child.stderr, input.maxBytes);
    const { onStderr } = input;
    if (onStderr !== undefined) {
      child.stderr?.on("data", onStderr);
    }
    const started = await this.started(child);
    const output = Promise.all([stdout, stderr]).then(([out, err]) => ({
      output: out.bytes,
      stderr: err.bytes,
      truncated: out.truncated || err.truncated,
    }));
    return { ...started, output };
  }

  public spawnFollowing(input: SpawnFollowingInput): Promise<SpawnedProcess> {
    const child = this.launch(input, [
      input.input === undefined ? "ignore" : "pipe",
      "pipe",
      "pipe",
    ]);
    this.written(child, input.input);
    return this.started(child, this.followed(child, input.onOutput));
  }

  public async spawnDialogue(
    input: SpawnDialogueInput,
  ): Promise<DialogueProcess> {
    const child = this.launch(input, ["pipe", "pipe", "pipe"]);
    const { stdin } = child;
    stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (!isClosedInput(error)) {
        this.logger.warn("process input failed", { err: error });
      }
    });
    const started = await this.started(
      child,
      this.followed(child, input.onOutput),
    );
    const isOpen = (): boolean =>
      child.exitCode === null &&
      child.signalCode === null &&
      stdin?.writable === true;
    return {
      ...started,
      write: (text) => {
        if (isOpen()) {
          stdin?.write(text);
        }
      },
      end: () => {
        stdin?.end();
      },
    };
  }

  public async readTable(): Promise<ProcessRow[]> {
    try {
      return await (this.native?.read() ?? this.ps.read());
    } catch {
      return this.ps.read();
    }
  }

  public signal(target: SignalTarget, signal: ProcessSignal): SignalOutcome {
    return sendSignal(target, signal);
  }

  public inspect(pid: number, markerName: string): ProcessDetails {
    return this.native?.inspect(pid, markerName) ?? NO_DETAILS;
  }

  public async peerOf(socketFd: number): Promise<number | null> {
    try {
      return await this.peers.read(socketFd);
    } catch (error) {
      this.logger.warn("the peer of a socket cannot be named", { err: error });
      return null;
    }
  }

  public async isDirectory(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isDirectory();
    } catch {
      return false;
    }
  }

  public selfPid(): number {
    return process.pid;
  }

  public bootTimeSeconds(): number {
    return Math.round(Date.now() / 1000 - uptime());
  }

  public nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }

  private written(
    child: ChildProcess,
    input: string | Uint8Array | undefined,
  ): void {
    if (input === undefined) {
      return;
    }
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (!isClosedInput(error)) {
        this.logger.warn("process input failed", { err: error });
      }
    });
    child.stdin?.end(input);
  }

  private followed(
    child: ChildProcess,
    onOutput: (piece: OutputPiece) => void,
  ): Promise<ProcessExit> {
    const following = { on: true };
    const deliver = (piece: OutputPiece): void => {
      if (following.on) {
        onOutput(piece);
      }
    };
    this.follow({ stream: child.stdout, name: "out" }, deliver);
    this.follow({ stream: child.stderr, name: "err" }, deliver);
    return new Promise<ProcessExit>((resolve) => {
      let exit: ProcessExit | null = null;
      const end = (): void => {
        if (exit !== null && following.on) {
          following.on = false;
          resolve(exit);
        }
      };
      child.once("error", (error) => {
        exit = { code: null, signal: null, error: error.message };
        end();
      });
      child.once("exit", (code, signal) => {
        exit = { code, signal, error: null };
        setTimeout(end, DRAIN_MS).unref();
      });
      child.once("close", end);
    });
  }

  private launch(input: SpawnInput, stdio: StdioOptions): ChildProcess {
    return spawn(input.command, input.args, {
      cwd: input.cwd,
      env: input.env,
      detached: true,
      stdio,
    });
  }

  private readOutput(
    stream: Readable | null,
    maxBytes: number,
  ): Promise<string> {
    if (stream === null) {
      return Promise.resolve("");
    }
    const chunks: Buffer[] = [];
    let kept = 0;
    stream.on("data", (chunk: Buffer) => {
      if (kept < maxBytes) {
        const piece = chunk.subarray(0, maxBytes - kept);
        chunks.push(piece);
        kept += piece.length;
      }
    });
    return new Promise((resolve) => {
      stream.once("close", () => {
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
    });
  }

  private capture(
    stream: Readable | null,
    maxBytes: number,
  ): Promise<{ bytes: Uint8Array; truncated: boolean }> {
    if (stream === null) {
      return Promise.resolve({ bytes: new Uint8Array(), truncated: false });
    }
    const chunks: Buffer[] = [];
    let kept = 0;
    let truncated = false;
    stream.on("data", (chunk: Buffer) => {
      const piece = chunk.subarray(0, Math.max(0, maxBytes - kept));
      truncated ||= piece.length < chunk.length;
      chunks.push(piece);
      kept += piece.length;
    });
    return new Promise((resolve) => {
      stream.once("close", () => {
        resolve({ bytes: new Uint8Array(Buffer.concat(chunks)), truncated });
      });
    });
  }

  private follow(
    { stream, name }: { stream: Readable | null; name: OutputPiece["stream"] },
    deliver: (piece: OutputPiece) => void,
  ): void {
    stream?.on("data", (chunk: Buffer) => {
      deliver({ stream: name, bytes: chunk });
    });
  }

  private exitOf(child: ChildProcess): Promise<ProcessExit> {
    return new Promise<ProcessExit>((resolve) => {
      child.once("error", (error) => {
        resolve({ code: null, signal: null, error: error.message });
      });
      child.once("exit", (code, signal) => {
        resolve({ code, signal, error: null });
      });
    });
  }

  private started(
    child: ChildProcess,
    exited: Promise<ProcessExit> = this.exitOf(child),
  ): Promise<SpawnedProcess> {
    return new Promise((resolve, reject) => {
      child.once("spawn", () => {
        const { pid } = child;
        if (pid === undefined) {
          reject(new Error("the process started without a pid"));
          return;
        }
        resolve({ pid, exited });
      });
      child.once("error", reject);
    });
  }
}
