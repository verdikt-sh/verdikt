import { RemoveToolCommand } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command";
import { ShowToolFileCommand } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command";
import type { ShowToolFileResponseDto } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.response.dto";
import { GetToolQuery } from "@repo/core/modules/tool/queries/get-tool/get-tool.query";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import { ListToolGroupsQuery } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query";
import type {
  ListToolGroupsResponseDto,
  ToolGroupResponseDto,
  ToolProblemResponseDto,
  ToolResponseDto,
} from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import type {
  GetToolInput,
  ShowToolFileInput,
  ToolDetailRead,
  ToolDone,
  ToolFileInput,
  ToolFileShown,
  ToolInput,
  ToolGroup,
  ToolGroups,
  ToolOutput,
  ToolProblem,
  ToolSummary,
} from "@repo/sdk";

export function toListToolGroupsQuery(): ListToolGroupsQuery {
  return new ListToolGroupsQuery();
}

export function toGetToolQuery(input: GetToolInput): GetToolQuery {
  return new GetToolQuery({ repoId: input.repoId, name: input.name });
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
      diff:
        tool.approval.diff === null ? null : toScriptDiff(tool.approval.diff),
    },
    changedBy: tool.changedBy,
    changedAt: tool.changedAt?.toISOString() ?? null,
    runsIn: tool.runsIn,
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
