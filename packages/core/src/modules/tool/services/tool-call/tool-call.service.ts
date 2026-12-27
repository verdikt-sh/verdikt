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
import {
  FlowSecretService,
  type ToolSecretEnvironment,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TOOL_ASK_PORT,
  type ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import { ToolArgumentsDomainService } from "@repo/core/modules/tool/domain/services/tool-arguments/tool-arguments.domain-service";
import {
  TOOL_STOPPED,
  ToolEndingDomainService,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { ToolGateDomainService } from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import {
  TOOL_PRINTED_MOST_BYTES,
  type ToolPrinted,
  ToolResultDomainService,
} from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import type {
  KeptGiven,
  ShownTool,
  ToolCallEnd,
  ToolCaller,
  ToolGiven,
  ToolQuestion,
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
  type ToolPlaceRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";

export interface RunToolInput extends ToolPlaceRef {
  given: ToolGiven;
  shown: ShownTool | null;
  trusts: boolean;
  caller: ToolCaller;
}

interface Asked {
  live: LiveToolCall;
  input: RunToolInput;
}

interface Launch {
  placed: PlacedTool;
  args: string[];
  env: Record<string, string>;
}

type Opened = { launch: Launch } | { end: ToolCallEnd };

const KEPT_CALLS = 100;
const YES = "yes";
const REFUSED = "You chose not to run it.";
const CHANGED =
  "The tool changed just before it ran: read it again, then run it.";
const BROKEN = "Verdikt could not run it: see the app's log for the reason.";

function notRun(
  ending: ToolCallEnd["ending"],
  failure: string,
): { end: ToolCallEnd } {
  return { end: { ending, failure, exitCode: null, outputs: null } };
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

@Injectable()
export class ToolCallService implements OnModuleInit, OnModuleDestroy {
  private readonly turns = new KeyedQueue();
  private readonly logger: LoggerPort;
  private quitting = false;

  public constructor(
    @Inject(TOOL_CALL_REPOSITORY)
    private readonly calls: ToolCallRepositoryPort,
    @Inject(TOOL_ASK_PORT) private readonly asker: ToolAskPort,
    private readonly catalog: ToolCatalogService,
    private readonly standings: ToolStandingService,
    private readonly trust: ToolTrustService,
    private readonly watch: ToolCallWatchService,
    private readonly processes: ToolProcessService,
    private readonly secrets: FlowSecretService,
    private readonly values: ToolArgumentsDomainService,
    private readonly gate: ToolGateDomainService,
    private readonly endings: ToolEndingDomainService,
    private readonly results: ToolResultDomainService,
    private readonly clock: ClockService,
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
        live.call.interrupt({
          log: this.watch.closeLog(live),
          at: this.clock.now(),
        });
        await this.kept(live);
      }),
    );
  }

  public async run(input: RunToolInput): Promise<RunToolResponseDto> {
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
    }
    await this.secretsOf(placed);
    const at = this.clock.now();
    const call = ToolCallAggregate.open({
      id: uuidV7(at),
      root: placed.root,
      tool: input.name,
      fingerprint: placed.tool.fingerprint,
      caller: input.caller,
      given: this.masked(input.given),
      at,
    });
    await this.calls.open(call, KEPT_CALLS);
    const live = this.watch.open(call);
    if (this.quitting) {
      call.interrupt({ log: call.log, at });
      await this.kept(live);
      return { kind: "started", callId: call.id };
    }
    void this.inTurn({ live, input });
    return { kind: "started", callId: call.id };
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
    live.stop.abort();
    if (!live.hasTurn) {
      await this.finish(live, this.stopped().end);
      return;
    }
    await this.processes.stop(callId);
    await live.done.promise;
  }

  private inTurn(asked: Asked): Promise<void> {
    const { caller, name } = asked.input;
    return caller.kind === "person"
      ? this.played(asked)
      : this.turns.run(JSON.stringify([caller.taskId, name]), () =>
          this.played(asked),
        );
  }

  private async played(asked: Asked): Promise<void> {
    const { live, input } = asked;
    if (live.call.endedAt !== null) {
      return;
    }
    live.hasTurn = true;
    try {
      const opened = await this.opened(asked);
      await this.finish(
        live,
        "end" in opened
          ? opened.end
          : await this.launched(asked, opened.launch),
      );
    } catch (error) {
      this.logger.error("a tool could not be run", {
        tool: input.name,
        err: error,
      });
      await this.processes.stop(live.call.id);
      await this.finish(live, notRun("not-started", BROKEN).end);
    }
  }

  private async opened({ live, input }: Asked): Promise<Opened> {
    const allowed: ToolQuestion[] = [];
    for (;;) {
      const placed = await this.catalog.toRun(input);
      if (placed === null) {
        return notRun("not-started", `${input.name} does not exist.`);
      }
      if (this.standings.sinceShown(placed, input.shown) === "changed") {
        return notRun("refused", CHANGED);
      }
      const { header, problem } = placed.tool;
      if (problem !== null) {
        const where =
          problem.line === null ? "" : `Line ${String(problem.line)}: `;
        return notRun("not-started", `${where}${problem.reason}`);
      }
      const { args, problems } = this.values.argumentsOf(
        header.inputs,
        input.given,
      );
      if (problems.length > 0) {
        return notRun("not-started", problems.join("\n"));
      }
      const [{ env, ...secrets }, isTrusted] = await Promise.all([
        this.secretsOf(placed),
        this.trust.isTrusted(placed),
      ]);
      if (this.isStopped(live)) {
        return this.stopped();
      }
      const verdict = this.gate.verdictOf({
        caller: input.caller,
        isTrusted,
        secrets,
        allowed,
      });
      switch (verdict.kind) {
        case "run": {
          return { launch: { placed, args, env } };
        }
        case "refuse": {
          return notRun("refused", verdict.reason);
        }
        case "fail": {
          return notRun("not-started", verdict.reason);
        }
        case "ask": {
          const answer = await this.asked({ live, input }, verdict.question);
          if (this.isStopped(live)) {
            return this.stopped();
          }
          if (answer !== YES) {
            return notRun("refused", REFUSED);
          }
          allowed.push(verdict.question);
        }
      }
    }
  }

  private asked(
    { live, input }: Asked,
    question: ToolQuestion,
  ): ReturnType<ToolAskPort["ask"]> {
    return this.asker.ask({
      callId: live.call.id,
      tool: input.name,
      caller: input.caller,
      question,
      signal: live.stop.signal,
    });
  }

  private async launched(
    { live, input }: Asked,
    { placed, args, env }: Launch,
  ): Promise<ToolCallEnd> {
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
      return notRun("refused", CHANGED).end;
    }
    if (outcome.kind === "not-started") {
      if (this.isStopped(live)) {
        return this.stopped().end;
      }
      return notRun("not-started", this.endings.notStarted(outcome.error)).end;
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

  private stopped(): { end: ToolCallEnd } {
    return notRun("stopped", TOOL_STOPPED);
  }

  private async finish(live: LiveToolCall, end: ToolCallEnd): Promise<void> {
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

  private secretsOf({
    tool,
    repoRoot,
  }: PlacedTool): Promise<ToolSecretEnvironment> {
    return this.secrets.environmentForTool({
      tool: tool.name,
      repoRoot,
      names: tool.header.secrets,
    });
  }

  private masked({ values, arguments: args }: ToolGiven): KeptGiven {
    const mask = (text: string): string => this.secrets.maskText(text);
    const kept = Object.entries(values).map(([name, given]) => ({
      name: mask(name),
      given: given.map(mask),
      isMasked: given.some((value) => mask(value) !== value),
    }));
    return {
      values: Object.fromEntries(kept.map(({ name, given }) => [name, given])),
      arguments: args.map(mask),
      masked: {
        values: kept.filter(({ isMasked }) => isMasked).map(({ name }) => name),
        arguments: args.some((value) => mask(value) !== value),
      },
    };
  }
}
