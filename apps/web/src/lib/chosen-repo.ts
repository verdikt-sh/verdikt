export function chosenRepoOf<Repo extends { id: string }>(
  repos: readonly Repo[],
  lastRepo: string | null,
): Repo | null {
  return repos.find((repo) => repo.id === lastRepo) ?? repos[0] ?? null;
}

export function repoOfFlow<Repo extends { root: string }>(
  repos: readonly Repo[],
  flowId: string,
): Repo | null {
  return (
    repos.find((repo) => flowId.startsWith(`project:${repo.root}:`)) ?? null
  );
}

export function keptRepoOf<Repo extends { id: string }>(
  repos: readonly Repo[],
  { named, lastRepo }: { named: string; lastRepo: string | null },
): Repo | null {
  const wanted = named === "" ? lastRepo : named;
  return wanted === null
    ? (repos[0] ?? null)
    : (repos.find((repo) => repo.id === wanted) ?? null);
}
