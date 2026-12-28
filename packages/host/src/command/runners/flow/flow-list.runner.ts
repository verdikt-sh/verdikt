import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { RepoHere } from "@repo/host/command/repo-here";
import type { FlowEntry } from "@repo/sdk";

const START =
  "Next: verdikt task new '/<flow>' starts one, verdikt flow ready <flow> says what it still needs";

interface ListedFlow {
  readonly entry: FlowEntry;
  readonly from: string;
}

function stateOf({
  problem,
  launchable,
  local,
  deletedLocally,
  notReadyIn,
}: FlowEntry): string {
  if (problem !== null) {
    return "broken";
  }
  if (deletedLocally) {
    return "deleted here";
  }
  if (local !== null) {
    return local.only ? "only local" : "changed here";
  }
  if (notReadyIn.length > 0) {
    return `not ready in ${notReadyIn.map(({ repo }) => repo).join(", ")}`;
  }
  return launchable ? "valid" : "cannot start";
}

export class FlowListRunner implements CommandRunner<"flow list"> {
  public async plan({
    options,
    shared,
    at,
  }: RunnerInput<"flow list">): Promise<CommandPlan> {
    const root =
      options.repo === null
        ? null
        : (await new RepoHere(at).named(options.repo)).root;
    const read = async (): Promise<CommandOutput> => {
      const { groups } = await at.host.flow.groups();
      const shown = groups.filter(
        ({ repoPath }) =>
          root === null || repoPath === null || repoPath === root,
      );
      const startable = shown.some(({ flows }) =>
        flows.some(({ launchable }) => launchable),
      );
      return {
        data: { groups: shown },
        text: [
          table(
            shown.flatMap(({ flows, label }) =>
              flows.map((entry): ListedFlow => ({ entry, from: label })),
            ),
            {
              none: "No flow yet. Write one: verdikt flow write <name> <request>",
              columns: [
                { head: "flow", cell: ({ entry }) => entry.name },
                { head: "from", cell: ({ from }) => from },
                { head: "steps", cell: ({ entry }) => entry.stepCount },
                {
                  head: "inputs",
                  cell: ({ entry }) =>
                    entry.inputs
                      .map(({ name, required }) =>
                        required ? name : `${name}?`,
                      )
                      .join(" "),
                },
                { head: "state", cell: ({ entry }) => stateOf(entry) },
                { head: "does", cell: ({ entry }) => entry.description },
              ],
            },
          ),
          ...(startable ? ["", START] : []),
        ].join("\n"),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const changes = [
      await at.host.flow.watchCatalog(undefined, { signal: at.signal }),
    ];
    return { kind: "watch", pieces: afterEachChange({ changes, read }) };
  }
}
