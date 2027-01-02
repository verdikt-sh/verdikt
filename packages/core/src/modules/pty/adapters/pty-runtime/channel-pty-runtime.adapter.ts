import { randomUUID } from "node:crypto";

import {
  type MessagePortEnd,
  onMessagePortClose,
  onPortMessage,
  postMessagePortMessage,
} from "@repo/core/libs/process/message-port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import type { PtyProcessLinkPort } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import {
  type HostToPtyProcess,
  type PtyProcessToHost,
  ptyProcessToHostSchema,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";
import type {
  PtyRuntimePort,
  PtyRuntimeSpawnInput,
  PtyStatusReport,
  PtyTyping,
  PtyTypingOutcome,
  SpawnedPty,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";

export const PTY_PROCESS_WAIT_MS = 10_000;

export const PTY_PROCESS_SILENCE_MS = 6000;

export const FREEZE_WAIT_MS = 250;

const PTY_WATCH_CLOCK_TOLERANCE_MS = 1000;

export const PTY_PROCESS_GONE = "the pty process is gone";

export interface ChannelPtyRuntimeOptions {
  waitMs?: number;
  silenceMs?: number;
  freezeWaitMs?: number;
}

type PtyAnswer = Extract<PtyProcessToHost, { requestId: string }>;

type AnswerReading<T> =
  | { kind: "answered"; value: T }
  | { kind: "failed"; error: Error }
  | { kind: "mismatched" };

const MISMATCHED = { kind: "mismatched" } as const;

interface AwaitedAnswer<T> {
  requestId: string;
  request: HostToPtyProcess["type"];
  read: (answer: PtyAnswer) => AnswerReading<T>;
}

interface PendingAnswer {
  settle(answer: PtyAnswer): void;
  reject(error: Error): void;
}

interface RunningPty {
  finish: (exit: ProcessExit) => void;
  portClosed: () => void;
  statusReported: ((report: PtyStatusReport) => void) | null;
  lastScreen: ((screen: string) => void) | null;
  frozen: PromiseWithResolvers<void>;
  attachId: string | null;
}

interface PtyProcessLink {
  channel: MessagePortEnd;
  pending: Map<string, PendingAnswer>;
  running: Map<string, RunningPty>;
  closed: boolean;
  silentSince: number;
  warned: boolean;
  watch: NodeJS.Timeout | null;
}

function spawnAnswer(answer: PtyAnswer): AnswerReading<number> {
  if (answer.type === "spawned") {
    return { kind: "answered", value: answer.pid };
  }
  if (answer.type === "spawn-failed") {
    return { kind: "failed", error: new Error(answer.error) };
  }
  return MISMATCHED;
}

function typingAnswer(answer: PtyAnswer): AnswerReading<PtyTypingOutcome> {
  return answer.type === "typed"
    ? { kind: "answered", value: answer.outcome }
    : MISMATCHED;
}

function handOverAnswer(answer: PtyAnswer): AnswerReading<boolean> {
  return answer.type === "handed-over"
    ? { kind: "answered", value: answer.handed }
    : MISMATCHED;
}

export class ChannelPtyRuntimeAdapter
  implements PtyRuntimePort, PtyProcessLinkPort
{
  private link: PtyProcessLink | null = null;
  private readonly waiting = new Set<(link: PtyProcessLink) => void>();
  private readonly waitMs: number;
  private readonly silenceMs: number;
  private readonly freezeWaitMs: number;

  public constructor(
    private readonly logger: Pick<LoggerPort, "info" | "warn">,
    {
      waitMs = PTY_PROCESS_WAIT_MS,
      silenceMs = PTY_PROCESS_SILENCE_MS,
      freezeWaitMs = FREEZE_WAIT_MS,
    }: ChannelPtyRuntimeOptions = {},
  ) {
    this.waitMs = waitMs;
    this.silenceMs = silenceMs;
    this.freezeWaitMs = freezeWaitMs;
  }

  public connect(channel: MessagePortEnd): void {
    if (this.link !== null) {
      this.end(this.link);
    }
    const link: PtyProcessLink = {
      channel,
      pending: new Map(),
      running: new Map(),
      closed: false,
      silentSince: Date.now(),
      warned: false,
      watch: null,
    };
    onPortMessage(channel, (data) => {
      const message = ptyProcessToHostSchema.safeParse(data);
      if (message.success) {
        this.receive(link, message.data);
      } else {
        this.logger.warn("pty process message refused", { kind: typeof data });
      }
    });
    onMessagePortClose(channel, () => {
      this.end(link);
    });
    channel.start();
    this.link = link;
    this.watchBeats(link);
    this.logger.info("pty process connected");
    for (const wake of this.waiting) {
      wake(link);
    }
    this.waiting.clear();
  }

  public async spawn(input: PtyRuntimeSpawnInput): Promise<SpawnedPty> {
    const link = this.link ?? (await this.nextLink());
    const {
      terminalId,
      terminalPort,
      onPortClosed,
      onStatusReport,
      onLastScreen,
      ...spawn
    } = input;
    const requestId = randomUUID();
    const exited = Promise.withResolvers<ProcessExit>();
    const running: RunningPty = {
      finish: exited.resolve,
      portClosed: onPortClosed,
      statusReported: onStatusReport ?? null,
      lastScreen: onLastScreen ?? null,
      frozen: Promise.withResolvers<void>(),
      attachId: null,
    };
    link.running.set(terminalId, running);
    const answered = this.awaitAnswer(link, {
      requestId,
      request: "spawn",
      read: spawnAnswer,
    });
    const request: HostToPtyProcess = {
      type: "spawn",
      requestId,
      terminalId,
      withPort: terminalPort !== null,
      spawn: {
        ...spawn,
        statusReports: onStatusReport !== undefined,
        lastScreen: onLastScreen !== undefined,
      },
    };
    postMessagePortMessage(
      link.channel,
      request,
      terminalPort === null ? [] : [terminalPort],
    );
    try {
      const pid = await answered;
      return {
        pid,
        exited: exited.promise,
        beforeStop: () => this.freeze(link, terminalId),
        handOverScreen: () => this.handOver(link, terminalId),
        resize: (size) => {
          this.send(link, { type: "resize", terminalId, size });
        },
        attach: (port) => {
          if (link.closed) {
            port.close();
            return;
          }
          const attach: HostToPtyProcess = {
            type: "attach",
            terminalId,
            attachId: randomUUID(),
          };
          running.attachId = attach.attachId;
          postMessagePortMessage(link.channel, attach, [port]);
        },
        dispose: () => {
          this.send(link, { type: "dispose", terminalId });
        },
        type: (typing) => this.type(link, { terminalId, typing }),
      };
    } catch (error) {
      link.running.delete(terminalId);
      throw error;
    }
  }

  private async freeze(
    link: PtyProcessLink,
    terminalId: string,
  ): Promise<void> {
    const running = link.running.get(terminalId);
    if (link.closed || running === undefined) {
      return;
    }
    const timer = setTimeout(running.frozen.resolve, this.freezeWaitMs);
    this.send(link, { type: "freeze", terminalId });
    await running.frozen.promise;
    clearTimeout(timer);
  }

  private handOver(link: PtyProcessLink, terminalId: string): Promise<boolean> {
    if (link.closed) {
      return Promise.resolve(false);
    }
    const requestId = randomUUID();
    const answered = this.awaitAnswer(link, {
      requestId,
      request: "hand-over",
      read: handOverAnswer,
    });
    this.send(link, { type: "hand-over", requestId, terminalId });
    return answered;
  }

  private type(
    link: PtyProcessLink,
    { terminalId, typing }: { terminalId: string; typing: PtyTyping },
  ): Promise<PtyTypingOutcome> {
    if (link.closed) {
      return Promise.resolve("gone");
    }
    const requestId = randomUUID();
    const answered = this.awaitAnswer(link, {
      requestId,
      request: "type",
      read: typingAnswer,
    });
    this.send(link, { type: "type", requestId, terminalId, typing });
    return answered;
  }

  private awaitAnswer<T>(
    link: PtyProcessLink,
    { requestId, request, read }: AwaitedAnswer<T>,
  ): Promise<T> {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    const timer = setTimeout(() => {
      link.pending.delete(requestId);
      reject(
        new Error(
          `the pty process did not answer within ${String(this.waitMs)} ms`,
        ),
      );
    }, this.waitMs);
    timer.unref();
    link.pending.set(requestId, {
      settle: (answer) => {
        clearTimeout(timer);
        const reading = read(answer);
        if (reading.kind === "answered") {
          resolve(reading.value);
          return;
        }
        if (reading.kind === "failed") {
          reject(reading.error);
          return;
        }
        this.logger.warn(
          "the pty process answered a request with the wrong type",
          { request, type: answer.type },
        );
        reject(
          new Error(
            `the pty process answered a ${request} request with ${answer.type}`,
          ),
        );
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    return promise;
  }

  private end(link: PtyProcessLink): void {
    if (link.closed) {
      return;
    }
    link.closed = true;
    if (link.watch !== null) {
      clearTimeout(link.watch);
      link.watch = null;
    }
    if (this.link === link) {
      this.link = null;
    }
    link.channel.close();
    for (const pending of link.pending.values()) {
      pending.reject(new Error(PTY_PROCESS_GONE));
    }
    link.pending.clear();
    const running = [...link.running.values()];
    link.running.clear();
    for (const { finish, frozen } of running) {
      frozen.resolve();
      finish({ code: null, signal: null, error: PTY_PROCESS_GONE });
    }
    this.logger.warn("the pty process channel closed", {
      running: running.length,
    });
  }

  private send(link: PtyProcessLink, message: HostToPtyProcess): void {
    if (!link.closed) {
      postMessagePortMessage(link.channel, message);
    }
  }

  private watchBeats(link: PtyProcessLink): void {
    const due = Date.now() + this.silenceMs;
    const watch = setTimeout(() => {
      link.watch = null;
      setImmediate(() => {
        this.warnIfSilent(link, due);
      });
    }, this.silenceMs);
    watch.unref();
    link.watch = watch;
  }

  private warnIfSilent(link: PtyProcessLink, due: number): void {
    if (link.closed || link.watch !== null) {
      return;
    }
    const now = Date.now();
    if (Math.abs(now - due) > PTY_WATCH_CLOCK_TOLERANCE_MS) {
      link.silentSince = now;
      this.watchBeats(link);
      return;
    }
    link.warned = true;
    this.logger.warn("pty process unresponsive", {
      silentMs: now - link.silentSince,
      running: link.running.size,
    });
  }

  private beat(link: PtyProcessLink): void {
    if (link.closed) {
      return;
    }
    const now = Date.now();
    if (link.warned) {
      link.warned = false;
      this.logger.info("pty process responsive again", {
        silentMs: now - link.silentSince,
      });
    }
    link.silentSince = now;
    if (link.watch !== null) {
      clearTimeout(link.watch);
    }
    this.watchBeats(link);
  }

  private receive(link: PtyProcessLink, message: PtyProcessToHost): void {
    if (message.type === "beat") {
      this.beat(link);
      return;
    }
    if (message.type === "exited") {
      const running = link.running.get(message.terminalId);
      running?.frozen.resolve();
      running?.finish(message.exit);
      link.running.delete(message.terminalId);
      return;
    }
    if (message.type === "frozen") {
      link.running.get(message.terminalId)?.frozen.resolve();
      return;
    }
    if (message.type === "status-report") {
      link.running.get(message.terminalId)?.statusReported?.(message.report);
      return;
    }
    if (message.type === "last-screen") {
      link.running.get(message.terminalId)?.lastScreen?.(message.screen);
      return;
    }
    if (message.type === "port-closed") {
      const running = link.running.get(message.terminalId) ?? null;
      if (running !== null && running.attachId === message.attachId) {
        running.portClosed();
      }
      return;
    }
    const pending = link.pending.get(message.requestId) ?? null;
    if (pending === null) {
      this.logger.warn("the pty process answered a request no one waits for", {
        type: message.type,
      });
      return;
    }
    link.pending.delete(message.requestId);
    pending.settle(message);
  }

  private nextLink(): Promise<PtyProcessLink> {
    const { promise, resolve, reject } =
      Promise.withResolvers<PtyProcessLink>();
    const wake = (link: PtyProcessLink): void => {
      clearTimeout(timer);
      resolve(link);
    };
    const timer = setTimeout(() => {
      this.waiting.delete(wake);
      reject(
        new Error(`no pty process connected within ${String(this.waitMs)} ms`),
      );
    }, this.waitMs);
    timer.unref();
    this.waiting.add(wake);
    return promise;
  }
}
