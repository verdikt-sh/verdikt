import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { callerSaid, callState } from "@repo/host/command/tool-call-text";
import {
  type NamedTool,
  ToolNames,
  type ToolPlaceOptions,
} from "@repo/host/command/tool-names";
import type { ToolCall } from "@repo/sdk";

const SHOWN = 20;

async function callsOf(
  { host }: RunnerPlace,
  { tool, taskId }: { tool: NamedTool | null; taskId: string | null },
): Promise<ToolCall[]> {
  if (taskId !== null) {
    const { calls } = await host.tool.taskCalls({ taskId });
    return calls.filter(
      ({ name, level }) =>
        tool === null || (name === tool.tool.name && level === tool.tool.level),
    );
  }
  if (tool === null) {
    return (await host.tool.lastCalls()).calls.map(({ call }) => call);
  }
  const { name, level } = tool.tool;
  const { calls } = await host.tool.calls({
    repoId: tool.repoId,
    name,
    level,
    limit: SHOWN,
  });
  return calls;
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
    const calls = await callsOf(at, { tool, taskId: task?.id ?? null });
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
