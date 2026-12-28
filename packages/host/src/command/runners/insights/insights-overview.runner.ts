import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { insightsFilters } from "@repo/host/command/insights-filters";
import { filtersText, overviewText } from "@repo/host/command/insights-text";

export class InsightsOverviewRunner implements CommandRunner<"insights overview"> {
  public async plan({
    options,
    shared: { organization },
    at,
  }: RunnerInput<"insights overview">): Promise<CommandPlan> {
    const { insights } = at.host;
    if (options.filters) {
      const { id: orgId } = await at.names.organization(organization);
      const choices = await insights.filters({ orgId });
      return show(choices, filtersText(choices));
    }
    const read = await insights.overview(
      await insightsFilters(at, { organization, options }),
    );
    return show(read, overviewText(read));
  }
}
