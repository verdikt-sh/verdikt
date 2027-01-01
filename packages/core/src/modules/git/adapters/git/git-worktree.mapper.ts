import type {
  AddWorktreeInput,
  GitBranchPlace,
  GitRemoval,
  GitWorktreeEntry,
} from "@repo/core/modules/git/adapters/git/git.port";

const RECORD_END = "\0\0";
const PATH_FIELD = "worktree ";
const HEAD_FIELD = "HEAD";
const NO_COMMIT = /^0+$/u;
const BRANCH_FIELD = "branch refs/heads/";
const DETACHED_BRANCH_FIELD = "branch ";
const LOCKED_FIELD = "locked";
const PRUNABLE_FIELD = "prunable";
const FILTER_SETTINGS = ["clean", "smudge", "process"] as const;

const REMOVAL_REFUSALS: [string, GitRemoval][] = [
  ["contains modified or untracked files", "dirty"],
  ["cannot remove a locked working tree", "locked"],
  ["is not a working tree", "not-registered"],
];

function valueOf(fields: string[], name: string): string | null {
  const field = fields.find(
    (candidate) => candidate === name || candidate.startsWith(`${name} `),
  );
  if (field === undefined) {
    return null;
  }
  return field.slice(name.length + 1);
}

function branchOf(fields: string[]): string | null {
  const field = fields.find((candidate) =>
    candidate.startsWith(DETACHED_BRANCH_FIELD),
  );
  if (field === undefined) {
    return null;
  }
  return field.startsWith(BRANCH_FIELD)
    ? field.slice(BRANCH_FIELD.length)
    : field.slice(DETACHED_BRANCH_FIELD.length);
}

function headOf(fields: string[]): string | null {
  const head = valueOf(fields, HEAD_FIELD);
  return head === null || NO_COMMIT.test(head) ? null : head;
}

function entryOf(record: string, index: number): GitWorktreeEntry | null {
  const fields = record.split("\0");
  const [first] = fields;
  if (first === undefined || !first.startsWith(PATH_FIELD)) {
    return null;
  }
  return {
    path: first.slice(PATH_FIELD.length),
    branch: branchOf(fields),
    head: headOf(fields),
    main: index === 0,
    locked: valueOf(fields, LOCKED_FIELD),
    prunable: valueOf(fields, PRUNABLE_FIELD) !== null,
  };
}

export function entriesOf(printed: string): GitWorktreeEntry[] | null {
  if (!printed.endsWith(RECORD_END)) {
    return null;
  }
  const entries = printed
    .slice(0, -RECORD_END.length)
    .split(RECORD_END)
    .map((record, index) => entryOf(record, index));
  const read = entries.filter((entry) => entry !== null);
  return read.length === entries.length ? read : null;
}

export interface BranchRefs {
  branch: string;
  remotes: string[];
  found: string[];
}

export function branchPlaceOf({
  branch,
  remotes,
  found,
}: BranchRefs): GitBranchPlace | null {
  const refs = new Set(found);
  if (refs.has(`refs/heads/${branch}`)) {
    return "local";
  }
  const holders = remotes.filter((remote) =>
    refs.has(`refs/remotes/${remote}/${branch}`),
  );
  if (holders.length === 0) {
    return null;
  }
  return holders.length === 1 ? "remote" : "ambiguous";
}

export function removalOf(stderr: string): GitRemoval {
  const refusal = REMOVAL_REFUSALS.find(([said]) => stderr.includes(said));
  return refusal === undefined ? "failed" : refusal[1];
}

function driverOf(name: string): string | null {
  const parts = name.split(".");
  return parts.length < 3 ? null : parts.slice(1, -1).join(".");
}

export function filterOverridesOf(printed: string): string[] {
  const drivers = new Set(
    printed
      .split("\0")
      .map(driverOf)
      .filter((driver) => driver !== null),
  );
  return [...drivers].flatMap((driver) => [
    ...FILTER_SETTINGS.flatMap((setting) => [
      "-c",
      `filter.${driver}.${setting}=`,
    ]),
    "-c",
    `filter.${driver}.required=false`,
  ]);
}

const CROSSED =
  /^fatal: (?:failed to read (?:.*\/)?worktrees\/[^/]+\/commondir\b|could not create (?:leading directories|directory) of '(?:.*\/)?worktrees\/[^/']+')/mu;

export function isCrossedByAnotherWorktree(stderr: string): boolean {
  return CROSSED.test(stderr);
}

export function addArgsOf({
  path,
  branch,
  base,
  lockReason,
  create,
  force,
}: AddWorktreeInput): string[] {
  const lock = ["--lock", "--reason", lockReason, ...(force ? ["-f"] : [])];
  if (branch === null) {
    return ["worktree", "add", ...lock, "--detach", path, base];
  }
  return create
    ? ["worktree", "add", "--no-track", ...lock, "-b", branch, path, base]
    : ["worktree", "add", ...lock, path, branch];
}
