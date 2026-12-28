import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { afterEachChange } from "@repo/host/command/command-watch";
import { RunListing } from "@repo/host/command/run-listing";

export class RunWatchRunner implements CommandRunner<"run watch"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"run watch">): Promise<CommandPlan> {
    const listing = new RunListing(at);
    await listing.tasks({ word: shared.task, all: false });
    const changes = [
      await at.host.flow.watchRuns(undefined, { signal: at.signal }),
    ];
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes,
        read: async () =>
          listing.read(await listing.tasks({ word: shared.task, all: false })),
      }),
    };
  }
}
