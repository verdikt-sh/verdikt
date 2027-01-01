import type { CustomRule } from "@repo/sdk";
import { type PatternRefusal, patternRefusalOf } from "@repo/sdk/rule-pattern";

const REFUSED: Record<Exclude<PatternRefusal, "empty">, string> = {
  absolute: "Use a path inside the worktree.",
  "leaves-the-worktree": "“..” is not allowed.",
  "protected-folder": "Verdikt never touches .git or .verdikt.",
  "only-wildcards":
    "This matches everything. Use a name, for example node_modules.",
};

export type TypedRule = Omit<CustomRule, "id"> & { id: string | null };

type PatternProblem = "empty" | { said: string };

export function patternProblem(pattern: string): PatternProblem | null {
  const refusal = patternRefusalOf(pattern);
  return refusal === null || refusal === "empty"
    ? refusal
    : { said: REFUSED[refusal] };
}

export function isRuleTaken(
  rules: readonly CustomRule[],
  typed: TypedRule,
): boolean {
  const pattern = typed.pattern.trim();
  return rules.some(
    (rule) =>
      rule.id !== typed.id &&
      rule.scope === typed.scope &&
      rule.action.type === typed.action.type &&
      rule.pattern === pattern,
  );
}
