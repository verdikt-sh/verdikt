import { CommandRefusal } from "@repo/host/command/command-refusal";
import { diffText } from "@repo/host/command/script-review";
import { runsLine } from "@repo/host/command/variant-names";
import type { ScriptDiff } from "@repo/sdk";

export function variantGone(taskId: string): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.VARIANT_GONE",
    message: "The changes of this variant are not here any more.",
    help: runsLine(taskId),
  });
}

export function variantDiffText(diff: ScriptDiff): string {
  return diff.added + diff.removed === 0 ? "No difference." : diffText(diff);
}
