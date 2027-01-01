import { isProtectedName, PROTECTED_NAMES } from "@repo/sdk/rule-pattern";

const BARE_REPOSITORY = ["HEAD", "objects", "refs"] as const;

export const NAMES_THAT_PROTECT: readonly string[] = [
  ...PROTECTED_NAMES,
  ...BARE_REPOSITORY,
];

export { isProtectedName };

export function holdsProtected(names: readonly string[]): boolean {
  return (
    names.some(isProtectedName) ||
    BARE_REPOSITORY.every((name) => names.includes(name))
  );
}
