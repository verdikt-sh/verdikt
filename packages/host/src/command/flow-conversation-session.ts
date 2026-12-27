import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { CardChecked } from "@repo/host/command/run-possible";
import type { Task } from "@repo/sdk";

export async function refuseFlowConversation({
  calls,
  at,
}: CardChecked): Promise<void> {
  const { flowConversations, toolConversations } = await at.host.task.list();
  const named = new Set(
    calls.map(({ input }): unknown => Reflect.get(Object(input), "sessionId")),
  );
  const holds = ({ task: { sessions } }: { task: Task }): boolean =>
    sessions.some(({ id }) => named.has(id));
  const ofFlow = flowConversations.find(holds)?.task;
  const task = ofFlow ?? toolConversations.find(holds)?.task;
  if (task !== undefined) {
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message: `${quoted(task.title)} is a conversation about a ${ofFlow === undefined ? "tool" : "flow"}: it is put away whole.`,
      help: `verdikt task archive ${shortIdOf(task.id)}`,
    });
  }
}
