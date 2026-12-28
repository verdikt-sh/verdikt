import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  audienceName,
  connectionOf,
  copiedSaid,
} from "@repo/host/command/task-audience";

export class TaskMoveToOrganizationRunner implements CommandRunner<"task move-to-organization"> {
  public async plan({
    words,
    options,
    at: { host, names },
  }: RunnerInput<"task move-to-organization">): Promise<CommandPlan> {
    const { id, title } = await names.find("task", words.task);
    const { tasks } = await host.task.list();
    const seenBy = tasks.find((task) => task.id === id)?.orgId ?? null;
    const said = `${quoted(title)} (${shortIdOf(id)})`;
    if (seenBy !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `${said} is already in ${await audienceName(host, seenBy)}. Only a personal task moves to an organization.`,
        help: `verdikt task show ${shortIdOf(id)}`,
      });
    }
    const organization = await names.organization(options.organization);
    const connection = await connectionOf(host, organization.id);
    return {
      kind: "do",
      calls: [
        planned("task.moveToOrganisation", {
          input: { taskId: id, orgId: organization.id },
          about: {
            title,
            id,
            question: `show to every member of ${organization.title} the task`,
            detail: copiedSaid(connection?.copiesConversations ?? null),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { taskId: id, organizationId: organization.id },
          text: `Moved ${said} to ${organization.title}. Take it back: verdikt task move-to-personal ${shortIdOf(id)}`,
        }),
    };
  }
}
