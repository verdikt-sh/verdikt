import { sessionInTask } from "@repo/host/command/archived-reading";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  showVerbatim,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { printable, quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

const SAID_BY = { user: "You", assistant: "Agent" } as const;

export class SessionConversationRunner implements CommandRunner<"session conversation"> {
  public async plan({
    words,
    shared,
    line,
    at,
  }: RunnerInput<"session conversation">): Promise<CommandPlan> {
    const { id, title, taskId } =
      line.ownObject === null
        ? await sessionInTask(at, {
            word: words.session,
            taskWord: shared.task,
          })
        : { ...(await at.names.own("session")), taskId: null };
    const read = await at.host.archive.conversation({ sessionId: id });
    if (read === null) {
      const inTask = taskId === null ? "" : ` --task ${shortIdOf(taskId)}`;
      throw new CommandRefusal({
        code: "COMMAND.NO_CONVERSATION",
        message: `The conversation of ${quoted(title)} is not on this device. When its organization keeps it: verdikt session download ${shortIdOf(id)}${inTask}`,
      });
    }
    return showVerbatim(
      { sessionId: id, title, ...read },
      [
        ...(read.whole ? [] : ["The first messages are left out: it is long."]),
        ...(read.messages.length === 0 ? ["Nothing was said yet."] : []),
        ...read.messages.map(
          ({ from, text }) => `${SAID_BY[from]}:\n${printable(text).trim()}`,
        ),
      ].join("\n\n"),
    );
  }
}
