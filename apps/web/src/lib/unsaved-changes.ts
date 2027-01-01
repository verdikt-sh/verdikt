import type { Mutation, QueryKey } from "@tanstack/react-query";

export type UnsavedChange = {
  queryKey: QueryKey;
  isSaved?: (signal: AbortSignal) => Promise<boolean>;
};

type UnsavedChanges = (variables: unknown) => readonly UnsavedChange[] | null;

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: { unsavedChanges?: UnsavedChanges };
  }
}

const ANYTHING: readonly UnsavedChange[] = [{ queryKey: [] }];

export const CHANGES_NOTHING = {
  unsavedChanges: (): readonly UnsavedChange[] => [],
};

export function unsavedChangesOf({
  meta,
  state,
}: Mutation): readonly UnsavedChange[] {
  return meta?.unsavedChanges?.(state.variables) ?? ANYTHING;
}
