import { rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  changesOf,
  mergeOf,
  takenEntries,
} from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import type {
  GitInternalOptions,
  GitSnapshotStep,
} from "@repo/core/modules/git/adapters/git/git-executable.client";
import {
  FULL_INDEX,
  GitIndexClient,
  indexApart,
  nulList,
} from "@repo/core/modules/git/adapters/git/git-index.client";
import { GitLeftWorkClient } from "@repo/core/modules/git/adapters/git/git-left-work.client";
import {
  GitNestedClient,
  LIST_MAX_BYTES,
  WRITE_TIMEOUT_MS,
} from "@repo/core/modules/git/adapters/git/git-nested.client";
import {
  lines,
  literalPath,
  pathsIn,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import { GitSnapshotTreeClient } from "@repo/core/modules/git/adapters/git/git-snapshot-tree.client";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitBetweenInput,
  GitChange,
  GitChangedFilesInput,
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
  isDone(repo: { root: string }, step: GitSnapshotStep): boolean;
}

const SNAPSHOT_AUTHOR = {
  GIT_AUTHOR_NAME: "Verdikt",
  GIT_AUTHOR_EMAIL: "verdikt@verdikt.invalid",
  GIT_COMMITTER_NAME: "Verdikt",
  GIT_COMMITTER_EMAIL: "verdikt@verdikt.invalid",
};

const encoder = new TextEncoder();

interface GitSnapshotTaken {
  commit: string;
  tree: string;
}

export type WriteCall = Omit<GitInternalOptions, "timeoutMs"> & {
  args: string[];
};

export class GitCommitClient {
  private readonly leftWork = new GitLeftWorkClient((repo, call) =>
    this.write(repo, call),
  );

  private readonly indexes = new GitIndexClient((repo, call) =>
    this.write(repo, call),
  );

  private readonly trees: GitSnapshotTreeClient;

  private readonly nested: GitNestedClient;

  public constructor(private readonly runs: GitCommitRuns) {
    this.trees = new GitSnapshotTreeClient(
      runs,
      (repo, call) => this.write(repo, call),
      this.indexes,
    );
    this.nested = new GitNestedClient({
      write: (repo, args) => this.write(repo, args),
      run: runs,
      commitOf: (input) => this.commitOf(input),
      leftWork: this.leftWork,
      indexes: this.indexes,
    });
  }

  public async snapshot(input: GitSnapshotInput): Promise<string | null> {
    const taken = await this.snapshotWithTree(input);
    return taken?.commit ?? null;
  }

  public snapshotWithTree(
    input: GitSnapshotInput,
  ): Promise<GitSnapshotTaken | null> {
    return this.indexes.apart(async (index) => {
      const env = indexApart(index);
      const known =
        input.fromIndex === true && (await this.indexes.copied(input, index));
      const looksEverywhere = known && input.whole !== undefined;
      const leftOut = looksEverywhere
        ? await this.indexes.looksAgain(input, { index })
        : [];
      if (leftOut === null) {
        return null;
      }
      const staged =
        known && input.staged === true
          ? await this.stagedCommit(input, env)
          : [];
      const tree =
        input.fromIndex === true || input.whole !== undefined
          ? await this.trees.treeOf(input, {
              env,
              known,
              looksEverywhere,
              leftOut,
            })
          : await this.trees.fullTreeOf(input, index);
      if (
        tree === null ||
        (input.whole !== undefined &&
          !(await this.nested.areElsewhere(input, tree)))
      ) {
        return null;
      }
      const lost =
        input.whole === undefined
          ? []
          : await this.leftWork.lostTips(input, input.parent);
      const commit =
        lost === null
          ? null
          : await this.committed(input, {
              tree,
              parents: [input.parent, ...staged, ...lost],
              isSnapshot: true,
            });
      return commit === null ? null : { commit, tree };
    });
  }

  public commitTree({
    tree,
    parent,
    message,
    ...repo
  }: GitCommitTreeInput): Promise<string | null> {
    return this.committed(
      { ...repo, message },
      { tree, parents: [parent], isSnapshot: false },
    );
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
    renamed,
    ...repo
  }: GitTakePathsInput): Promise<string | null> {
    const listed = await this.write(repo, ["ls-tree", "-r", "-z", from]);
    if (!succeeded(listed)) {
      return null;
    }
    return this.indexes.apart(async (index) => {
      const env = indexApart(index);
      const read = await this.write(repo, { args: ["read-tree", tree], env });
      const updated = await this.write(repo, {
        args: ["update-index", "--replace", "-z", "--index-info"],
        input: takenEntries({ tree, listed: listed.output, paths, renamed }),
        env,
      });
      const written = await this.write(repo, { args: ["write-tree"], env });
      return [read, updated, written].every(succeeded)
        ? text(written.output)
        : null;
    });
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
      env: FULL_INDEX,
      input: nulList(written.map(literalPath)),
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
        {
          git: repo.git,
          args: [...args, ...paths.map(literalPath)],
          cwd: repo.root,
        },
        {},
      ),
    );
  }

  public async changedFiles({
    commit,
    paths,
    git,
    root,
  }: GitChangedFilesInput): Promise<Set<string> | null> {
    if (paths.length === 0) {
      return new Set();
    }
    const invocation = {
      git,
      args: [
        "diff",
        "--name-only",
        "--no-ext-diff",
        "--no-renames",
        "-z",
        commit,
        "--",
        ...paths.map(literalPath),
      ],
      cwd: root,
    };
    const ran = await this.runs.run(invocation, {
      maxBytes: LIST_MAX_BYTES,
      overrides: await this.runs.filters(invocation),
    });
    return succeeded(ran) ? new Set(pathsIn(ran)) : null;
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

  private async stagedCommit(
    { parent, message, ...repo }: GitSnapshotInput,
    env: Record<string, string>,
  ): Promise<string[]> {
    const written = await this.write(repo, { args: ["write-tree"], env });
    const start = await this.write(repo, ["rev-parse", `${parent}^{tree}`]);
    const tree = text(written.output);
    if (
      !this.runs.isDone(repo, { command: "write-tree", ran: written }) ||
      tree === text(start.output)
    ) {
      return [];
    }
    const commit = await this.committed(
      { ...repo, message: `${message}: index` },
      { tree, parents: [parent], isSnapshot: true },
    );
    return commit === null ? [] : [commit];
  }

  private async committed(
    { message, ...repo }: GitRepositoryInput & { message: string },
    commit: { tree: string; parents: readonly string[]; isSnapshot: boolean },
  ): Promise<string | null> {
    const ran = await this.write(repo, [
      "commit-tree",
      "--no-gpg-sign",
      commit.tree,
      ...commit.parents.flatMap((parent) => ["-p", parent]),
      "-m",
      message,
    ]);
    const isDone = commit.isSnapshot
      ? this.runs.isDone(repo, { command: "commit-tree", ran })
      : succeeded(ran);
    return isDone ? text(ran.output) : null;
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
