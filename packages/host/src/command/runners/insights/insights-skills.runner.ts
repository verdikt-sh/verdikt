import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { insightsFilters } from "@repo/host/command/insights-filters";
import { skillsText } from "@repo/host/command/insights-text";

const LEVELS = ["org", "repo"] as const;
const CALLERS = ["person", "flow", "agent"] as const;

function oneOf<Known extends string>(
  asked: string | null,
  { option, known }: { option: string; known: readonly Known[] },
): Known | null {
  if (asked === null) {
    return null;
  }
  const found = known.find((one) => one === asked);
  if (found === undefined) {
    throw mistyped(
      `--${option} takes one of ${known.join(", ")}.`,
      "verdikt help insights skills",
    );
  }
  return found;
}

export class InsightsSkillsRunner implements CommandRunner<"insights skills"> {
  public async plan({
    options,
    shared: { organization },
    at,
  }: RunnerInput<"insights skills">): Promise<CommandPlan> {
    const level = oneOf(options.level, { option: "level", known: LEVELS });
    const caller = oneOf(options.caller, { option: "caller", known: CALLERS });
    const read = await at.host.insights.skills({
      ...(await insightsFilters(at, { organization, options })),
      level,
      caller,
    });
    return show(read, skillsText(read));
  }
}
