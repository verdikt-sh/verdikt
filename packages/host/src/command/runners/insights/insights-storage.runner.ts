import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { periodOf } from "@repo/host/command/insights-filters";
import {
  storageBreakdownText,
  storageText,
} from "@repo/host/command/insights-text";

export class InsightsStorageRunner implements CommandRunner<"insights storage"> {
  public async plan({
    options,
    shared,
    at,
  }: RunnerInput<"insights storage">): Promise<CommandPlan> {
    const period = periodOf(options.period);
    const { id: orgId } = await at.names.organization(shared.organization);
    const read = await at.host.insights.storage({ orgId, period });
    if (!options.whose) {
      return show(read, storageText(read));
    }
    const breakdown = await at.host.insights.storageBreakdown({ orgId });
    return show(
      { ...read, breakdown },
      `${storageText(read)}\n\n${storageBreakdownText(breakdown)}`,
    );
  }
}
