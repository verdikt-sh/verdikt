import type {
  GitChange,
  GitChangeKind,
  GitMerge,
} from "@repo/core/modules/git/adapters/git/git.port";

const KINDS: Readonly<Record<string, GitChangeKind>> = {
  A: "added",
  M: "modified",
  D: "deleted",
  T: "modified",
};

const CONFLICT_EXIT = 1;
const NESTED_REPOSITORY = "160000 ";

const decoder = new TextDecoder();

function fieldsOf(output: Uint8Array): string[] {
  return decoder.decode(output).split("\0");
}

function countOf(printed: string): number | null {
  return /^\d+$/u.test(printed) ? Number(printed) : null;
}

export const WORKTREE_START = "refs/worktree/verdikt/start";

export function nestedIn(tree: Uint8Array): string[] {
  return fieldsOf(tree).flatMap((entry) => {
    const [kind = "", path] = entry.split("\t");
    return kind.startsWith(NESTED_REPOSITORY) && path !== undefined
      ? [path]
      : [];
  });
}

export function changesOf({
  nameStatus,
  numstat,
}: {
  nameStatus: Uint8Array;
  numstat: Uint8Array;
}): GitChange[] {
  const counts = new Map<
    string,
    { added: number | null; removed: number | null }
  >();
  for (const record of fieldsOf(numstat)) {
    const [added = "", removed = "", path] = record.split("\t");
    if (path !== undefined) {
      counts.set(path, { added: countOf(added), removed: countOf(removed) });
    }
  }
  const fields = fieldsOf(nameStatus);
  const changes: GitChange[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const kind = KINDS[fields[at] ?? ""];
    const path = fields[at + 1] ?? "";
    if (kind !== undefined && path !== "") {
      const counted = counts.get(path) ?? { added: null, removed: null };
      changes.push({ path, change: kind, ...counted });
    }
  }
  return changes;
}

export function mergeOf({
  code,
  output,
}: {
  code: number | null;
  output: Uint8Array;
}): GitMerge {
  const [tree = "", ...rest] = fieldsOf(output);
  if (code === 0 && /^[0-9a-f]+$/u.test(tree)) {
    return { kind: "merged", tree };
  }
  if (code !== CONFLICT_EXIT) {
    return { kind: "failed" };
  }
  const end = rest.indexOf("");
  const paths = end === -1 ? rest : rest.slice(0, end);
  if (!/^[0-9a-f]+$/u.test(tree)) {
    return { kind: "failed" };
  }
  return { kind: "conflict", paths: [...new Set(paths)].toSorted(), tree };
}
