import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import type { LiveScripts } from "@repo/sdk";

async function outputOf(
  { scripts }: LiveScripts,
  { host }: RunnerPlace,
): Promise<CommandOutput> {
  const titles = new Map(
    (await liveTasks(host)).map(({ id, title }) => [id, title]),
  );
  return {
    data: { scripts },
    text: table(scripts, {
      none: "No script runs.",
      columns: [
        { head: "script", cell: ({ script }) => script },
        { head: "task", cell: ({ taskId }) => shortIdOf(taskId) },
        { head: "title", cell: ({ taskId }) => titles.get(taskId) ?? null },
      ],
    }),
  };
}

async function* outputs(
  changes: AsyncIterable<LiveScripts>,
  at: RunnerPlace,
): AsyncGenerator<CommandOutput> {
  for await (const live of changes) {
    yield outputOf(live, at);
  }
}

export class ScriptListRunner implements CommandRunner<"script list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"script list">): Promise<CommandPlan> {
    const changes = await at.host.script.watchLive(undefined, {
      signal: at.signal,
    });
    if (shared.watch) {
      return { kind: "watch", pieces: outputs(changes, at) };
    }
    for await (const live of changes) {
      return { kind: "show", output: await outputOf(live, at) };
    }
    return { kind: "show", output: await outputOf({ scripts: [] }, at) };
  }
}
