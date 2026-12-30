import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { CappedOutput } from "@repo/core/libs/process/capped-output";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
  type ToolCallStep,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import {
  notRun,
  TOOL_ASKER_ENDED,
  TOOL_CALLED_OFF,
  TOOL_CHANGED,
  ToolEndingDomainService,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import {
  TOOL_PRINTED_MOST_BYTES,
  type ToolPrinted,
  ToolResultDomainService,
} from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import type {
  ToolCallEnd,
  ToolCaller,
  ToolFlowCaller,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import {
  ToolCallNotFoundException,
  ToolNotFoundException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import {
  type LiveToolCall,
  ToolCallWatchService,
} from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import {
  type PlacedTool,
  ToolCatalogService,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolConversationService } from "@repo/core/modules/tool/services/tool-conversation/tool-conversation.service";
import {
  type OpeningCall,
  type OpenToolInput,
  type ToolLaunch,
  ToolOpeningService,
} from "@repo/core/modules/tool/services/tool-opening/tool-opening.service";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";

export interface RunToolInput extends OpenToolInput {
  trusts: boolean;
}

export interface ToolCallsOwner {
  kind: "task" | "run" | "step" | "session";
  id: string;
}

export type ToolCallsStep = Pick<
  ToolFlowCaller,
  "runId" | "stepSeq" | "attempt"
>;

interface OpeningTurn {
  caller: ToolCaller;
  refusal: string | null;
}

const KEPT_CALLS = 100;
const CHANGED = "changed";
const BROKEN = "Verdikt could not run it: see the app's log for the reason.";
const CLOSED = "It did not run: Verdikt was closed first.";

const REFUSALS: Readonly<Record<ToolCallsOwner["kind"], string>> = {
  task: TOOL_CALLED_OFF,
  run: TOOL_CALLED_OFF,
  ...TOOL_ASKER_ENDED,
};

export function ownerOfStep({
  runId,
  stepSeq,
  attempt,
}: ToolCallsStep): ToolCallsOwner {
  return { kind: "step", id: [runId, stepSeq, attempt].join("/") };
}

function ownersOf(caller: ToolCaller): ToolCallsOwner[] {
  if (caller.kind === "person") {
    return [];
  }
  return [
    { kind: "task", id: caller.taskId },
    ...(caller.kind === "agent"
      ? [{ kind: "session" as const, id: caller.sessionId }]
      : [{ kind: "run" as const, id: caller.runId }, ownerOfStep(caller)]),
  ];
}

function isOwnedBy(caller: ToolCaller, { kind, id }: ToolCallsOwner): boolean {
  return ownersOf(caller).some(
    (owner) => owner.kind === kind && owner.id === id,
  );
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

@Injectable()
export class ToolCallService implements OnModuleInit, OnModuleDestroy {
  private readonly turns = new KeyedQueue();
  private readonly logger: LoggerPort;
  private readonly opening = new Set<OpeningTurn>();
  private quitting = false;

  public constructor(
    @Inject(TOOL_CALL_REPOSITORY)
    private readonly calls: ToolCallRepositoryPort,
    private readonly catalog: ToolCatalogService,
    private readonly standings: ToolStandingService,
    private readonly trust: ToolTrustService,
    private readonly watch: ToolCallWatchService,
    private readonly processes: ToolProcessService,
    private readonly secrets: FlowSecretService,
    private readonly openings: ToolOpeningService,
    private readonly conversations: ToolConversationService,
    private readonly endings: ToolEndingDomainService,
    private readonly results: ToolResultDomainService,
    private readonly clock: ClockService,
    private readonly tasks: ToolTaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "tool" });
  }

  public async onModuleInit(): Promise<void> {
    try {
      const left = await this.calls.findUnfinished();
      for (const call of left) {
        call.interrupt({ log: call.log, at: this.clock.now() });
      }
      await this.calls.save(left);
    } catch (error) {
      this.logger.error(
        "the calls a stopped host left unfinished could not be marked",
        { err: error },
      );
    }
  }

  public async onModuleDestroy(): Promise<void> {
    this.quitting = true;
    await Promise.all(
      this.watch.unfinished().map(async (live) => {
        live.stop.abort();
        const { call } = live;
        const [log, at] = [this.watch.closeLog(live), this.clock.now()];
        if (!live.mayHaveStarted && call.caller.kind !== "person") {
          call.end({ ...notRun("refused", CLOSED), log, at });
        } else {
          call.interrupt({ log, at });
        }
        await this.kept(live);
      }),
    );
  }

  public async run(input: RunToolInput): Promise<RunToolResponseDto> {
    const opening: OpeningTurn = { caller: input.caller, refusal: null };
    this.opening.add(opening);
    try {
      return await this.opened(input, opening);
    } finally {
      this.opening.delete(opening);
    }
  }

  private async opened(
    input: RunToolInput,
    opening: OpeningTurn,
  ): Promise<RunToolResponseDto> {
    const placed = await this.catalog.toRun(input);
    if (placed === null) {
      throw new ToolNotFoundException("no tool has this name", {
        metadata: { name: input.name },
      });
    }
    if (this.standings.sinceShown(placed, input.shown) === "changed") {
      return { kind: "changed" };
    }
    if (input.trusts) {
      await this.trust.approve(placed);
      await this.conversations.hold(input, placed);
    }
    await this.openings.secretsOf(placed, input.caller);
    const at = this.clock.now();
    const call = ToolCallAggregate.open({
      id: uuidV7(at),
      root: placed.root,
      tool: input.name,
      fingerprint: placed.tool.fingerprint,
      orgId: await this.tasks.orgOfCaller(input.caller),
      caller: input.caller,
      runsIn: placed.runsIn,
      given: this.openings.kept(input),
      at,
    });
    await this.calls.open(call, KEPT_CALLS);
    const live = this.watch.open(call);
    if (this.quitting) {
      call.interrupt({ log: call.log, at });
      await this.kept(live);
      return { kind: "started", callId: call.id };
    }
    if (opening.refusal !== null) {
      await this.calledOff(live, opening.refusal);
    } else {
      void this.inTurn({ live, input });
    }
    return { kind: "started", callId: call.id };
  }

  public async stepBegan(step: ToolCallStep): Promise<boolean> {
    return (await this.calls.findOfStep(step)).some((call) =>
      call.mayHaveRun(),
    );
  }

  public async stop(callId: string): Promise<void> {
    const live = this.watch.find(callId);
    if (live === null) {
      if ((await this.calls.getById(callId)) === null) {
        throw new ToolCallNotFoundException("this call of a tool is not kept", {
          metadata: { callId },
        });
      }
      return;
    }
    await this.halted(live);
  }

  public async stopAllOf(owner: ToolCallsOwner): Promise<boolean> {
    const isSession = owner.kind === "session";
    const refusal = REFUSALS[owner.kind];
    for (const opening of this.opening) {
      if (isOwnedBy(opening.caller, owner)) {
        opening.refusal ??= refusal;
      }
    }
    const gone = await Promise.all(
      this.watch
        .unfinished()
        .filter(
          ({ call }) =>
            isOwnedBy(call.caller, owner) &&
            !(isSession && call.startedAt !== null),
        )
        .map((live) => this.calledOff(live, refusal)),
    );
    return gone.every(Boolean);
  }

  private calledOff(live: LiveToolCall, refusal: string): Promise<boolean> {
    live.refusal = live.call.startedAt === null ? refusal : null;
    return this.halted(live);
  }

  private async halted(live: LiveToolCall): Promise<boolean> {
    live.stop.abort();
    if (!live.hasTurn) {
      await this.finish(live, this.openings.stopped(live));
      return true;
    }
    if (!(await this.processes.stop(live.call.id))) {
      return false;
    }
    await live.done.promise;
    return true;
  }

  private inTurn(asked: OpeningCall): Promise<void> {
    const { caller, name } = asked.input;
    return caller.kind === "person"
      ? this.played(asked)
      : this.turns.run(JSON.stringify([caller.taskId, name]), () =>
          this.played(asked),
        );
  }

  private async played(asked: OpeningCall): Promise<void> {
    const { live, input } = asked;
    if (live.call.endedAt !== null) {
      return;
    }
    live.hasTurn = true;
    try {
      await this.finish(live, await this.outcomeOf(asked));
    } catch (error) {
      this.logger.error("a tool could not be run", {
        tool: input.name,
        err: error,
      });
      await this.processes.stop(live.call.id);
      await this.finish(live, notRun("not-started", BROKEN));
    }
  }

  private async outcomeOf(asked: OpeningCall): Promise<ToolCallEnd> {
    for (;;) {
      const opened = await this.openings.open(asked);
      if ("end" in opened) {
        return opened.end;
      }
      const end = await this.launched(asked, opened.launch);
      if (end !== CHANGED) {
        return end;
      }
      if (asked.input.caller.kind === "person") {
        return notRun("refused", TOOL_CHANGED);
      }
    }
  }

  private async launched(
    { live, input }: OpeningCall,
    { placed, args, env }: ToolLaunch,
  ): Promise<ToolCallEnd | typeof CHANGED> {
    const { tool } = placed;
    const command = this.processes.commandOf(placed);
    const printed = new CappedOutput(TOOL_PRINTED_MOST_BYTES);
    const outcome = await this.processes.run({
      callId: live.call.id,
      command: { ...command, args: [...command.args, ...args] },
      cwd: placed.runsIn,
      env,
      timeoutMs: tool.header.timeoutMs,
      signal: live.stop.signal,
      standing: () => this.standings.sinceChecked(placed, input),
      onStarting: () => {
        live.mayHaveStarted = true;
      },
      onStarted: async () => {
        live.call.start({
          fingerprint: tool.fingerprint,
          at: this.clock.now(),
        });
        await this.calls.save(live.call);
        this.watch.changed(live);
      },
      onOutput: (piece) => {
        if (piece.stream === "out") {
          printed.take(piece.bytes);
        } else {
          this.watch.take(live, piece);
        }
      },
    });
    if (outcome.kind === "changed") {
      return CHANGED;
    }
    if (outcome.kind === "not-started") {
      return this.isStopped(live)
        ? this.openings.stopped(live)
        : notRun("not-started", this.endings.notStarted(outcome.error));
    }
    return this.endOf(live, { placed, outcome, printed: this.safe(printed) });
  }

  private endOf(
    live: LiveToolCall,
    {
      placed: { tool },
      outcome,
      printed,
    }: {
      placed: PlacedTool;
      outcome: {
        code: number | null;
        signal: string | null;
        timedOut: boolean;
      };
      printed: ToolPrinted;
    },
  ): ToolCallEnd {
    const { code, signal, timedOut } = outcome;
    const result =
      code === 0 && signal === null
        ? this.results.read({
            printed,
            declared: tool.header.outputs,
            mask: (text) => this.secrets.maskText(text),
          })
        : null;
    if ((result?.outputs ?? null) === null) {
      this.watch.take(live, { stream: "out", bytes: bytesOf(printed.text) });
    }
    const { ending, failure } = this.endings.endOf({
      stopped: this.isStopped(live),
      timedOut,
      timeoutMs: tool.header.timeoutMs,
      code,
      signal,
      lines: this.watch.closeLog(live).lines,
      runner: tool.runner,
    });
    const problem = failure ?? result?.problem ?? null;
    return {
      ending,
      exitCode: code,
      failure: problem,
      outputs: problem === null ? (result?.outputs ?? null) : null,
    };
  }

  private safe(printed: CappedOutput): ToolPrinted {
    const { text, isCut } = printed.read();
    return isCut
      ? { text: text.slice(0, this.secrets.logCutAt(text)), isCut }
      : { text, isCut };
  }

  private isStopped({ stop }: LiveToolCall): boolean {
    return stop.signal.aborted;
  }

  private async finish(live: LiveToolCall, ended: ToolCallEnd): Promise<void> {
    const end = await this.openings.endOf(live, ended);
    if (live.call.endedAt !== null) {
      return;
    }
    live.call.end({
      ...end,
      failure: end.failure === null ? null : this.secrets.maskText(end.failure),
      log: this.watch.closeLog(live),
      at: this.clock.now(),
    });
    await this.kept(live);
  }

  private async kept(live: LiveToolCall): Promise<void> {
    let isSaved = false;
    try {
      await this.calls.save(live.call);
      isSaved = true;
    } catch (error) {
      this.logger.error("the end of a tool call could not be kept", {
        callId: live.call.id,
        err: error,
      });
    }
    this.watch.ended(live, { isSaved });
  }
}
