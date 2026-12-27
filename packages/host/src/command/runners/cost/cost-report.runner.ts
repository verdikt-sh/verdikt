import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import {
  costFilters,
  costRange,
  groupOf,
} from "@repo/host/command/cost-groups";
import { costChoicesText, costReportText } from "@repo/host/command/cost-text";
import { PERSONAL } from "@repo/host/command/task-audience";
import type { CostScope } from "@repo/sdk";

export class CostReportRunner implements CommandRunner<"cost report"> {
  public async plan({
    options,
    shared: { organization },
    at,
  }: RunnerInput<"cost report">): Promise<CommandPlan> {
    const by = groupOf(options.by ?? "task");
    const thenBy = options.largest === null ? null : groupOf(options.largest);
    const isMine = organization === null || organization === PERSONAL;
    const scope: CostScope = {
      space: isMine
        ? { kind: "mine" }
        : {
            kind: "organisation",
            orgId: (await at.names.organization(organization)).id,
          },
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      range: costRange(options, new Date()),
    };
    if (options.filters) {
      const choices = await at.host.cost.choices(scope);
      return show(choices, costChoicesText(choices));
    }
    const report = await at.host.cost.report({
      ...scope,
      previous: null,
      by,
      thenBy,
      filters: await costFilters(at, { only: options.only, scope }),
    });
    return show(report, costReportText(report));
  }
}
