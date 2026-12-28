import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
  showVerbatim,
} from "@repo/host/command/command-plan";
import { unsentChangeNamed } from "@repo/host/command/unsent-changes";

export class SyncShowRunner implements CommandRunner<"sync show"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"sync show">): Promise<CommandPlan> {
    const { id, orgId } = await unsentChangeNamed(at, words.change);
    const read = await at.host.sync.unsentText({ orgId, id });
    return read.text === null
      ? show(read, "This change has no text to keep.")
      : showVerbatim(read, read.text);
  }
}
