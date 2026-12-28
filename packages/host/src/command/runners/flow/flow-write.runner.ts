import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { flowConversationStarted } from "@repo/host/command/flow-conversation";
import { FlowNames } from "@repo/host/command/flow-names";
import { flowPlace } from "@repo/host/command/flow-place";
import { sessionChoices } from "@repo/host/command/session-choices";
import { startingCall } from "@repo/host/command/session-starting";

export class FlowWriteRunner implements CommandRunner<"flow write"> {
  public async plan({
    words,
    options,
    line,
    at,
  }: RunnerInput<"flow write">): Promise<CommandPlan> {
    const place = await flowPlace(at, options);
    const from =
      options.from === null
        ? null
        : (await new FlowNames(at).find(options.from)).id;
    const choices = await sessionChoices(at, options);
    const id = at.mint();
    const sessionId = at.mint();
    return {
      kind: "do",
      calls: [
        planned("task.newFlow", {
          input: {
            id,
            ...place,
            name: words.name,
            from,
            request: words.request,
            session: { id: sessionId, ...choices },
          },
          about: { title: words.name, id },
        }),
        startingCall(sessionId),
      ],
      after: (answers) =>
        Promise.resolve(flowConversationStarted(answers, line)),
    };
  }
}
