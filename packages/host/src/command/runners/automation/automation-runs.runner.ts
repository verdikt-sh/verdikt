import {
  AutomationNames,
  RUNS_A_PAGE,
} from "@repo/host/command/automation-names";
import { momentText, occurrenceText } from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { quoted, shellWord, table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { Occurrence } from "@repo/sdk";

const STARTED_BY: Readonly<Record<Occurrence["trigger"], string>> = {
  schedule: "schedule",
  "catch-up": "late",
  manual: "you",
  event: "event",
};

export function runTable(
  occurrences: readonly Occurrence[],
  none: string,
): string {
  return table(occurrences, {
    none,
    columns: [
      { head: "when", cell: ({ namedAt }) => momentText(namedAt), whole: true },
      { head: "by", cell: ({ trigger }) => STARTED_BY[trigger] },
      { head: "about", cell: ({ event }) => event?.title ?? null },
      { head: "became", cell: occurrenceText },
      {
        head: "task",
        cell: ({ task }) => (task === null ? null : shortIdOf(task.id)),
      },
    ],
  });
}

export class AutomationRunsRunner implements CommandRunner<"automation runs"> {
  public async plan({
    words,
    options,
    at: { host },
    at,
  }: RunnerInput<"automation runs">): Promise<CommandPlan> {
    const { automation, queued } = await new AutomationNames(at).detail(
      words.automation,
    );
    const { id, name, reading } = automation;
    const occurrences: Occurrence[] = [];
    let page: OutputAt<"automation.occurrences">;
    let after: OutputAt<"automation.occurrences">["next"] = null;
    do {
      page = await host.automation.occurrences({
        automationId: id,
        after,
        limit: RUNS_A_PAGE,
      });
      occurrences.push(...page.occurrences);
      after = page.next;
    } while (options.all && after !== null);
    const { total } = page;
    const unlisted = (reading?.queued ?? 0) - queued.length;
    return show(
      { queued, occurrences, total },
      [
        runTable(
          [...queued.toReversed(), ...occurrences],
          `${quoted(name)} never ran.`,
        ),
        ...(unlisted > 0 ? [`${String(unlisted)} more queued.`] : []),
        ...(total > occurrences.length
          ? [
              `${String(total - occurrences.length)} older: verdikt automation runs ${shellWord(name)} --all --json`,
            ]
          : []),
      ].join("\n"),
    );
  }
}
