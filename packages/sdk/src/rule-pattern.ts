export const PROTECTED_NAMES: ReadonlySet<string> = new Set([
  ".git",
  ".verdikt",
]);

export type PatternRefusal =
  | "empty"
  | "only-wildcards"
  | "absolute"
  | "leaves-the-worktree"
  | "protected-folder";

const ABSOLUTE = /^(?:\/|~|[a-z]:)/iu;

const ONLY_WILDCARDS = /^[*?./]*$/u;

export function isProtectedName(name: string): boolean {
  return PROTECTED_NAMES.has(name.toLowerCase());
}

export function patternRefusalOf(pattern: string): PatternRefusal | null {
  const written = pattern.trim();
  if (written === "") {
    return "empty";
  }
  if (ABSOLUTE.test(written)) {
    return "absolute";
  }
  const parts = written.split(/[/\\]/u);
  if (parts.includes("..")) {
    return "leaves-the-worktree";
  }
  if (parts.some(isProtectedName)) {
    return "protected-folder";
  }
  return ONLY_WILDCARDS.test(written) ? "only-wildcards" : null;
}
