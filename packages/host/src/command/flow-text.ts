import { CommandRefusal } from "@repo/host/command/command-refusal";
import { diffText } from "@repo/host/command/script-review";
import type { FlowComparison } from "@repo/sdk";

export function flowGone(): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.FLOW_GONE",
    message: "This flow is not here any more.",
    help: "verdikt flow list",
  });
}

export function comparisonText({ steps, count }: FlowComparison): string {
  const changed = steps.filter(
    ({ change, linkChanged }) => change !== "same" || linkChanged,
  );
  if (changed.length === 0) {
    return "no step changed.";
  }
  return [
    `${String(count.added)} step${count.added === 1 ? "" : "s"} added, ${String(count.changed)} changed, ${String(count.removed)} removed, ${String(count.linksChanged)} link${count.linksChanged === 1 ? "" : "s"} changed.`,
    ...changed.map(({ id, change, next, diff }) => {
      const links = next.flatMap(({ change: moved, answer, to }) =>
        moved === "same"
          ? []
          : [
              `${moved === "added" ? "+" : "-"} then ${answer === null ? "" : `${answer}: `}${to ?? "end"}`,
            ],
      );
      return [
        `${id}: ${change === "same" ? "link changed" : change}`,
        ...(diff.added + diff.removed === 0 ? [] : [diffText(diff)]),
        ...links,
      ].join("\n");
    }),
  ].join("\n\n");
}
