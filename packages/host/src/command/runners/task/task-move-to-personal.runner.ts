import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { audienceName, connectionOf } from "@repo/host/command/task-audience";
import type { ServerConnection } from "@repo/sdk";

const PICKED_UP =
  "If a member picked up this task, their agent stops and they cannot continue it. Their code stays on their computer.";
const COMMENTS =
  "The comments of the members, and your replies in their threads, do not come with it.";
const COPIES_STAY =
  "The copies of its conversations on the server stay until the server is updated.";
const COPIES_MAY_GO =
  "If the server has copies of its conversations, they are deleted once it can do it.";
const COPIES_GO =
  "The copies of its conversations on the server are deleted for good.";

function conversationsSaid(connection: ServerConnection | null): string[] {
  const copies = connection?.copiesConversations ?? null;
  const deletes = connection?.deletesConversations ?? null;
  if (copies === false) {
    return [];
  }
  if (copies === null || deletes === null) {
    return [COPIES_MAY_GO];
  }
  return [deletes ? COPIES_GO : COPIES_STAY];
}

function sharingSaid(connection: ServerConnection | null): string {
  if (connection !== null && connection.incompatibility !== null) {
    return "Sharing is paused: the members still see it until it resumes.";
  }
  return connection?.link === "reachable"
    ? "The members no longer see it."
    : "The server is out of reach: the members still see it until it answers.";
}

export class TaskMoveToPersonalRunner implements CommandRunner<"task move-to-personal"> {
  public async plan({
    words,
    at: { host, names },
  }: RunnerInput<"task move-to-personal">): Promise<CommandPlan> {
    const { id, title } = await names.find("task", words.task);
    const said = `${quoted(title)} (${shortIdOf(id)})`;
    const task = (await liveTasks(host)).find((one) => one.id === id) ?? null;
    if (task === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `${said} is archived. Restore it first.`,
        help: `verdikt task restore ${shortIdOf(id)}`,
      });
    }
    const { orgId } = task;
    if (orgId === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `${said} is already personal: only you see it.`,
        help: `verdikt task show ${shortIdOf(id)}`,
      });
    }
    const [{ membersCommented }, connection, organization] = await Promise.all([
      host.task.moveToPersonalFacts({ taskId: id }),
      connectionOf(host, orgId),
      audienceName(host, orgId),
    ]);
    return {
      kind: "do",
      calls: [
        planned("task.moveToPersonal", {
          input: { taskId: id },
          about: {
            title,
            id,
            detail: [
              `Organization: ${organization}`,
              PICKED_UP,
              ...(membersCommented ? [COMMENTS] : []),
              ...conversationsSaid(connection),
            ].join("\n"),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { taskId: id, organizationId: null, leftOrganizationId: orgId },
          text: `Moved ${said} from ${organization} to personal. ${sharingSaid(connection)}`,
        }),
    };
  }
}
