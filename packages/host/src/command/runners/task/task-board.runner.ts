import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type ReadingHost,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import {
  activityDoing,
  activityFlow,
} from "@repo/host/command/member-activity";
import { shortIdOf } from "@repo/host/command/object-names";

async function board(host: ReadingHost): Promise<CommandOutput> {
  const { members, cards } = await host.team.board();
  const names = new Map(members.map(({ id, name }) => [id, name]));
  const ids = cards.map(({ taskId }) => taskId);
  return {
    data: { members, cards },
    text: table(cards, {
      none:
        members.length === 0
          ? "Verdikt is connected to no organization."
          : "No member has a task here yet.",
      columns: [
        { head: "id", cell: ({ taskId }) => shortIdOf(taskId, ids) },
        { head: "title", cell: ({ title }) => title },
        { head: "member", cell: ({ memberId }) => names.get(memberId) ?? null },
        { head: "doing", cell: ({ activity }) => activityDoing(activity) },
        { head: "flow", cell: ({ activity }) => activityFlow(activity) },
        { head: "documents", cell: ({ documents }) => documents.count },
        { head: "changed", cell: ({ changedAt }) => changedAt },
      ],
    }),
  };
}

export class TaskBoardRunner implements CommandRunner<"task board"> {
  public async plan({
    shared,
    at: { host, signal },
  }: RunnerInput<"task board">): Promise<CommandPlan> {
    const read = (): Promise<CommandOutput> => board(host);
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const { next: after } = await host.team.board();
    const changes = [await host.team.watchBoard({ after }, { signal })];
    return { kind: "watch", pieces: afterEachChange({ changes, read }) };
  }
}
