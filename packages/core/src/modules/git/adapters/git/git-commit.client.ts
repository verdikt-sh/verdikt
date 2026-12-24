import {
  copyFile,
  lstat,
  mkdtemp,
  rm,
  rmdir,
  stat,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import {
  changesOf,
  mergeOf,
  nestedIn,
  takenEntries,
  WORKTREE_START,
} from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import type { GitInternalOptions } from "@repo/core/modules/git/adapters/git/git-executable.client";
import { GitLeftWorkClient } from "@repo/core/modules/git/adapters/git/git-left-work.client";
import {
  lines,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitBetweenInput,
  GitChange,
  GitCommitTreeInput,
  GitMerge,
  GitMergeInput,
  GitRefPrefixInput,
  GitRepositoryInput,
  GitResetHeadInput,
  GitRestoreInput,
  GitRevisionInput,
  GitSetRefInput,
  GitSnapshotInput,
  GitTakePathsInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export interface GitCommitRuns {
  run(
    invocation: GitReadInvocation,
    options: GitInternalOptions,
  ): Promise<RunOutput>;
  filters(invocation: GitReadInvocation): Promise<string[]>;
}

const WRITE_TIMEOUT_MS = 120_000;
const LIST_MAX_BYTES = 16 * 1024 * 1024;

const SNAPSHOT_AUTHOR = {
  GIT_AUTHOR_NAME: "Verdikt",
  GIT_AUTHOR_EMAIL: "verdikt@verdikt.invalid",
  GIT_COMMITTER_NAME: "Verdikt",
  GIT_COMMITTER_EMAIL: "verdikt@verdikt.invalid",
};

const encoder = new TextEncoder();

function literal(path: string): string {
  return `:(literal)${path}`;
}

async function isMade(path: string): Promise<"made" | "missing" | "unknown"> {
  try {
    await lstat(path);
    return "made";
  } catch (error) {
    return isMissing(error) ? "missing" : "unknown";
  }
}

type WriteCall = Omit<GitInternalOptions, "timeoutMs" | "maxBytes"> & {
  args: string[];
};

function nulList(paths: readonly string[]): Uint8Array {
  return encoder.encode(paths.map((path) => `${path}\0`).join(""));
}

export class GitCommitClient {
  private readonly leftWork = new GitLeftWorkClient((repo, call) =>
    this.write(repo, call),
  );

  public constructor(private readonly runs: GitCommitRuns) {}

  public async snapshot(input: GitSnapshotInput): Promise<string | null> {
    const folder = await mkdtemp(join(tmpdir(), "verdikt-index-"));
    try {
      const index = join(folder, "index");
      const env = { GIT_INDEX_FILE: index };
      const known =
        input.fromIndex === true && (await this.copiedIndex(input, index));
      const tree = await this.treeOf(input, { env, known });
      if (
        tree === null ||
        (input.whole !== undefined &&
          !(await this.nestedAreElsewhere(input, tree)))
      ) {
        return null;
      }
      const lost =
        input.whole === undefined
          ? []
          : await this.leftWork.lostTips(input, input.parent);
      if (lost === null) {
        return null;
      }
      const ran = await this.write(input, [
        "commit-tree",
        "--no-gpg-sign",
        tree,
        ...[input.parent, ...lost].flatMap((parent) => ["-p", parent]),
        "-m",
        input.message,
      ]);
      return succeeded(ran) ? text(ran.output) : null;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  public async commitTree({
    tree,
    parent,
    message,
    ...repo
  }: GitCommitTreeInput): Promise<string | null> {
    const ran = await this.write(repo, [
      "commit-tree",
      "--no-gpg-sign",
      tree,
      "-p",
      parent,
      "-m",
      message,
    ]);
    return succeeded(ran) ? text(ran.output) : null;
  }

  public async setRef({
    ref,
    commit,
    ...repo
  }: GitSetRefInput): Promise<boolean> {
    return succeeded(await this.write(repo, ["update-ref", ref, commit]));
  }

  public async deleteRefs({
    prefix,
    ...repo
  }: GitRefPrefixInput): Promise<boolean> {
    const listed = await this.write(repo, [
      "for-each-ref",
      "--format=%(refname)",
      prefix,
    ]);
    if (!succeeded(listed)) {
      return false;
    }
    const refs = lines(listed);
    if (refs.length === 0) {
      return true;
    }
    const commands = refs.map((ref) => `delete ${ref}\n`).join("");
    const ran = await this.write(repo, {
      args: ["update-ref", "--stdin"],
      input: encoder.encode(commands),
    });
    return succeeded(ran);
  }

  public async changesBetween({
    from,
    to,
    ...repo
  }: GitBetweenInput): Promise<GitChange[] | null> {
    const range = ["--no-renames", "-z", from, to, "--"];
    const [nameStatus, numstat] = await Promise.all([
      this.write(repo, ["diff", "--name-status", ...range]),
      this.write(repo, ["diff", "--numstat", ...range]),
    ]);
    if (!succeeded(nameStatus) || !succeeded(numstat)) {
      return null;
    }
    return changesOf({
      nameStatus: nameStatus.output,
      numstat: numstat.output,
    });
  }

  public async mergeTrees({
    base,
    ours,
    theirs,
    ...repo
  }: GitMergeInput): Promise<GitMerge> {
    const ran = await this.write(repo, [
      "merge-tree",
      "--write-tree",
      "-z",
      "--name-only",
      `--merge-base=${base}`,
      ours,
      theirs,
    ]);
    if (ran.truncated || ran.timedOut) {
      return { kind: "failed" };
    }
    return mergeOf({ code: ran.exit.code, output: ran.output });
  }

  public async takePaths({
    tree,
    from,
    paths,
    ...repo
  }: GitTakePathsInput): Promise<string | null> {
    const listed = await this.write(repo, ["ls-tree", "-r", "-z", from]);
    if (!succeeded(listed)) {
      return null;
    }
    const folder = await mkdtemp(join(tmpdir(), "verdikt-index-"));
    const env = { GIT_INDEX_FILE: join(folder, "index") };
    try {
      const read = await this.write(repo, { args: ["read-tree", tree], env });
      const updated = await this.write(repo, {
        args: ["update-index", "--replace", "-z", "--index-info"],
        input: takenEntries({ tree, listed: listed.output, paths }),
        env,
      });
      const written = await this.write(repo, { args: ["write-tree"], env });
      return [read, updated, written].every(succeeded)
        ? text(written.output)
        : null;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  public async writeTree(input: GitBetweenInput): Promise<boolean> {
    const changes = await this.changesBetween(input);
    if (changes === null) {
      return false;
    }
    const written = changes
      .filter(({ change }) => change !== "deleted")
      .map(({ path }) => path);
    const gone = changes
      .filter(({ change }) => change === "deleted")
      .map(({ path }) => path);
    for (const path of gone) {
      await rm(join(input.root, path), { force: true });
      await this.pruned(input.root, dirname(path));
    }
    if (written.length === 0) {
      return true;
    }
    const invocation = {
      git: input.git,
      args: [
        "restore",
        `--source=${input.to}`,
        "--worktree",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
      ],
      cwd: input.root,
    };
    const ran = await this.runs.run(invocation, {
      timeoutMs: WRITE_TIMEOUT_MS,
      overrides: await this.runs.filters(invocation),
      input: nulList(written),
    });
    return succeeded(ran);
  }

  public async restoreFiles({
    commit,
    paths,
    ...repo
  }: GitRestoreInput): Promise<boolean> {
    if (paths.length === 0) {
      return true;
    }
    const args = ["restore", `--source=${commit}`, "--worktree", "--"];
    return succeeded(
      await this.runs.run(
        { git: repo.git, args: [...args, ...paths], cwd: repo.root },
        {},
      ),
    );
  }

  public async resetHead({
    commit,
    ...repo
  }: GitResetHeadInput): Promise<boolean> {
    return succeeded(
      await this.write(repo, ["reset", "--quiet", "--mixed", commit]),
    );
  }

  public async commitOf({
    revision,
    ...repo
  }: GitRevisionInput): Promise<string | null> {
    const ran = await this.write(repo, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${revision}^{commit}`,
    ]);
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async copiedIndex(
    repo: GitRepositoryInput,
    index: string,
  ): Promise<boolean> {
    const found = await this.write(repo, ["rev-parse", "--git-path", "index"]);
    if (!succeeded(found)) {
      return false;
    }
    const from = resolve(repo.root, text(found.output));
    try {
      const { atime, mtimeMs } = await stat(from);
      await copyFile(from, index);
      await utimes(index, atime, Math.floor(mtimeMs / 1000));
      return true;
    } catch (error) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  }

  private async treeOf(
    input: GitSnapshotInput,
    { env, known }: { env: Record<string, string>; known: boolean },
  ): Promise<string | null> {
    const read = await this.write(input, {
      args: ["read-tree", ...(known ? ["--reset"] : []), input.parent],
      env,
    });
    if (!succeeded(read)) {
      return null;
    }
    const invocation = { git: input.git, args: ["add", "-A"], cwd: input.root };
    const added = await this.runs.run(invocation, {
      timeoutMs: WRITE_TIMEOUT_MS,
      overrides: await this.runs.filters(invocation),
      env,
    });
    if (!succeeded(added) || !(await this.addedToo(input, env))) {
      return null;
    }
    const tree = await this.write(input, { args: ["write-tree"], env });
    return succeeded(tree) ? text(tree.output) : null;
  }

  private async addedToo(
    { whole, ...input }: GitSnapshotInput,
    env: Record<string, string>,
  ): Promise<boolean> {
    const ignored = whole?.ignored ?? [];
    if (ignored.length === 0) {
      return true;
    }
    const invocation = {
      git: input.git,
      args: ["add", "--force", "--", ...ignored.map(literal)],
      cwd: input.root,
    };
    return succeeded(
      await this.runs.run(invocation, {
        timeoutMs: WRITE_TIMEOUT_MS,
        overrides: await this.runs.filters(invocation),
        env,
      }),
    );
  }

  private async nestedAreElsewhere(
    { git, root }: GitSnapshotInput,
    tree: string,
  ): Promise<boolean> {
    const listed = await this.write({ git, root }, [
      "ls-tree",
      "-r",
      "-z",
      tree,
    ]);
    if (!succeeded(listed) || listed.truncated) {
      return false;
    }
    for (const path of nestedIn(listed.output)) {
      const nested = join(root, path);
      const at = { git, root: nested };
      const made = await isMade(join(nested, ".git"));
      if (
        made === "unknown" ||
        (made === "made" &&
          !(await this.isElsewhere(
            at,
            await this.startedAt({ git, root }, path),
          )))
      ) {
        return false;
      }
    }
    return true;
  }

  private async startedAt(
    repo: GitRepositoryInput,
    path: string,
  ): Promise<string | null> {
    const ran = await this.write(repo, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${WORKTREE_START}:${path}`,
    ]);
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async isElsewhere(
    nested: GitRepositoryInput,
    start: string | null,
  ): Promise<boolean> {
    const status = {
      git: nested.git,
      args: [
        "status",
        "--porcelain",
        "-z",
        "--ignore-submodules=none",
        "--untracked-files=all",
      ],
      cwd: nested.root,
    };
    const changed = await this.runs.run(status, {
      timeoutMs: WRITE_TIMEOUT_MS,
      maxBytes: LIST_MAX_BYTES,
      overrides: await this.runs.filters(status),
    });
    const known =
      start === null
        ? null
        : await this.commitOf({ ...nested, revision: start });
    const unpushed = await this.leftWork.unpushedTips(nested, known);
    const stash = await this.write(nested, ["for-each-ref", "refs/stash"]);
    return (
      succeeded(changed) &&
      succeeded(stash) &&
      changed.output.length === 0 &&
      unpushed?.length === 0 &&
      stash.output.length === 0
    );
  }

  private async pruned(root: string, folder: string): Promise<void> {
    for (let at = folder; at !== "." && at !== ""; at = dirname(at)) {
      try {
        await rmdir(join(root, at));
      } catch {
        return;
      }
    }
  }

  private write(
    { git, root }: GitRepositoryInput,
    call: string[] | WriteCall,
  ): Promise<RunOutput> {
    const { args, ...options }: WriteCall = Array.isArray(call)
      ? { args: call }
      : call;
    return this.runs.run(
      { git, args, cwd: root },
      {
        timeoutMs: WRITE_TIMEOUT_MS,
        maxBytes: LIST_MAX_BYTES,
        ...options,
        env: { ...SNAPSHOT_AUTHOR, ...options.env },
      },
    );
  }
}
