import { Injectable } from "@nestjs/common";
import type { LogLine } from "@repo/core/libs/process/output-log";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
import {
  TOOL_ASKER_ENDED,
  TOOL_CHANGED,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import {
  TOLD_LOG_LINES,
  TOOL_COMMAND_HELP,
  ToolTellingDomainService,
} from "@repo/core/modules/tool/domain/services/tool-telling/tool-telling.domain-service";
import { ToolTroubleDomainService } from "@repo/core/modules/tool/domain/services/tool-trouble/tool-trouble.domain-service";
import type {
  ToolAsker,
  ToolCallRules,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import { ToolSinceVO } from "@repo/core/modules/tool/domain/tool-since/tool-since.vo";
import { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
import {
  ToolCallNotFoundException,
  ToolNotFoundException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import type { ReadTool } from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolCallDetailResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import { ToolCallWatchService } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import { ToolCallService } from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolLeftOutService } from "@repo/core/modules/tool/services/tool-left-out/tool-left-out.service";
import { ToolOfferService } from "@repo/core/modules/tool/services/tool-offer/tool-offer.service";
import { ToolQuestionDeskService } from "@repo/core/modules/tool/services/tool-question-desk/tool-question-desk.service";
import { ToolTroubleService } from "@repo/core/modules/tool/services/tool-trouble/tool-trouble.service";

export interface ToolCommandPlace {
  repoId: string | null;
  worktree: string;
}

export interface ToolCommandInput {
  caller: ToolAsker;
  place: ToolCommandPlace;
  rulesOf: (tool: string) => Promise<ToolCallRules>;
  words: readonly string[];
  handsBack: AbortSignal | null;
  interrupted: AbortSignal;
  isCallerGone: () => Promise<boolean>;
  isOver: () => boolean;
}

export interface ToolCommandAnswer {
  code: number;
  out: string;
  err: string;
}

export const TOOL_COMMAND_CODES = {
  done: 0,
  failed: 1,
  unreadable: 2,
  waits: 3,
  runs: 5,
} as const;

const NOT_YOURS = "This call is not one of yours, or it is no longer kept.";
const NO_REPOSITORY = "This task has no repository: there is no run to list.";

function printed(out: string): ToolCommandAnswer {
  return { code: TOOL_COMMAND_CODES.done, out, err: "" };
}

function failed(err: string): ToolCommandAnswer {
  return { code: TOOL_COMMAND_CODES.failed, out: "", err };
}

function unreadable(err: string): ToolCommandAnswer {
  return { code: TOOL_COMMAND_CODES.unreadable, out: "", err };
}

function isSameCaller(
  caller: ToolCallDetailResponseDto["caller"],
  asker: ToolAsker,
): boolean {
  if (caller.kind === "agent" && asker.kind === "agent") {
    return caller.sessionId === asker.sessionId;
  }
  return (
    caller.kind === "flow" &&
    asker.kind === "flow" &&
    caller.runId === asker.runId &&
    caller.stepSeq === asker.stepSeq
  );
}

@Injectable()
export class ToolCommandService {
  public constructor(
    private readonly commands: ToolCommandDomainService,
    private readonly telling: ToolTellingDomainService,
    private readonly catalog: ToolCatalogService,
    private readonly offers: ToolOfferService,
    private readonly leftOut: ToolLeftOutService,
    private readonly calls: ToolCallService,
    private readonly watch: ToolCallWatchService,
    private readonly desk: ToolQuestionDeskService,
    private readonly secrets: FlowSecretService,
    private readonly troubles: ToolTroubleService,
    private readonly troubleTexts: ToolTroubleDomainService,
    private readonly clock: ClockService,
  ) {}

  public async answer(input: ToolCommandInput): Promise<ToolCommandAnswer> {
    const { code, out, err } = await this.answered(input);
    return {
      code,
      out: this.secrets.maskText(out),
      err: this.secrets.maskText(err),
    };
  }

  private async answered(input: ToolCommandInput): Promise<ToolCommandAnswer> {
    const asked = this.commands.read(input.words);
    if (asked.kind === "list") {
      return this.listed(input, asked.within);
    }
    if (asked.kind === "show") {
      return this.shown(input, asked.name);
    }
    if (asked.kind === "check") {
      return this.checked(input, asked.name);
    }
    if (asked.kind === "guide") {
      return printed(TOOL_GUIDE);
    }
    if (asked.kind === "run") {
      return this.run(input, asked);
    }
    if (asked.kind === "wait") {
      return this.awaited(input, asked.callId);
    }
    if (asked.kind === "failed-runs") {
      return this.failedRuns(input.place, asked.since);
    }
    return asked.kind === "help"
      ? printed(TOOL_COMMAND_HELP)
      : unreadable(TOOL_COMMAND_HELP);
  }

  private async listed(
    { place, caller }: ToolCommandInput,
    within: readonly string[],
  ): Promise<ToolCommandAnswer> {
    const tools = await this.offeredIn(place, caller);
    if (within.length === 0) {
      return printed(this.telling.folders(tools));
    }
    const lines = this.telling.within(tools, within);
    return lines === null
      ? failed(this.telling.unknownFolder(within, tools))
      : printed(lines);
  }

  private async shown(
    { place, caller }: ToolCommandInput,
    name: string,
  ): Promise<ToolCommandAnswer> {
    if ((await this.leftOut.namesOf(caller.taskId)).includes(name)) {
      return failed(this.leftOut.refusalOf(name));
    }
    const tools = await this.toolsIn(place);
    const tool = tools.find((one) => one.name === name) ?? null;
    return tool === null
      ? failed(this.telling.unknown(name, tools))
      : printed(this.telling.details(tool));
  }

  private async checked(
    { place }: ToolCommandInput,
    name: string | null,
  ): Promise<ToolCommandAnswer> {
    const tools = await this.toolsIn(place);
    if (name === null) {
      const said = this.telling.checkedAll(tools);
      return tools.some(({ problem }) => problem !== null)
        ? { code: TOOL_COMMAND_CODES.failed, out: said, err: "" }
        : printed(said);
    }
    const tool = tools.find((one) => one.name === name) ?? null;
    if (tool === null) {
      return failed(this.telling.unknown(name, tools));
    }
    const said = this.telling.checked(tool);
    return tool.problem === null ? printed(said) : failed(said);
  }

  private async failedRuns(
    { repoId }: ToolCommandPlace,
    text: string,
  ): Promise<ToolCommandAnswer> {
    const since = new ToolSinceVO({ text }).startAt(this.clock.now());
    if (since === null) {
      return unreadable(this.troubleTexts.unreadSince(text));
    }
    return repoId === null
      ? failed(NO_REPOSITORY)
      : printed(
          this.troubleTexts.textOf(
            await this.troubles.troubles({ repoId, since }),
          ),
        );
  }

  private async run(
    input: ToolCommandInput,
    { name, words }: { name: string; words: readonly string[] },
  ): Promise<ToolCommandAnswer> {
    const { place, caller } = input;
    const ref = { ...place, name };
    const placed = await this.catalog.toRun(ref);
    if (placed === null) {
      return this.unknown(input, name);
    }
    const { tool } = placed;
    const { given, problem } = this.commands.givenOf(tool.header.inputs, words);
    if (problem !== null) {
      return unreadable(`${problem}\n${this.telling.example(tool)}`);
    }
    const rules = await input.rulesOf(name);
    if (input.interrupted.aborted || input.isOver()) {
      return failed(
        TOOL_ASKER_ENDED[caller.kind === "agent" ? "session" : "step"],
      );
    }
    let callId: string;
    try {
      const started = await this.calls.run({
        ...ref,
        given,
        shown: null,
        trusts: false,
        caller,
        rules,
      });
      if (started.kind === "changed") {
        return failed(TOOL_CHANGED);
      }
      ({ callId } = started);
    } catch (error) {
      if (error instanceof ToolNotFoundException) {
        return this.unknown(input, name);
      }
      throw error;
    }
    const answer = await this.followed(input, callId);
    return answer.ending === "not-started" && tool.problem === null
      ? {
          ...answer.said,
          err: `${answer.said.err}\n${this.telling.example(tool)}`,
        }
      : answer.said;
  }

  private async awaited(
    input: ToolCommandInput,
    callId: string,
  ): Promise<ToolCommandAnswer> {
    try {
      const first = await this.watch.watchCall({ callId, after: 0 }, {}).next();
      const call = first.done === true ? null : first.value.call;
      return call !== null && isSameCaller(call.caller, input.caller)
        ? (await this.followed(input, callId)).said
        : failed(NOT_YOURS);
    } catch (error) {
      if (error instanceof ToolCallNotFoundException) {
        return failed(NOT_YOURS);
      }
      throw error;
    }
  }

  private async followed(
    { handsBack, interrupted, isCallerGone }: ToolCommandInput,
    callId: string,
  ): Promise<{
    said: ToolCommandAnswer;
    ending: ToolCallDetailResponseDto["ending"];
  }> {
    let lines: LogLine[] = [];
    let call: ToolCallDetailResponseDto | null = null;
    let printedLines = 0;
    for await (const change of this.watch.watchCall(
      { callId, after: 0 },
      {
        signal:
          handsBack === null
            ? interrupted
            : AbortSignal.any([handsBack, interrupted]),
      },
    )) {
      call = change.call ?? call;
      lines = [...lines, ...change.lines].slice(-TOLD_LOG_LINES);
      printedLines = change.next;
    }
    if (call !== null && call.endedAt !== null) {
      const { out, err } = this.telling.ended(call, {
        lines,
        printed: printedLines,
      });
      const isDone = call.status === "passed";
      return {
        said: {
          code: isDone ? TOOL_COMMAND_CODES.done : TOOL_COMMAND_CODES.failed,
          out,
          err,
        },
        ending: call.ending,
      };
    }
    if (interrupted.aborted && !(await isCallerGone())) {
      await this.calls.stop(callId);
    }
    return { said: this.unfinished(callId, call), ending: null };
  }

  private unfinished(
    id: string,
    call: ToolCallDetailResponseDto | null,
  ): ToolCommandAnswer {
    const name = call?.name ?? "The tool";
    const isAsking = this.desk.isAskingFor(id);
    const waitsFor = isAsking
      ? "answer"
      : call?.status === "waiting"
        ? "turn"
        : "end";
    return {
      code: isAsking ? TOOL_COMMAND_CODES.waits : TOOL_COMMAND_CODES.runs,
      out: "",
      err: this.telling.unfinished({ id, name }, waitsFor),
    };
  }

  private async unknown(
    { place, caller }: ToolCommandInput,
    name: string,
  ): Promise<ToolCommandAnswer> {
    return failed(
      this.telling.unknown(name, await this.offeredIn(place, caller)),
    );
  }

  private async offeredIn(
    place: ToolCommandPlace,
    { taskId }: ToolAsker,
  ): Promise<ReadTool[]> {
    const [tools, leftOut] = await Promise.all([
      this.toolsIn(place),
      this.leftOut.namesOf(taskId),
    ]);
    return tools.filter(({ name }) => !leftOut.includes(name));
  }

  private async toolsIn({
    repoId,
    worktree,
  }: ToolCommandPlace): Promise<ReadTool[]> {
    const [mine, project] = await Promise.all([
      this.offers.personal(),
      repoId === null
        ? []
        : this.offers.projectAt({ root: worktree, commit: null }),
    ]);
    return this.offers.merged([mine, project]).map(({ read }) => read);
  }
}
