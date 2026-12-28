import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import type { SharedGiven } from "@repo/host/command/command-words";
import {
  type FilterOptions,
  insightsFilters,
} from "@repo/host/command/insights-filters";
import {
  commentsText,
  conversationsText,
  loadText,
} from "@repo/host/command/insights-text";

const TEXTS = {
  comments: (read: OutputAt<"insights.comments">) => commentsText(read),
  conversations: (read: OutputAt<"insights.conversations">) =>
    conversationsText(read),
  load: (read: OutputAt<"insights.load">) => loadText(read),
};

interface FiguresInput {
  readonly options: FilterOptions;
  readonly shared: SharedGiven;
  readonly at: RunnerPlace;
}

type Figures = keyof typeof TEXTS;

export class InsightsFiguresRunner
  implements
    CommandRunner<"insights comments">,
    CommandRunner<"insights conversations">,
    CommandRunner<"insights load">
{
  public constructor(private readonly figures: Figures) {}

  public async plan({
    options,
    shared,
    at,
  }: FiguresInput): Promise<CommandPlan> {
    const filters = await insightsFilters(at, {
      organization: shared.organization,
      options,
    });
    const { insights } = at.host;
    if (this.figures === "comments") {
      const read = await insights.comments(filters);
      return show(read, TEXTS.comments(read));
    }
    if (this.figures === "conversations") {
      const read = await insights.conversations(filters);
      return show(read, TEXTS.conversations(read));
    }
    const read = await insights.load(filters);
    return show(read, TEXTS.load(read));
  }
}
