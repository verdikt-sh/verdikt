import { Inject, Injectable } from "@nestjs/common";
import type { MessagePortEnd } from "@repo/core/libs/process/message-port";
import { terminalEnvironment } from "@repo/core/libs/process/terminal-environment";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { ProcessOwner } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import {
  type ManagedProcess,
  ProcessService,
  type ReapOutcome,
} from "@repo/core/modules/process/process.service";
import {
  PTY_PROCESS_LINK,
  type PtyProcessLinkPort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import {
  PTY_RUNTIME_PORT,
  type PtyRuntimePort,
  type PtyStatusReport,
  type PtyTyping,
  type PtyTypingOutcome,
  type SpawnedPty,
  type TerminalPort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import type { PtySize } from "@repo/core/modules/pty/adapters/pty/pty.port";

export interface StartPtyInput {
  owner: ProcessOwner;
  terminalId: string;
  command: string;
  args: string[];
  cwd: string;
  size: PtySize;
  terminalPort: TerminalPort | null;
  onPortClosed: () => void;
  env?: Record<string, string>;
  onStatusReport?: ((report: PtyStatusReport) => void) | undefined;
  onLastScreen?: ((screen: string) => void) | undefined;
}

export interface ManagedPty extends ManagedProcess {
  resize(size: PtySize): void;
  attach(terminalPort: TerminalPort): void;
  dispose(): void;
  handOverScreen(): Promise<boolean>;
  type(typing: PtyTyping): Promise<PtyTypingOutcome>;
}

@Injectable()
export class PtyService {
  public constructor(
    private readonly processes: ProcessService,
    private readonly config: CoreConfigService,
    @Inject(PTY_RUNTIME_PORT) private readonly runtime: PtyRuntimePort,
    @Inject(PTY_PROCESS_LINK) private readonly link: PtyProcessLinkPort,
  ) {}

  public start(input: StartPtyInput): Promise<ManagedPty> {
    let spawned: SpawnedPty | null = null;
    const beforeStop = async (): Promise<void> => {
      await spawned?.beforeStop();
    };
    return this.processes.startThrough(
      { ...input, beforeStop, runsInPty: true },
      async (env) => {
        spawned = await this.runtime.spawn({
          terminalId: input.terminalId,
          terminalPort: input.terminalPort,
          onPortClosed: input.onPortClosed,
          onStatusReport: input.onStatusReport,
          onLastScreen: input.onLastScreen,
          command: input.command,
          args: input.args,
          cwd: input.cwd,
          env: terminalEnvironment(env, this.config.getAppVersion()),
          size: input.size,
        });
        return spawned;
      },
    );
  }

  public async stop(pty: ManagedPty): Promise<ReapOutcome> {
    try {
      return await this.processes.reap(pty.id);
    } finally {
      pty.dispose();
    }
  }

  public connectPtyProcess(channel: MessagePortEnd): void {
    this.link.connect(channel);
  }
}
