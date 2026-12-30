import { Inject, Injectable } from "@nestjs/common";
import {
  FlowSecretService,
  type ToolSecretEnvironment,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  TOOL_ASK_PORT,
  type ToolAskAnswer,
  type ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import { ToolArgumentsDomainService } from "@repo/core/modules/tool/domain/services/tool-arguments/tool-arguments.domain-service";
import {
  notRun,
  TOOL_CALLED_OFF,
  TOOL_CHANGED,
  TOOL_STOPPED,
  ToolEndingDomainService,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { ToolGateDomainService } from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import { ToolTaskEnvironmentDomainService } from "@repo/core/modules/tool/domain/services/tool-task-environment/tool-task-environment.domain-service";
import {
  type KeptGiven,
  type ShownTool,
  type ToolCallEnd,
  type ToolCaller,
  type ToolCallRules,
  type ToolGateVerdict,
  type ToolGiven,
  type ToolQuestion,
  taskOfCaller,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { LiveToolCall } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import {
  type PlacedTool,
  ToolCatalogService,
  type ToolPlaceRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolConversationService } from "@repo/core/modules/tool/services/tool-conversation/tool-conversation.service";
import { ToolHoldService } from "@repo/core/modules/tool/services/tool-hold/tool-hold.service";
import { ToolLeftOutService } from "@repo/core/modules/tool/services/tool-left-out/tool-left-out.service";
import { ToolStandingService } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";

export interface OpenToolInput extends ToolPlaceRef {
  given: ToolGiven;
  givenShown?: ToolGiven;
  env?: Readonly<Record<string, string>>;
  shown: ShownTool | null;
  caller: ToolCaller;
  conversationId?: string | null;
  rules: ToolCallRules;
}

export interface OpeningCall {
  live: LiveToolCall;
  input: OpenToolInput;
}

export interface ToolLaunch {
  placed: PlacedTool;
  args: string[];
  env: Record<string, string>;
}

export type OpenedTool = { launch: ToolLaunch } | { end: ToolCallEnd };

interface Asked extends OpeningCall {
  placed: PlacedTool;
  question: ToolQuestion;
  envFileUnreadable: boolean;
}

const REFUSED = "You chose not to run it.";

@Injectable()
export class ToolOpeningService {
  public constructor(
    @Inject(TOOL_ASK_PORT) private readonly asker: ToolAskPort,
    private readonly catalog: ToolCatalogService,
    private readonly standings: ToolStandingService,
    private readonly trust: ToolTrustService,
    private readonly holds: ToolHoldService,
    private readonly conversations: ToolConversationService,
    private readonly leftOut: ToolLeftOutService,
    private readonly tasks: ToolTaskService,
    private readonly secrets: FlowSecretService,
    private readonly values: ToolArgumentsDomainService,
    private readonly gate: ToolGateDomainService,
    private readonly endings: ToolEndingDomainService,
    private readonly taskEnvironment: ToolTaskEnvironmentDomainService,
  ) {}

  public async open({ live, input }: OpeningCall): Promise<OpenedTool> {
    const { name } = input;
    const refusal = await this.refusalOf(input);
    if (refusal !== null) {
      return { end: notRun("refused", refusal) };
    }
    const allowed: ToolQuestion[] = [];
    for (;;) {
      const placed = await this.catalog.toRun(input);
      if (placed === null) {
        return { end: notRun("not-started", `${name} does not exist.`) };
      }
      if (this.standings.sinceShown(placed, input.shown) === "changed") {
        return { end: notRun("refused", TOOL_CHANGED) };
      }
      const { args, problem } = this.argumentsOf(placed, input);
      if (problem !== null) {
        return { end: notRun("not-started", problem) };
      }
      const { env, ...secrets } = await this.secretsOf(placed, input.caller);
      const verdict = await this.verdictOf(
        { live, input },
        { placed, secrets, allowed },
      );
      if (this.isStopped(live)) {
        return { end: this.stopped(live) };
      }
      if (verdict.kind === "run") {
        const task = await this.taskEnvironmentOf(input);
        return {
          launch: { placed, args, env: { ...env, ...input.env, ...task } },
        };
      }
      if (verdict.kind !== "ask") {
        return {
          end: notRun(
            verdict.kind === "refuse" ? "refused" : "not-started",
            verdict.reason,
          ),
        };
      }
      const { question } = verdict;
      const asked = {
        live,
        input,
        placed,
        question,
        envFileUnreadable: secrets.envFileUnreadable,
      };
      const answer = await this.asked(asked);
      if (this.isStopped(live)) {
        return { end: this.stopped(live) };
      }
      if (answer.kind === "no") {
        return {
          end: notRun(
            "refused",
            question.kind === "secret"
              ? `${question.secret} is missing.`
              : REFUSED,
          ),
        };
      }
      if (answer.kind === "yes") {
        await this.allow(asked, answer);
        allowed.push(question);
      }
    }
  }

  private async taskEnvironmentOf(
    input: OpenToolInput,
  ): Promise<Record<string, string>> {
    const taskId = await this.taskOf(input);
    return taskId === null
      ? {}
      : this.taskEnvironment.environmentOf(
          taskId,
          await this.tasks.labelsOf(taskId),
        );
  }

  private taskOf(input: OpenToolInput): Promise<string | null> {
    const { caller } = input;
    return caller.kind === "person"
      ? this.conversations.taskOf(input)
      : Promise.resolve(caller.taskId);
  }

  private async refusalOf({
    caller,
    name,
  }: OpenToolInput): Promise<string | null> {
    if (caller.kind === "person") {
      return null;
    }
    if (!(await this.tasks.isOn(caller.taskId))) {
      return TOOL_CALLED_OFF;
    }
    const leftOut = await this.leftOut.namesOf(caller.taskId);
    return leftOut.includes(name) ? this.leftOut.refusalOf(name) : null;
  }

  public async endOf(
    { call: { caller } }: LiveToolCall,
    end: ToolCallEnd,
  ): Promise<ToolCallEnd> {
    return caller.kind === "flow" &&
      this.endings.isCutShort(end) &&
      (await this.tasks.isKnownArchived(caller.taskId))
      ? this.endings.cutByArchive(end)
      : end;
  }

  public stopped({ refusal }: LiveToolCall): ToolCallEnd {
    return refusal === null
      ? notRun("stopped", TOOL_STOPPED)
      : notRun("refused", refusal);
  }

  public secretsOf(
    { tool, repoRoot }: PlacedTool,
    caller: ToolCaller,
  ): Promise<ToolSecretEnvironment> {
    return this.secrets.environmentForTool({
      from: taskOfCaller(caller),
      tool: tool.name,
      repoRoot,
      names: tool.header.secrets,
    });
  }

  public masked({ values, arguments: args }: ToolGiven): KeptGiven {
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

  public kept({
    given,
    givenShown = given,
  }: Pick<OpenToolInput, "given" | "givenShown">): KeptGiven {
    const isHidden = (
      texts: readonly string[],
      shown: readonly string[],
    ): boolean =>
      texts.some(
        (text, index) =>
          shown[index] !== text || this.secrets.maskText(text) !== text,
      );
    return {
      ...this.masked(givenShown),
      masked: {
        values: Object.entries(given.values)
          .filter(([name, texts]) =>
            isHidden(texts, givenShown.values[name] ?? []),
          )
          .map(([name]) => this.secrets.maskText(name)),
        arguments: isHidden(given.arguments, givenShown.arguments),
      },
    };
  }

  private isStopped({ stop }: LiveToolCall): boolean {
    return stop.signal.aborted;
  }

  private argumentsOf(
    { tool: { header, problem } }: PlacedTool,
    { given, givenShown }: OpenToolInput,
  ): { args: string[]; problem: string | null } {
    if (problem !== null) {
      const where =
        problem.line === null ? "" : `Line ${String(problem.line)}: `;
      return { args: [], problem: `${where}${problem.reason}` };
    }
    const { args, problems } = this.values.argumentsOf(header.inputs, {
      ...given,
      shown: givenShown,
    });
    return {
      args,
      problem: problems.length === 0 ? null : problems.join("\n"),
    };
  }

  private async verdictOf(
    { input }: OpeningCall,
    {
      placed,
      secrets,
      allowed,
    }: {
      placed: PlacedTool;
      secrets: Omit<ToolSecretEnvironment, "env">;
      allowed: readonly ToolQuestion[];
    },
  ): Promise<ToolGateVerdict> {
    const { caller, rules } = input;
    const taskId = caller.kind === "person" ? null : caller.taskId;
    const isHeld =
      taskId === null
        ? await this.conversations.covers(input, placed)
        : this.holds.covers(taskId, placed);
    return this.gate.verdictOf({
      caller,
      rules: {
        ...rules,
        flowTrusts:
          rules.flowTrusts && this.catalog.levelOf(placed.root) === "project",
      },
      fingerprint: placed.tool.fingerprint,
      confirm: placed.tool.header.confirm,
      isTrusted: isHeld || (await this.trust.isTrusted(placed)),
      isAllowedInTask:
        taskId !== null && this.holds.isAllowedInTask(taskId, placed),
      secrets,
      allowed,
    });
  }

  private asked({
    live,
    input,
    placed,
    question,
    envFileUnreadable,
  }: Asked): Promise<ToolAskAnswer> {
    const { caller, repoId, name, worktree, rules } = input;
    if (caller.kind === "person") {
      return Promise.resolve({ kind: "no" });
    }
    const { given, defaults } = this.values.effectiveOf(
      placed.tool.header.inputs,
      input.givenShown ?? input.given,
    );
    const { values, arguments: args } = this.masked(given);
    return this.asker.ask({
      callId: live.call.id,
      place: { repoId, name, worktree },
      caller,
      given: { values, arguments: args },
      defaults: defaults.map((left) => this.secrets.maskText(left)),
      question,
      stepConfirms: rules.stepConfirms === true,
      held: this.holds.heldOf(caller.taskId, placed),
      envFileUnreadable,
      signal: live.stop.signal,
    });
  }

  private async allow(
    { live, input: { caller }, placed, question }: Asked,
    { keeps }: { keeps: boolean },
  ): Promise<void> {
    if (caller.kind === "person") {
      return;
    }
    if (question.kind === "trust") {
      await this.trust.approve(placed);
      if (this.isStopped(live)) {
        return;
      }
      if (keeps) {
        this.holds.hold(caller.taskId, placed);
      } else {
        this.holds.letGo(caller.taskId, placed);
      }
    }
    if (question.kind === "confirm" && question.confirm === "once") {
      this.holds.allowInTask(caller.taskId, placed);
    }
  }
}
