import { isArchived } from "@repo/host/command/archived-reading";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { CommentNames } from "@repo/host/command/comment-names";
import { printedFile } from "@repo/host/command/document-bytes";
import { liveTasks } from "@repo/host/command/live-tasks";

type Found = Awaited<ReturnType<CommentNames["document"]>>;

async function placeOf(
  { host }: RunnerPlace,
  { task, path }: Found,
): Promise<string | null> {
  if (task.memberTask) {
    return (await host.team.documentPath({ taskId: task.id, path })).path;
  }
  const every = await liveTasks(host);
  const root = every.find(({ id }) => id === task.id)?.worktree.path ?? null;
  return root === null ? null : `${root.replace(/\/+$/u, "")}/${path}`;
}

export class DocumentReadRunner implements CommandRunner<"document read"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"document read">): Promise<CommandPlan> {
    const names = new CommentNames(at);
    const found = await names.document(
      await names.task(shared.task),
      words.document,
    );
    if (options.path) {
      const path = await placeOf(at, found);
      if (path === null) {
        throw new CommandRefusal({
          code: "COMMAND.DOCUMENT_NOT_HERE",
          message: `"${found.name}" is not on this device.`,
        });
      }
      return show({ path }, path);
    }
    const input = { taskId: found.task.id, path: found.path };
    const { archive, document, team } = at.host;
    if (!found.task.memberTask && (await isArchived(at.host, input.taskId))) {
      return {
        kind: "show",
        output: await printedFile({
          path: found.path,
          asText: async () => (await archive.readDocument(input)).file,
          asBytes: () => archive.readDocumentBytes(input),
        }),
      };
    }
    return {
      kind: "show",
      output: await printedFile({
        path: found.path,
        asText: () =>
          found.task.memberTask
            ? team.readDocument(input)
            : document.read({ taskId: input.taskId, name: found.name }),
        asBytes: () =>
          found.task.memberTask
            ? team.readDocumentBytes(input)
            : document.readBytes(input),
      }),
    };
  }
}
