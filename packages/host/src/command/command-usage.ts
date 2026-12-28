import type { WordedCard } from "@repo/sdk/commands";

export interface Placeholder {
  readonly name: string;
  readonly many: boolean;
  readonly optional: boolean;
}

const PLACEHOLDER = /^([<[])([^>\].]+)(\.\.\.)?[>\]]$/u;
const OWN_OBJECTS: ReadonlySet<string> = new Set(["task", "session"]);

export function placeholdersOf(usage: string): Placeholder[] {
  return usage.split(" ").flatMap((word) => {
    const [, open, name, dots] = PLACEHOLDER.exec(word) ?? [];
    return name === undefined
      ? []
      : [{ name, many: dots !== undefined, optional: open === "[" }];
  });
}

export function ownObjectOf({ command }: WordedCard): string | null {
  const first = placeholdersOf(command).find(({ optional }) => !optional);
  return first !== undefined && OWN_OBJECTS.has(first.name) ? first.name : null;
}

export function mustBeNamed({ effect, named }: WordedCard): boolean {
  return effect === "ask" || named === true;
}

export function usageOf(card: WordedCard): string {
  const own = mustBeNamed(card) ? null : ownObjectOf(card);
  return own === null
    ? card.command
    : card.command.replace(
        new RegExp(String.raw`<(${own}(?:\.\.\.)?)>`, "u"),
        "[$1]",
      );
}
