import { everyArchived } from "@repo/host/command/archived-tasks";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { objectNamed, shortIdOf } from "@repo/host/command/object-names";

export class SessionRestoreRunner implements CommandRunner<"session restore"> {
  public async plan({
    words,
    at: { host },
  }: RunnerInput<"session restore">): Promise<CommandPlan> {
    const { sessions } = await everyArchived(host);
    const { id, title, taskId } = objectNamed(words.session, {
      kind: "archived session",
      list: "verdikt task list --archived",
      objects: sessions,
    });
    const short = shortIdOf(id);
    return {
      kind: "do",
      calls: [
        planned("session.restore", {
          input: { taskId, sessionId: id },
          about: { title, id },
        }),
      ],
      after: (answers) =>
        Promise.resolve({
          data: answers[0]?.output ?? null,
          text: `Restored ${quoted(title)} (${short}), still off. Turn it on: verdikt session on ${short}. Undo: verdikt session archive ${short}`,
        }),
    };
  }
}
