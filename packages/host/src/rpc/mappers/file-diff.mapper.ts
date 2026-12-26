import type { ScriptDiffLine } from "@repo/sdk";
import type { VariantFileChange } from "@repo/sdk/variant";

export const CHANGE_LETTERS: Record<
  "added" | "modified" | "deleted",
  VariantFileChange
> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

export function toDiffLine(line: ScriptDiffLine): ScriptDiffLine {
  return {
    change: line.change,
    before: line.before,
    after: line.after,
    text: line.text,
  };
}
