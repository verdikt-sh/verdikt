import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { flowConversationStarted } from "@repo/host/command/flow-conversation";
import { flowPlace } from "@repo/host/command/flow-place";
import { sessionChoices } from "@repo/host/command/session-choices";
import { startingCall } from "@repo/host/command/session-starting";

export class ToolWriteRunner implements CommandRunner<"tool write"> {
  public async plan({
    words: { name, request },
    options,
    line,
    at,
  }: RunnerInput<"tool write">): Promise<CommandPlan> {
    const { repoId } = await flowPlace(at, { ...options, what: "tool" });
    const choices = await sessionChoices(at, options);
    const id = at.mint();
    const sessionId = at.mint();
    return {
      kind: "do",
      calls: [
        planned("task.writeTool", {
          input: {
            purpose: "new",
            id,
            repoId,
            name,
            request,
            session: { id: sessionId, ...choices },
          },
          about: { title: name, id, detail: `Request: ${request}` },
        }),
        startingCall(sessionId),
      ],
      after: (answers) =>
        Promise.resolve(flowConversationStarted(answers, line)),
    };
  }
}
