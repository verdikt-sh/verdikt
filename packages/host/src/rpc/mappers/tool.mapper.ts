import { ListToolUsesQuery } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.query";
import type { ToolUsesResponseDto } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.response.dto";
import { AnswerToolQuestionCommand } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";
import { CreateToolFileCommand } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.command";
import { RemoveToolCommand } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command";
import { RunToolCommand } from "@repo/core/modules/tool/commands/run-tool/run-tool.command";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import { ShowToolFileCommand } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command";
import type { ShowToolFileResponseDto } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.response.dto";
import { StopToolCallCommand } from "@repo/core/modules/tool/commands/stop-tool-call/stop-tool-call.command";
import { GetToolCallSpaceQuery } from "@repo/core/modules/tool/queries/get-tool-call-space/get-tool-call-space.query";
import type { GetToolCallSpaceResponseDto } from "@repo/core/modules/tool/queries/get-tool-call-space/get-tool-call-space.response.dto";
import { GetToolGuideQuery } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.query";
import type { GetToolGuideResponseDto } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.response.dto";
import { GetToolQuery } from "@repo/core/modules/tool/queries/get-tool/get-tool.query";
import type {
  GetToolResponseDto,
  ToolDiff as ToolDiffDto,
} from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import { ListLastToolCallsQuery } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.query";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";
import { ListTaskToolCallsQuery } from "@repo/core/modules/tool/queries/list-task-tool-calls/list-task-tool-calls.query";
import { ListToolCallsQuery } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.query";
import type {
  ListToolCallsInSpacesResponseDto,
  ListToolCallsResponseDto,
} from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import { ListToolFilesQuery } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.query";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";
import { ListToolGroupsQuery } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query";
import type {
  ListToolGroupsResponseDto,
  ToolGroupResponseDto,
  ToolProblemResponseDto,
  ToolResponseDto,
} from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import type { CallingActor } from "@repo/host/command/actor";
import { toSecretSet } from "@repo/host/rpc/mappers/flow-secret.mapper";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import type {
  AnswerToolQuestionInput,
  CreateToolFileInput,
  GetToolInput,
  ToolGuide,
  LastToolCalls,
  LastToolCallsInput,
  ListToolFilesInput,
  RunToolInput,
  ShowToolFileInput,
  TaskToolCallsInput,
  ToolCall,
  ToolCallInput,
  ToolCalls,
  ToolCallsInput,
  ToolFiles,
  ToolRunAnswer,
  ToolRunChanged,
  ToolRunStarted,
  ToolDetailRead,
  ToolDiff,
  ToolDone,
  ToolFileInput,
  ToolFileShown,
  ToolInput,
  ToolGroup,
  ToolGroups,
  ToolOutput,
  ToolProblem,
  ToolQuestionAnswered,
  ToolSummary,
  ToolUses,
  LastToolCallsInEverySpace,
  ToolCallSpace,
  ToolCallsInEverySpace,
  ToolCallsInEverySpaceInput,
} from "@repo/sdk";

export function toToolDiff(diff: ToolDiffDto): ToolDiff {
  return {
    added: diff.added,
    removed: diff.removed,
    lines: toScriptDiff(diff).lines,
    files: diff.files,
  };
}

export function toListToolGroupsQuery(): ListToolGroupsQuery {
  return new ListToolGroupsQuery();
}

export function toGetToolQuery(input: GetToolInput): GetToolQuery {
  return new GetToolQuery({
    repoId: input.repoId,
    name: input.name,
    conversationId: input.conversationId ?? null,
  });
}

export function toGetToolGuideQuery(): GetToolGuideQuery {
  return new GetToolGuideQuery();
}

export function toToolGuide(guide: GetToolGuideResponseDto): ToolGuide {
  return { text: guide.text };
}

export function toCreateToolFileCommand(
  input: CreateToolFileInput,
): CreateToolFileCommand {
  return new CreateToolFileCommand({ repoId: input.repoId, name: input.name });
}

export function toListToolUsesQuery(): ListToolUsesQuery {
  return new ListToolUsesQuery();
}

export function toShowToolFileCommand(
  input: ShowToolFileInput,
): ShowToolFileCommand {
  return new ShowToolFileCommand({
    repoId: input.repoId,
    name: input.name,
    file: input.file,
    with: input.with,
  });
}

export function toRemoveToolCommand(input: ToolFileInput): RemoveToolCommand {
  return new RemoveToolCommand({
    repoId: input.repoId,
    name: input.name,
    file: input.file,
  });
}

function toToolInput(input: ToolResponseDto["inputs"][number]): ToolInput {
  return {
    name: input.name,
    type: input.type,
    required: input.required,
    default: input.default,
    options: input.options,
    min: input.min,
    max: input.max,
    many: input.many,
    description: input.description,
  };
}

function toToolOutput(output: ToolResponseDto["outputs"][number]): ToolOutput {
  return { name: output.name, type: output.type, required: output.required };
}

function toToolProblem(problem: ToolProblemResponseDto): ToolProblem {
  return {
    reason: problem.reason,
    line: problem.line,
    files: problem.files,
  };
}

function toToolSummary(tool: ToolResponseDto): ToolSummary {
  return {
    name: tool.name,
    level: tool.level,
    repoName: tool.repoName,
    file: tool.file,
    script: tool.script,
    language: tool.language,
    runsWith: tool.runsWith,
    description: tool.description,
    inputs: tool.inputs.map(toToolInput),
    outputs: tool.outputs.map(toToolOutput),
    secrets: tool.secrets,
    confirm: tool.confirm,
    timeoutMs: tool.timeoutMs,
    trust: tool.trust,
    helpers: tool.helpers,
    problem: tool.problem === null ? null : toToolProblem(tool.problem),
    hidesPersonal: tool.hidesPersonal,
    hiddenIn: tool.hiddenIn,
  };
}

function toToolGroup(group: ToolGroupResponseDto): ToolGroup {
  return {
    repoId: group.repoId,
    repoName: group.repoName,
    tools: group.tools.map(toToolSummary),
  };
}

export function toToolGroups(list: ListToolGroupsResponseDto): ToolGroups {
  return {
    groups: list.groups.map(toToolGroup),
    personal: list.personal.map(toToolSummary),
  };
}

export function toToolDetailRead(
  tool: GetToolResponseDto | null,
): ToolDetailRead {
  if (tool === null) {
    return null;
  }
  return {
    name: tool.name,
    level: tool.level,
    repoName: tool.repoName,
    file: tool.file,
    script: tool.script,
    language: tool.language,
    runsWith: tool.runsWith,
    description: tool.description,
    inputs: tool.inputs.map(toToolInput),
    outputs: tool.outputs.map(toToolOutput),
    secrets: tool.secrets,
    confirm: tool.confirm,
    timeoutMs: tool.timeoutMs,
    trust: tool.trust,
    helpers: tool.helpers,
    problem: tool.problem === null ? null : toToolProblem(tool.problem),
    hidesPersonal: tool.hidesPersonal,
    hiddenIn: tool.hiddenIn,
    source: tool.source,
    approval: {
      fingerprint: tool.approval.fingerprint,
      content: tool.approval.content,
      diff: tool.approval.diff === null ? null : toToolDiff(tool.approval.diff),
      holdsMore: tool.approval.holdsMore,
      loadsOutside: tool.approval.loadsOutside,
    },
    changedBy: tool.changedBy,
    changedAt: tool.changedAt?.toISOString() ?? null,
    runsIn: tool.runsIn,
    foundSecrets: tool.foundSecrets.map(({ name, found, ready }) => ({
      name,
      found,
      ready,
    })),
    envFileUnreadable: tool.envFileUnreadable,
  };
}

export function toToolUses({ uses }: ToolUsesResponseDto): ToolUses {
  return {
    uses: uses.map(({ repoId, name, usedBy, allowedIn }) => ({
      repoId,
      name,
      usedBy,
      allowedIn,
    })),
  };
}

export function toToolFileShown(
  opened: ShowToolFileResponseDto,
): ToolFileShown {
  return { name: opened.name, shown: opened.shown };
}

export function toToolDone(_done: void): ToolDone {
  return null;
}

export function toRunToolCommand(
  input: RunToolInput,
  actor: CallingActor,
): RunToolCommand {
  return new RunToolCommand({
    repoId: input.repoId,
    name: input.name,
    given: input.given,
    shown: { ...input.shown },
    trusts: input.trusts,
    byPerson: actor.kind === "person",
    conversationId: input.conversationId ?? null,
  });
}

export function toStopToolCallCommand(
  input: ToolCallInput,
): StopToolCallCommand {
  return new StopToolCallCommand({ callId: input.callId });
}

export function toListToolCallsQuery(
  input: ToolCallsInput,
): ListToolCallsQuery {
  return new ListToolCallsQuery({
    repoId: input.repoId,
    name: input.name,
    level: input.level,
    limit: input.limit,
    space: { kind: "one", orgId: input.orgId },
  });
}

export function toListLastToolCallsQuery(
  input: LastToolCallsInput,
): ListLastToolCallsQuery {
  return new ListLastToolCallsQuery({
    space: { kind: "one", orgId: input.orgId },
  });
}

export function toListToolFilesQuery(
  input: ListToolFilesInput,
): ListToolFilesQuery {
  return new ListToolFilesQuery({ repoId: input.repoId });
}

export function toToolFiles(listing: ListToolFilesResponseDto): ToolFiles {
  return { files: [...listing.files], truncated: listing.truncated };
}

type StartedDto = Extract<RunToolResponseDto, { kind: "started" }>;
type ChangedDto = Extract<RunToolResponseDto, { kind: "changed" }>;

function toRunStarted(answer: StartedDto): ToolRunStarted {
  return { kind: "started", callId: answer.callId };
}

function toRunChanged(_answer: ChangedDto): ToolRunChanged {
  return { kind: "changed" };
}

export function toToolRunAnswer(answer: RunToolResponseDto): ToolRunAnswer {
  return {
    answer:
      answer.kind === "started" ? toRunStarted(answer) : toRunChanged(answer),
  };
}

export function toToolCall(
  call: ListToolCallsResponseDto["calls"][number],
): ToolCall {
  return {
    id: call.id,
    name: call.name,
    level: call.level,
    caller: call.caller,
    given: call.given,
    status: call.status,
    ending: call.ending,
    exitCode: call.exitCode,
    createdAt: call.createdAt,
    startedAt: call.startedAt,
    endedAt: call.endedAt,
  };
}

export function toToolCalls(list: ListToolCallsResponseDto): ToolCalls {
  return { calls: list.calls.map(toToolCall) };
}

export function toLastToolCalls(
  list: ListLastToolCallsResponseDto,
): LastToolCalls {
  return {
    calls: list.calls.map(({ repoId, call }) => ({
      repoId,
      call: toToolCall(call),
    })),
  };
}

export function toListTaskToolCallsQuery(
  input: TaskToolCallsInput,
): ListTaskToolCallsQuery {
  return new ListTaskToolCallsQuery({ taskId: input.taskId });
}

export function toAnswerToolQuestionCommand(
  input: AnswerToolQuestionInput,
): AnswerToolQuestionCommand {
  return new AnswerToolQuestionCommand({
    questionId: input.questionId,
    answer: input.answer,
    keepWhileEditing: input.keepWhileEditing,
    secret: input.secret,
  });
}

export function toToolQuestionAnswered(
  answered: AnswerToolQuestionResponseDto,
): ToolQuestionAnswered {
  return {
    outcome: answered.outcome,
    notSaved:
      answered.outcome === "not-saved" ? toSecretSet(answered.notSaved) : null,
  };
}

export function toListToolCallsInEverySpaceQuery(
  input: ToolCallsInEverySpaceInput,
): ListToolCallsQuery {
  return new ListToolCallsQuery({
    repoId: input.repoId,
    name: input.name,
    level: input.level,
    limit: input.limit,
    space: { kind: "every" },
  });
}

export function toListLastToolCallsInEverySpaceQuery(): ListLastToolCallsQuery {
  return new ListLastToolCallsQuery({ space: { kind: "every" } });
}

export function toGetToolCallSpaceQuery(
  input: ToolCallInput,
): GetToolCallSpaceQuery {
  return new GetToolCallSpaceQuery({ callId: input.callId });
}

export function toToolCallsInEverySpace(
  list: ListToolCallsInSpacesResponseDto,
): ToolCallsInEverySpace {
  return {
    calls: list.calls.map((call) => ({
      ...toToolCall(call),
      orgId: call.orgId,
    })),
  };
}

export function toLastToolCallsInEverySpace(
  list: ListLastToolCallsResponseDto,
): LastToolCallsInEverySpace {
  return {
    calls: list.calls.map(({ repoId, orgId, call }) => ({
      repoId,
      orgId,
      call: toToolCall(call),
    })),
  };
}

export function toToolCallSpace(
  space: GetToolCallSpaceResponseDto,
): ToolCallSpace {
  return { orgId: space.orgId };
}
