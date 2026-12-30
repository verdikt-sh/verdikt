import type {
  GitChange,
  GitChangeKind,
  GitConflictFile,
  GitConflictKind,
  GitMerge,
} from "@repo/core/modules/git/adapters/git/git.port";

const KINDS: Readonly<Record<string, GitChangeKind>> = {
  A: "added",
  M: "modified",
  D: "deleted",
  T: "modified",
};

const CONFLICT_EXIT = 1;
const SIDE_NAME = /~[0-9a-f]{40,64}(?:_\d+)?$/u;
const NESTED_REPOSITORY = "160000 ";
const OUR_STAGE = "2";
const THEIR_STAGE = "3";
const CONFLICT_TYPE = "CONFLICT";
const BINARY_TYPE = "CONFLICT (binary)";
const DELETED_TYPE = "CONFLICT (modify/delete)";
const SIMPLE_TYPES: ReadonlySet<string> = new Set([
  "CONFLICT (contents)",
  BINARY_TYPE,
  DELETED_TYPE,
]);

const decoder = new TextDecoder();
const encoder = new TextEncoder();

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

export function takenEntries({
  tree,
  listed,
  paths,
  renamed = new Map(),
}: {
  tree: string;
  listed: Uint8Array;
  paths: readonly string[];
  renamed?: ReadonlyMap<string, string> | undefined;
}): Uint8Array {
  const wanted = new Set(paths);
  const nothing = "0".repeat(tree.length);
  const gone = paths.map((path) => `0 ${nothing}\t${path}`);
  const taken = fieldsOf(listed).filter((entry) => {
    const path = entry.slice(entry.indexOf("\t") + 1);
    return (
      entry !== "" &&
      (wanted.has(path) ||
        paths.some((folder) => path.startsWith(`${folder}/`)))
    );
  });
  const moved = fieldsOf(listed).flatMap((entry) => {
    const tab = entry.indexOf("\t");
    const to = renamed.get(entry.slice(tab + 1)) ?? null;
    return to === null ? [] : [`${entry.slice(0, tab)}\t${to}`];
  });
  return encoder.encode(
    [...gone, ...taken, ...moved].map((entry) => `${entry}\0`).join(""),
  );
}

export function stagedEntries(
  listed: Uint8Array,
  paths: readonly string[],
): Uint8Array {
  const wanted = new Set(paths);
  const fields = fieldsOf(listed);
  const entries: string[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [, mode = "", , object = ""] = (fields[at] ?? "").split(" ");
    const path = fields[at + 1] ?? "";
    if (wanted.has(path)) {
      entries.push(`${mode} ${object}\t${path}\0`);
    }
  }
  return encoder.encode(entries.join(""));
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

interface MergeMessage {
  paths: string[];
  type: string;
}

function messagesOf(fields: readonly string[]): MergeMessage[] {
  const messages: MergeMessage[] = [];
  for (let at = 0; at < fields.length;) {
    const count = countOf(fields[at] ?? "");
    if (count === null) {
      break;
    }
    const paths = fields.slice(at + 1, at + 1 + count);
    messages.push({ paths, type: fields[at + 1 + count] ?? "" });
    at += count + 3;
  }
  return messages.filter(({ type }) => type.startsWith(CONFLICT_TYPE));
}

function kindOf(types: ReadonlySet<string>): GitConflictKind {
  if (types.size === 0 || [...types].some((type) => !SIMPLE_TYPES.has(type))) {
    return "tangled";
  }
  if (types.has(DELETED_TYPE)) {
    return "deleted";
  }
  return types.has(BINARY_TYPE) ? "binary" : "content";
}

function stagesOf(entries: readonly string[]): Map<string, Set<string>> {
  const stages = new Map<string, Set<string>>();
  for (const entry of entries) {
    const tab = entry.indexOf("\t");
    const path = entry.slice(tab + 1);
    const known = stages.get(path) ?? new Set<string>();
    known.add(entry.slice(tab - 1, tab));
    if (entry.startsWith(NESTED_REPOSITORY)) {
      known.add(NESTED_REPOSITORY);
    }
    stages.set(path, known);
  }
  return stages;
}

function conflictFilesOf(
  stages: ReadonlyMap<string, ReadonlySet<string>>,
  messages: readonly MergeMessage[],
): GitConflictFile[] {
  const paths = new Set([
    ...stages.keys(),
    ...messages.flatMap((message) => message.paths),
  ]);
  return [...paths].toSorted().map((path) => {
    const held = stages.get(path) ?? new Set<string>();
    const types = messages
      .filter((message) => message.paths.includes(path))
      .map(({ type }) => type);
    return {
      path,
      name: path.replace(SIDE_NAME, ""),
      kind: held.has(NESTED_REPOSITORY) ? "tangled" : kindOf(new Set(types)),
      ours: held.has(OUR_STAGE),
      theirs: held.has(THEIR_STAGE),
    };
  });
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
  if (!/^[0-9a-f]+$/u.test(tree)) {
    return { kind: "failed" };
  }
  const stages = stagesOf(end === -1 ? rest : rest.slice(0, end));
  const messages = messagesOf(end === -1 ? [] : rest.slice(end + 1));
  const named = [...stages.keys()].flatMap((path) => [
    path,
    path.replace(SIDE_NAME, ""),
  ]);
  return {
    kind: "conflict",
    paths: [...new Set(named)].toSorted(),
    files: conflictFilesOf(stages, messages),
    tree,
  };
}
