import type { RepoBranch, StartBranch } from "@repo/sdk";

import { matching } from "~/lib/name-matching";

type BranchGroup = { label: string; branches: RepoBranch[] };

export type FoundBranches = { groups: BranchGroup[]; hidden: number };

const SHOWN_AT_MOST = 200;

const PLACES = [
  { place: "remote", label: "On the remote" },
  { place: "local", label: "On this computer, committed work only" },
] as const;

export function defaultOf(branches: readonly RepoBranch[]): RepoBranch | null {
  return branches.find(({ isDefault }) => isDefault) ?? null;
}

export function startBranchOf({
  isDefault,
  ref,
  name,
}: RepoBranch): StartBranch | null {
  return isDefault ? null : { ref, name };
}

export function foundBranches(
  branches: readonly RepoBranch[],
  typed: string,
): FoundBranches {
  const ordered = [
    ...branches.filter(({ isDefault }) => isDefault),
    ...branches.filter(({ isDefault }) => !isDefault),
  ];
  const found = matching(ordered, typed.trim());
  const placed = PLACES.flatMap(({ place }) =>
    found.filter((branch) => branch.place === place),
  );
  const shown = placed.slice(0, SHOWN_AT_MOST);
  return {
    groups: PLACES.map(({ place, label }) => ({
      label,
      branches: shown.filter((branch) => branch.place === place),
    })).filter((group) => group.branches.length > 0),
    hidden: placed.length - shown.length,
  };
}
