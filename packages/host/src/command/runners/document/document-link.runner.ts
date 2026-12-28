import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import {
  type CommentedTask,
  CommentNames,
} from "@repo/host/command/comment-names";
import { shortIdOf } from "@repo/host/command/object-names";
import { buildDocUrl } from "@repo/sdk/doc-url";

async function serverOf(
  { host }: RunnerPlace,
  { id: taskId, memberTask }: Pick<CommentedTask, "id" | "memberTask">,
): Promise<string | null> {
  const [{ connections, shown }, { tasks }] = await Promise.all([
    host.server.get(),
    host.task.list(),
  ]);
  const orgId = memberTask
    ? shown
    : (tasks.find(({ id }) => id === taskId)?.orgId ?? null);
  return (
    connections.find((connection) => connection.orgId === orgId)?.server
      .origin ?? null
  );
}

export class DocumentLinkRunner implements CommandRunner<"document link"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"document link">): Promise<CommandPlan> {
    const names = new CommentNames(at);
    const { task, path, name } = await names.document(
      await names.task(shared.task),
      words.document,
    );
    const server = await serverOf(at, task);
    if (server === null) {
      throw new CommandRefusal({
        code: "COMMAND.TASK_PERSONAL",
        message: `${quoted(task.title)} is personal: nobody else can open its documents.`,
        help: `verdikt task move-to-organization ${shortIdOf(task.id)}`,
      });
    }
    const link = buildDocUrl({ server, taskId: task.id, path });
    if (link === null) {
      throw new CommandRefusal({
        code: "COMMAND.LINK_TOO_LONG",
        message: `The name of ${quoted(name)} is too long for a link.`,
      });
    }
    return show({ link }, link);
  }
}
