import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { insightsFilters } from "@repo/host/command/insights-filters";
import { frictionsText } from "@repo/host/command/insights-text";

const SEARCH_AT_MOST = 200;

export class InsightsFrictionsRunner implements CommandRunner<"insights frictions"> {
  public async plan({
    options,
    shared: { organization },
    at,
  }: RunnerInput<"insights frictions">): Promise<CommandPlan> {
    const search = options.search ?? "";
    if (search.length > SEARCH_AT_MOST) {
      throw mistyped(
        `--search takes at most ${String(SEARCH_AT_MOST)} characters.`,
        "verdikt help insights frictions",
      );
    }
    const read = await at.host.insights.frictions({
      ...(await insightsFilters(at, { organization, options })),
      search,
    });
    return show(read, frictionsText(read));
  }
}
