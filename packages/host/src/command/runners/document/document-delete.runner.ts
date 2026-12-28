import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";

export class DocumentDeleteRunner implements CommandRunner<"document delete"> {
  public async plan({
    words,
    shared,
    at: { host, names },
  }: RunnerInput<"document delete">): Promise<CommandPlan> {
    const { id: taskId } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const found = await Promise.all(
      words.document.map((word) =>
        names.find("document", { word, scope: { taskId } }),
      ),
    );
    const [{ documents }, { tasks }] = await Promise.all([
      host.document.list({ taskId }),
      host.task.list(),
    ]);
    if ((tasks.find(({ id }) => id === taskId)?.pickedUp ?? null) !== null) {
      throw new CommandRefusal({
        code: "DOCUMENT.NOT_DELETABLE",
        message:
          "The documents of a task you picked up belong to its member: none is deleted here.",
      });
    }
    const kept = new Set(
      documents.flatMap(({ path, initialPrompt }) =>
        initialPrompt ? [path] : [],
      ),
    );
    const prompt = found.find(({ id }) => kept.has(id));
    if (prompt !== undefined) {
      throw new CommandRefusal({
        code: "DOCUMENT.NOT_DELETABLE",
        message: `${quoted(prompt.title)} is the first prompt of this task: it stays. Nothing was deleted.`,
      });
    }
    const once = [...new Map(found.map((one) => [one.id, one])).values()];
    const [title = null, ...others] = once.map((one) => one.title);
    return {
      kind: "do",
      calls: [
        planned("document.delete", {
          input: { taskId, paths: once.map(({ id }) => id) },
          about: { title, others },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { done: once.map((one) => ({ id: one.id, title: one.title })) },
          text: `Deleted ${once.map((one) => quoted(one.title)).join(", ")}.`,
        }),
    };
  }
}
