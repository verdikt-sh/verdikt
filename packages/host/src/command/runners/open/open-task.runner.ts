import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { appNamed } from "@repo/host/command/open-in-names";

export class OpenTaskRunner implements CommandRunner<"open task"> {
  public async plan({
    words,
    shared,
    at: { host, names },
  }: RunnerInput<"open task">): Promise<CommandPlan> {
    const { id, title } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const app = await appNamed(host, words.app);
    return {
      kind: "do",
      calls: [
        planned("openIn.openTask", {
          input: { taskId: id, itemId: app.id },
          about: { title, id, detail: `App: ${app.title}` },
        }),
      ],
      after: (answers) =>
        Promise.resolve({
          data: answers[0]?.output ?? null,
          text: `Opened ${quoted(title)} in ${app.title}.`,
        }),
    };
  }
}
