import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { flowConversationStarted } from "@repo/host/command/flow-conversation";
import { sessionChoices } from "@repo/host/command/session-choices";
import { startingCall } from "@repo/host/command/session-starting";
import { ToolNames } from "@repo/host/command/tool-names";

export class ToolChangeRunner implements CommandRunner<"tool change"> {
  public async plan({
    words: { tool: word, request },
    options,
    line,
    at,
  }: RunnerInput<"tool change">): Promise<CommandPlan> {
    const { repoId, tool } = await new ToolNames(at).find(word, options);
    const choices = await sessionChoices(at, options);
    const id = at.mint();
    const sessionId = at.mint();
    return {
      kind: "do",
      calls: [
        planned("task.writeTool", {
          input: {
            purpose: "change",
            id,
            repoId,
            name: tool.name,
            request,
            session: { id: sessionId, ...choices },
          },
          about: { title: tool.name, id, detail: `Request: ${request}` },
        }),
        startingCall(sessionId),
      ],
      after: (answers) =>
        Promise.resolve(flowConversationStarted(answers, line)),
    };
  }
}
