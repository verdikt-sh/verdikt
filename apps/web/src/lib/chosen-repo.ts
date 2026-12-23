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
