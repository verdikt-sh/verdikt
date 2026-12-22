const COMMIT = "commit";

export function namedCommitsOf(checked: readonly string[]): string[] {
  return checked.flatMap((line) => {
    const [object = "", kind] = line.split(" ");
    return kind === COMMIT ? [object] : [];
  });
}

export function tipsOf(listed: readonly string[]): string[] {
  const commits = listed.map((line) => line.split(" "));
  const parents = new Set(commits.flatMap(([, ...rest]) => rest));
  return commits.flatMap(([commit = ""]) =>
    commit === "" || parents.has(commit) ? [] : [commit],
  );
}
