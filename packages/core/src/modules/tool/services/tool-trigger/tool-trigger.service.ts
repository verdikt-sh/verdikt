import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { CappedOutput } from "@repo/core/libs/process/capped-output";
import { type LogLimits, OutputLog } from "@repo/core/libs/process/output-log";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FlowSecretService,
  type FoundSecret,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ToolEndingDomainService } from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { ToolGateDomainService } from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import {
  TOOL_PRINTED_MOST_BYTES,
  type ToolPrinted,
} from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolTriggerAnswerDomainService } from "@repo/core/modules/tool/domain/services/tool-trigger-answer/tool-trigger-answer.domain-service";
import {
  type ToolGiven,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  ToolLevel,
  ToolOutput,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  KEY_REFUSED_CODE,
  SERVICE_DOWN_CODES,
  SINCE_VARIABLE,
  TRIGGER_MOST_MS,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.catalog";
import type { TriggerAnswer } from "@repo/core/modules/tool/domain/tool/trigger-tool.types";
import {
  ToolCatalogService,
  type ToolPlaceRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  type ToolLaunch,
  ToolOpeningService,
} from "@repo/core/modules/tool/services/tool-opening/tool-opening.service";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
import {
  type UnattendedTool,
  UnattendedToolService,
} from "@repo/core/modules/tool/services/unattended-tool/unattended-tool.service";

export interface TriggerToolRef {
  level: Extract<ToolLevel, "personal">;
  name: string;
}

export interface TriggerTool extends Omit<
  UnattendedTool,
  "outputs" | "secrets"
> {
  level: ToolLevel;
  repoId: string | null;
  secrets: FoundSecret[];
  fields: ToolOutput[];
  saysWhoActed: boolean;
}

export interface ReadTriggerInput {
  tool: TriggerToolRef;
  values: ToolGiven["values"];
  since: Date;
}

type Opened = { launch: ToolLaunch } | { answer: TriggerAnswer };

const CHANGED = "changed";
const NOBODY = { kind: "trigger" } as const;
const BROKEN = "Verdikt could not run it: see the app's log for the reason.";
const KEPT_LOG: LogLimits = { lines: 50, chars: 16 * 1024, lineChars: 2048 };

@Injectable()
export class ToolTriggerService implements OnModuleDestroy {
  private readonly closing = new AbortController();
  private readonly logs = new OutputLog();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly unattended: UnattendedToolService,
    private readonly catalog: ToolCatalogService,
    private readonly trust: ToolTrustService,
    private readonly standings: ToolStandingService,
    private readonly openings: ToolOpeningService,
    private readonly processes: ToolProcessService,
    private readonly secrets: FlowSecretService,
    private readonly gate: ToolGateDomainService,
    private readonly endings: ToolEndingDomainService,
    private readonly answers: ToolTriggerAnswerDomainService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "tool" });
  }

  public onModuleDestroy(): void {
    this.closing.abort();
  }

  public async all(): Promise<TriggerTool[]> {
    const tools = await this.unattended.all("trigger");
    return Promise.all(tools.map((tool) => this.shownOf(tool)));
  }

  public async named({ name }: TriggerToolRef): Promise<TriggerTool | null> {
    const tool = await this.unattended.named("trigger", name);
    return tool === null ? null : this.shownOf(tool);
  }

  public trustShown(
    { name }: TriggerToolRef,
    fingerprint: string,
  ): Promise<boolean> {
    return this.unattended.trustShown(name, fingerprint);
  }

  public async read(input: ReadTriggerInput): Promise<TriggerAnswer> {
    const callId = uuidV7(this.clock.now());
    try {
      for (;;) {
        const opened = await this.opened(input);
        const answer =
          "answer" in opened
            ? opened.answer
            : await this.launched(callId, { input, launch: opened.launch });
        if (this.closing.signal.aborted) {
          return { kind: "stopped" };
        }
        if (answer !== CHANGED) {
          return answer;
        }
      }
    } catch (error) {
      this.logger.error("a trigger tool could not be run", {
        tool: input.tool.name,
        err: error,
      });
      await this.processes.stop(callId);
      return { kind: "broken", failure: BROKEN };
    }
  }

  private async shownOf({
    outputs,
    ...tool
  }: UnattendedTool): Promise<TriggerTool> {
    const { secrets } = await this.secrets.lookupForTool({
      tool: tool.name,
      repoRoot: null,
      names: tool.secrets,
    });
    return {
      ...tool,
      secrets,
      level: "personal",
      repoId: null,
      fields: this.answers.fieldsOf(outputs),
      saysWhoActed: this.answers.saysWhoActed(outputs),
    };
  }

  private placeOf({ name }: TriggerToolRef): ToolPlaceRef {
    return { repoId: null, name, worktree: null };
  }

  private async opened({
    tool: ref,
    values,
    since,
  }: ReadTriggerInput): Promise<Opened> {
    const { name } = ref;
    const placed = await this.catalog.toRun(this.placeOf(ref));
    if (placed === null) {
      return this.notRun("missing", `${name} does not exist.`);
    }
    const { header, fingerprint } = placed.tool;
    const { env, ...secrets } = await this.openings.secretsOf(placed);
    const trust = await this.trust.stateOf(placed);
    const verdict = this.gate.verdictOf({
      caller: NOBODY,
      rules: USUAL_RULES,
      fingerprint,
      confirm: header.confirm,
      isTrusted: trust === "trusted",
      isAllowedInTask: false,
      secrets,
      allowed: [],
    });
    if (verdict.kind === "refuse") {
      return this.notRun(
        trust === "changed" ? "changed" : "untrusted",
        verdict.reason,
      );
    }
    const { args, problem } = this.openings.argumentsOf(placed, {
      given: { values, arguments: [] },
    });
    if (problem !== null) {
      return { answer: this.broken(problem) };
    }
    if (!header.trigger) {
      return this.notRun(
        "missing",
        `${name} no longer says \`trigger: true\`.`,
      );
    }
    if (verdict.kind === "fail") {
      return this.notRun("secret-missing", verdict.reason);
    }
    return {
      launch: {
        placed,
        args,
        env: { ...env, [SINCE_VARIABLE]: since.toISOString() },
      },
    };
  }

  private async launched(
    callId: string,
    {
      input,
      launch: { placed, args, env },
    }: { input: ReadTriggerInput; launch: ToolLaunch },
  ): Promise<TriggerAnswer | typeof CHANGED> {
    const { tool } = placed;
    const command = this.processes.commandOf(placed);
    const timeoutMs = Math.min(tool.header.timeoutMs, TRIGGER_MOST_MS);
    const printed = new CappedOutput(TOOL_PRINTED_MOST_BYTES);
    const log = this.logs.buffer(KEPT_LOG, {
      text: (text) => this.secrets.maskText(text),
      cutAt: (text) => this.secrets.logCutAt(text),
    });
    const outcome = await this.processes.run({
      callId,
      command: { ...command, args: [...command.args, ...args] },
      cwd: placed.runsIn,
      env,
      timeoutMs,
      signal: this.closing.signal,
      standing: () =>
        this.standings.sinceChecked(placed, this.placeOf(input.tool)),
      onStarting: () => {},
      onStarted: () => Promise.resolve(),
      onOutput: (piece) => {
        if (piece.stream === "out") {
          printed.take(piece.bytes);
        }
        this.logs.take(log, piece);
      },
    });
    if (outcome.kind === "changed") {
      return CHANGED;
    }
    if (outcome.kind === "not-started") {
      return this.broken(this.endings.notStarted(outcome.error));
    }
    const { code, signal, timedOut } = outcome;
    this.logs.flush(log);
    const { failure } = this.endings.endOf({
      stopped: false,
      timedOut,
      timeoutMs,
      code,
      signal,
      lines: this.logs.log(log).lines,
      runner: tool.runner,
    });
    if (failure === null) {
      return this.answerIn(printed.read(), tool.header.outputs);
    }
    const said = this.secrets.maskText(failure);
    if (timedOut || (code !== null && SERVICE_DOWN_CODES.includes(code))) {
      return { kind: "down", failure: said };
    }
    return code === KEY_REFUSED_CODE
      ? { kind: "key-refused", failure: said }
      : this.broken(said);
  }

  private answerIn(
    printed: ToolPrinted,
    declared: readonly ToolOutput[],
  ): TriggerAnswer {
    const { me, events, problem } = this.answers.read({
      printed,
      declared,
      mask: (text) => this.secrets.maskText(text),
    });
    return problem === null
      ? { kind: "read", me, events }
      : this.broken(problem);
  }

  private broken(failure: string): TriggerAnswer {
    return { kind: "broken", failure };
  }

  private notRun(
    reason: Extract<TriggerAnswer, { kind: "not-run" }>["reason"],
    failure: string,
  ): Opened {
    return { answer: { kind: "not-run", reason, failure } };
  }
}
