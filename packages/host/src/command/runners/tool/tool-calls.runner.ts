import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { audienceIn, audienceNames } from "@repo/host/command/task-audience";
import { callerSaid, callState } from "@repo/host/command/tool-call-text";
import {
  callsOfEverySpace,
  lastCallsOfEverySpace,
  type NamedTool,
  ToolNames,
  type ToolPlaceOptions,
} from "@repo/host/command/tool-names";
import type { ToolCall, ToolCallInSpace } from "@repo/sdk";

const SHOWN = 20;

interface ListedCalls {
  readonly calls: readonly ToolCall[];
  readonly spaces: ReadonlyMap<string, string | null> | null;
}

function inSpaces(calls: readonly ToolCallInSpace[]): ListedCalls {
  return {
    calls,
    spaces: new Map(calls.map(({ id, orgId }) => [id, orgId])),
  };
}

async function callsOf(
  at: RunnerPlace,
  { tool, taskId }: { tool: NamedTool | null; taskId: string | null },
): Promise<ListedCalls> {
  if (taskId !== null) {
    const { calls } = await at.host.tool.taskCalls({ taskId });
    return {
      calls: calls.filter(
        ({ name, level }) =>
          tool === null ||
          (name === tool.tool.name && level === tool.tool.level),
      ),
      spaces: null,
    };
  }
  if (tool === null) {
    return inSpaces(
      (await lastCallsOfEverySpace(at)).map(({ orgId, call }) => ({
        ...call,
        orgId,
      })),
    );
  }
  const { name, level } = tool.tool;
  return inSpaces(
    await callsOfEverySpace(at, {
      repoId: tool.repoId,
      name,
      level,
      limit: SHOWN,
    }),
  );
}

export class ToolCallsRunner implements CommandRunner<"tool calls"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"tool calls">): Promise<CommandPlan> {
    const [tool, task] = await Promise.all([
      words.tool === null ? null : this.toolOf(words.tool, { options, at }),
      shared.task === null ? null : at.names.find("task", shared.task),
    ]);
    const [{ calls, spaces }, audiences] = await Promise.all([
      callsOf(at, { tool, taskId: task?.id ?? null }),
      audienceNames(at.host),
    ]);
    const ids = calls.map(({ id }) => id);
    return show(
      { calls },
      table(calls, {
        none: "No call yet.",
        columns: [
          { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
          { head: "tool", cell: ({ name }) => name },
          { head: "state", cell: callState },
          { head: "by", cell: ({ caller }) => callerSaid(caller) },
          ...(spaces === null || audiences.size === 0
            ? []
            : [
                {
                  head: "organization",
                  cell: ({ id }: ToolCall) =>
                    audienceIn(audiences, spaces.get(id) ?? null),
                  spare: true,
                },
              ]),
          { head: "at", cell: ({ createdAt }) => createdAt },
        ],
      }),
    );
  }

  private toolOf(
    word: string,
    { options, at }: { options: ToolPlaceOptions; at: RunnerPlace },
  ): Promise<NamedTool> {
    return new ToolNames(at).find(word, options);
  }
}
