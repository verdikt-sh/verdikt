import { escapeTail } from "@repo/core/libs/process/escape-tail";
import {
  FlowControl,
  type FlowStep,
} from "@repo/core/libs/process/flow-control";
import {
  isMessagePortEnd,
  type MessagePortEnd,
  onMessagePortClose,
  onPortMessage,
  postMessagePortMessage,
} from "@repo/core/libs/process/message-port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  type HostToPtyProcess,
  hostToPtyProcessSchema,
  PTY_PROCESS_BEAT_MS,
  type PtyProcessToHost,
  type PtySpawnRequest,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";
import type {
  PtyRuntimeSpawnInput,
  SpawnedPty,
  TerminalPort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import type { PtyScreenPort } from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import type {
  PtyPort,
  PtySize,
} from "@repo/core/modules/pty/adapters/pty/pty.port";
import {
  isAcceptedInput,
  isAcknowledgement,
  isVisibility,
} from "@repo/core/modules/pty/pty.config";
import {
  ptyAnswered,
  screenHandedOver,
} from "@repo/core/modules/pty/services/pty-runner/pty-answer.service";
import { exitFrameOf } from "@repo/core/modules/pty/services/pty-runner/pty-exit-frame.service";
import {
  describeError,
  GuardedPty,
} from "@repo/core/modules/pty/services/pty-runner/pty-guarded.service";
import { PtyLastScreen } from "@repo/core/modules/pty/services/pty-runner/pty-last-screen.service";
import type {
  PageOutput,
  ServedChannel,
  ServedPty,
} from "@repo/core/modules/pty/services/pty-runner/pty-runner.types";
import {
  type HeldOutput,
  PtySnapshot,
} from "@repo/core/modules/pty/services/pty-runner/pty-snapshot.service";
import { PtyStatusFollower } from "@repo/core/modules/pty/services/pty-runner/pty-status-report.service";
import { PtyTypist } from "@repo/core/modules/pty/services/pty-runner/pty-typing.service";

function post({ port }: PageOutput, frame: unknown): void {
  if (port !== null) {
    postMessagePortMessage(port, frame);
  }
}

export class PtyRunnerService {
  private readonly flows = new FlowControl<PageOutput>();

  public constructor(
    private readonly ptys: PtyPort,
    private readonly screens: PtyScreenPort,
    private readonly logger: Pick<LoggerPort, "warn">,
    private readonly options: { beatMs?: number } = {},
  ) {}

  public run(input: PtyRuntimeSpawnInput): SpawnedPty {
    return this.start(input, () => {});
  }

  private start(
    input: PtyRuntimeSpawnInput,
    onReleased: () => void,
  ): SpawnedPty {
    const {
      terminalId,
      terminalPort,
      onPortClosed,
      onStatusReport,
      onLastScreen,
      ...spawn
    } = input;
    const pty = this.ptys.spawn(spawn);
    const followStatus =
      onStatusReport && new PtyStatusFollower(pty, onStatusReport);
    const screen = this.screens.open(spawn.size);
    const output: PageOutput = {
      terminalId,
      onPortClosed,
      onReleased,
      refused: 0,
      port: terminalPort,
      pty,
      guarded: new GuardedPty(pty, { terminalId, logger: this.logger }),
      typist: new PtyTypist(pty),
      screen,
      exit: null,
      portOpen: terminalPort !== null,
      disposed: false,
      released: false,
      unparsed: 0,
      tail: "",
      snapshot: new PtySnapshot(screen),
      last: onLastScreen ? new PtyLastScreen(screen, onLastScreen) : null,
      frozen: false,
      wasStopped: false,
    };
    this.flows.open(output);
    if (terminalPort === null) {
      this.apply(this.flows.portClosed(output));
    } else {
      this.connect(output, terminalPort);
    }
    const takesInput = (): boolean =>
      output.exit === null && !output.disposed && !output.frozen;
    pty.onData((text) => {
      output.typist.follow(text);
      followStatus?.follow(text);
      this.receive(output, text);
    });
    const exited = pty.exited.then(async (exit) => {
      output.exit = exitFrameOf(exit, output);
      if (output.snapshot.running) {
        output.snapshot.holdExit();
      } else {
        this.apply(this.flows.finish(output));
        output.last?.capture();
      }
      this.settle(output);
      await output.last?.handedOver;
      return exit;
    });
    return {
      pid: pty.pid,
      exited,
      beforeStop: () => this.freeze(output),
      handOverScreen: () =>
        screenHandedOver(output, () => this.flows.isPaused(output)),
      resize: (size) => {
        this.resize(output, size);
      },
      attach: (port) => {
        this.attach(output, port);
      },
      dispose: () => {
        pty.dispose();
        output.disposed = true;
        this.settle(output);
      },
      type: async (typing) =>
        takesInput() ? output.typist.type(typing, takesInput) : "gone",
    };
  }

  public serve(channel: MessagePortEnd): Promise<void> {
    const running = new Map<string, ServedPty>();
    const reply = (message: PtyProcessToHost): void => {
      postMessagePortMessage(channel, message);
    };
    const closed = Promise.withResolvers<void>();
    onPortMessage(channel, (data, ports) => {
      const { success, data: request } = hostToPtyProcessSchema.safeParse(data);
      if (!success) {
        this.logger.warn("pty process message refused", { kind: typeof data });
        return;
      }
      this.answer({ running, reply }, { request, ports });
    });
    const beat = setInterval(() => {
      reply({ type: "beat" });
    }, this.options.beatMs ?? PTY_PROCESS_BEAT_MS);
    beat.unref();
    onMessagePortClose(channel, () => {
      clearInterval(beat);
      closed.resolve();
    });
    channel.start();
    return closed.promise;
  }

  private answer(
    { running, reply }: ServedChannel,
    { request, ports }: { request: HostToPtyProcess; ports: unknown[] },
  ): void {
    const served = running.get(request.terminalId) ?? null;
    const spawned = served?.spawned ?? null;
    if (request.type === "spawn") {
      this.spawnFor({ running, reply }, { request, ports });
    } else if (request.type === "attach") {
      this.attachFor(served, { attachId: request.attachId, ports });
    } else if (request.type === "type" || request.type === "hand-over") {
      void ptyAnswered(request, { spawned, logger: this.logger }).then(reply);
    } else if (request.type === "resize") {
      spawned?.resize(request.size);
    } else if (request.type === "dispose") {
      spawned?.dispose();
    } else if (spawned !== null) {
      void spawned.beforeStop().then(() => {
        reply({ type: "frozen", terminalId: request.terminalId });
      });
    }
  }

  private connect(output: PageOutput, port: TerminalPort): void {
    output.port = port;
    output.portOpen = true;
    onPortMessage(port, (frame) => {
      if (output.port === port) {
        this.receiveFrame(output, frame);
      }
    });
    onMessagePortClose(port, () => {
      if (output.port === port) {
        this.portClosed(output);
      }
    });
    port.start();
  }

  private receiveFrame(output: PageOutput, frame: unknown): void {
    if (isAcceptedInput(frame)) {
      if (!output.frozen) {
        output.typist.followPage(frame);
        output.guarded.write(frame);
      }
      return;
    }
    if (isAcknowledgement(frame)) {
      this.apply(this.flows.acknowledge(output, frame));
      return;
    }
    if (isVisibility(frame)) {
      this.setVisible(output, frame.visible);
      return;
    }
    output.refused += 1;
    this.logger.warn("terminal frame refused", {
      terminalId: output.terminalId,
      refused: output.refused,
      kind: typeof frame,
    });
  }

  private portClosed(output: PageOutput): void {
    output.portOpen = false;
    this.resend(output, output.snapshot.drop());
    this.apply(this.flows.portClosed(output));
    if (output.exit === null) {
      output.onPortClosed();
    } else {
      this.release(output);
    }
  }

  private settle(output: PageOutput): void {
    if (
      output.exit !== null &&
      !output.portOpen &&
      output.disposed &&
      !output.snapshot.running
    ) {
      this.release(output);
    }
  }

  private release(output: PageOutput): void {
    if (!output.released) {
      output.released = true;
      (output.last ?? output.screen).dispose();
      output.onReleased();
    }
  }

  private attach(output: PageOutput, port: TerminalPort): void {
    if (output.exit !== null) {
      if (output.portOpen || output.released) {
        port.close();
      } else {
        this.showFinalScreen(output, port);
      }
      return;
    }
    const previous = output.portOpen ? output.port : null;
    output.portOpen = false;
    this.apply(this.flows.portClosed(output));
    this.resend(output, output.snapshot.drop());
    this.connect(output, port);
    previous?.close();
    this.apply(this.flows.attach(output));
    this.takeSnapshot(output);
  }

  private showFinalScreen(output: PageOutput, port: TerminalPort): void {
    output.snapshot.take(output.tail, (snapshot, held) => {
      postMessagePortMessage(port, { snapshot });
      for (const text of held.texts) {
        postMessagePortMessage(port, text);
      }
      postMessagePortMessage(port, output.exit);
      port.close();
      this.release(output);
    });
  }

  private async freeze(output: PageOutput): Promise<void> {
    const { last } = output;
    if (last === null) {
      output.wasStopped = true;
      return;
    }
    output.pty.resume();
    await last.frameEnded();
    if (output.exit === null && !output.frozen) {
      const held = output.snapshot.drop();
      this.resend(output, held);
      output.frozen = true;
      last.capture();
      output.pty.resume();
      if (held !== null) {
        this.takeSnapshot(output);
      }
    }
    await last.handedOver;
  }

  private receive(output: PageOutput, text: string): void {
    if (output.frozen) {
      return;
    }
    output.unparsed += text.length;
    if (output.snapshot.running) {
      output.snapshot.hold(text);
    } else {
      this.toScreen(output, text);
      this.apply(this.flows.enqueue(output, text));
    }
    this.apply(this.flows.screenWaiting(output, output.unparsed));
    output.last?.changed();
  }

  private toScreen(output: PageOutput, text: string): void {
    output.tail = escapeTail(`${output.tail}${text}`);
    output.screen.write(text, () => {
      output.unparsed -= text.length;
      this.apply(this.flows.screenWaiting(output, output.unparsed));
    });
  }

  private setVisible(output: PageOutput, visible: boolean): void {
    if (!visible) {
      this.resend(output, output.snapshot.drop());
      this.apply(this.flows.hide(output));
    } else if (!output.snapshot.running) {
      this.takeSnapshot(output);
    }
  }

  private resize(output: PageOutput, size: PtySize): void {
    if (!output.guarded.resize(size)) {
      return;
    }
    const held = output.snapshot.drop();
    this.resend(output, held);
    output.screen.write("", () => {
      output.screen.resize(size);
    });
    if (held !== null) {
      this.takeSnapshot(output);
    }
  }

  private takeSnapshot(output: PageOutput): void {
    this.apply(this.flows.hide(output));
    output.snapshot.take(output.tail, (snapshot, held) => {
      post(output, { snapshot });
      this.apply(this.flows.show(output));
      this.resend(output, held);
    });
  }

  private resend(output: PageOutput, held: HeldOutput | null): void {
    if (held === null) {
      return;
    }
    for (const text of held.texts) {
      this.toScreen(output, text);
      this.apply(this.flows.enqueue(output, text));
    }
    if (held.exited) {
      this.apply(this.flows.finish(output));
      output.last?.capture();
    }
  }

  private apply(steps: FlowStep<PageOutput>[]): void {
    for (const { key, chunk, producer, drained, released } of steps) {
      if (chunk !== "") {
        post(key, chunk);
      }
      if (producer === "pause" && !key.frozen) {
        key.pty.pause();
      } else if (producer === "resume") {
        key.pty.resume();
      }
      if (drained && key.exit !== null) {
        post(key, key.exit);
      }
      if (released) {
        key.port?.close();
        this.release(key);
      }
    }
  }

  private spawnFor(
    { running, reply }: ServedChannel,
    { request, ports }: { request: PtySpawnRequest; ports: unknown[] },
  ): void {
    const { requestId, terminalId } = request;
    const [sent] = ports;
    const terminalPort = isMessagePortEnd(sent) ? sent : null;
    if (request.withPort && terminalPort === null) {
      reply({
        type: "spawn-failed",
        requestId,
        error: "the spawn request carried no terminal port",
      });
      return;
    }
    let attachId: string | null = null;
    let spawned: SpawnedPty;
    const { statusReports, lastScreen, ...spawn } = request.spawn;
    try {
      spawned = this.start(
        {
          ...spawn,
          terminalId,
          terminalPort,
          onStatusReport: statusReports
            ? (report) => {
                reply({ type: "status-report", terminalId, report });
              }
            : undefined,
          onLastScreen: lastScreen
            ? (screen) => {
                reply({ type: "last-screen", terminalId, screen });
              }
            : undefined,
          onPortClosed: () => {
            reply({ type: "port-closed", terminalId, attachId });
          },
        },
        () => {
          if (running.get(terminalId)?.spawned === spawned) {
            running.delete(terminalId);
          }
        },
      );
    } catch (error) {
      terminalPort?.close();
      reply({ type: "spawn-failed", requestId, error: describeError(error) });
      return;
    }
    running.set(terminalId, {
      spawned,
      attach: (port, id) => {
        attachId = id;
        spawned.attach(port);
      },
    });
    reply({ type: "spawned", requestId, pid: spawned.pid });
    void spawned.exited.then((exit) => {
      reply({ type: "exited", terminalId, exit });
    });
  }

  private attachFor(
    served: ServedPty | null,
    { attachId, ports }: { attachId: string; ports: unknown[] },
  ): void {
    const [terminalPort] = ports;
    if (!isMessagePortEnd(terminalPort)) {
      this.logger.warn("attach request carried no terminal port");
      return;
    }
    if (served === null) {
      terminalPort.close();
    } else {
      served.attach(terminalPort, attachId);
    }
  }
}
