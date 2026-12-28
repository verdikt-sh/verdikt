import {
  NOT_DOWNLOADED,
  sessionInTask,
  taskOfSession,
} from "@repo/host/command/archived-reading";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class SessionDownloadRunner implements CommandRunner<"session download"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"session download">): Promise<CommandPlan> {
    const session = await sessionInTask(at, {
      word: words.session,
      taskWord: shared.task,
    });
    const { id, title } = session;
    const taskId = await taskOfSession(at, session);
    const inTask =
      session.taskId === null ? "" : ` --task ${shortIdOf(taskId)}`;
    return {
      kind: "do",
      calls: [
        planned("archive.downloadConversation", {
          input: { taskId, sessionId: id },
          about: { title, id },
        }),
      ],
      after: (answers) => {
        const [ended] = answers.flatMap((answer) =>
          isAnswerOf("archive.downloadConversation", answer)
            ? [answer.output.ended]
            : [],
        );
        if (ended !== undefined && ended !== "downloaded") {
          throw new CommandRefusal({
            code: "COMMAND.NOT_DOWNLOADED",
            message: `The conversation of ${quoted(title)} was not downloaded: ${NOT_DOWNLOADED[ended]}.`,
          });
        }
        return Promise.resolve({
          data: { ended: ended ?? null },
          text: `Downloaded the conversation of ${quoted(title)}. Read it: verdikt session conversation ${shortIdOf(id)}${inTask}`,
        });
      },
    };
  }
}
