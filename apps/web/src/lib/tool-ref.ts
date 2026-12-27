import type { ToolGroups, ToolSummary } from "@repo/sdk";

export type ToolRef = { repoId: string | null; name: string };

export type ListedTool = {
  tool: ToolSummary;
  repoId: string | null;
};

export type ToolSearch = { repo?: string };

export type ToolEditSearch = ToolSearch & { conversation?: string };

type ToolAddress = { name: string; repo: string | undefined };

const PERSONAL = "personal";

const listedByGroups = new WeakMap<ToolGroups, readonly ListedTool[]>();

export function toolKeyOf({ repoId, name }: ToolRef): string {
  return `${repoId ?? ""}:${name}`;
}

export function listedToolsOf(groups: ToolGroups): readonly ListedTool[] {
  const known = listedByGroups.get(groups);
  if (known !== undefined) return known;
  const listed = [
    ...groups.groups.flatMap(({ repoId, tools }) =>
      tools.map((tool) => ({ tool, repoId })),
    ),
    ...groups.personal.map((tool) => ({ tool, repoId: null })),
  ];
  listedByGroups.set(groups, listed);
  return listed;
}

export function toolsSeenFrom(
  groups: ToolGroups,
  repoId: string | null,
): readonly ListedTool[] {
  const listed = listedToolsOf(groups);
  const personal = listed.filter((one) => one.repoId === null);
  const inOrder =
    repoId === null
      ? [...personal, ...listed]
      : [...listed.filter((one) => one.repoId === repoId), ...personal];
  const byName = new Map<string, ListedTool>();
  for (const one of inOrder) {
    if (!byName.has(one.tool.name)) byName.set(one.tool.name, one);
  }
  return [...byName.values()];
}

export function toolSearchOf({ tool, repoId }: ListedTool): ToolSearch {
  if (repoId !== null) return { repo: repoId };
  return tool.hiddenIn.length === 0 ? {} : { repo: PERSONAL };
}

export function toolSearchIn(repoId: string | null): ToolSearch {
  return { repo: repoId ?? PERSONAL };
}

export function isInToolSearch(
  repoId: string | null,
  repo: string | undefined,
): boolean {
  return repo === undefined || repo === (repoId ?? PERSONAL);
}

export function toolAt(
  groups: ToolGroups,
  { name, repo }: ToolAddress,
): ListedTool | null {
  const named = listedToolsOf(groups).filter(({ tool }) => tool.name === name);
  if (repo === undefined) return named[0] ?? null;
  const repoId = repo === PERSONAL ? null : repo;
  return named.find((listed) => listed.repoId === repoId) ?? null;
}

export function validateToolSearch({
  repo,
}: Record<string, unknown>): ToolSearch {
  return typeof repo === "string" && repo !== "" ? { repo } : {};
}

export function validateToolEditSearch(
  search: Record<string, unknown>,
): ToolEditSearch {
  const { conversation } = search;
  return {
    ...validateToolSearch(search),
    ...(typeof conversation === "string" && conversation !== ""
      ? { conversation }
      : {}),
  };
}
