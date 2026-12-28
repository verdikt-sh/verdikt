import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { afterEachChange } from "@repo/host/command/command-watch";
import { SessionFollowing } from "@repo/host/command/session-following";
import { sessionTable } from "@repo/host/command/session-text";

export class SessionListRunner implements CommandRunner<"session list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"session list">): Promise<CommandPlan> {
    const { host, names, signal } = at;
    const task =
      shared.task === null ? null : await names.find("task", shared.task);
    const following = new SessionFollowing(at);
    const read = async (): Promise<CommandOutput> => {
      const found = (await following.everyOne()).filter(
        (one) => task === null || one.task.id === task.id,
      );
      return {
        data: {
          sessions: found.map(({ session, task: { id, title } }) => ({
            ...session,
            taskId: id,
            taskTitle: title,
          })),
        },
        text: sessionTable(found),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const changes = await Promise.all([
      host.session.watchStatuses(undefined, { signal }),
      host.session.watchTitles(undefined, { signal }),
      host.task.watchRunning(undefined, { signal }),
    ]);
    return { kind: "watch", pieces: afterEachChange({ changes, read }) };
  }
}
