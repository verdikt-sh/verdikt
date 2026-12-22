import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  changesOf,
  mergeOf,
} from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import type { GitInternalOptions } from "@repo/core/modules/git/adapters/git/git-executable.client";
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

type WriteCall = Omit<GitInternalOptions, "timeoutMs" | "maxBytes"> & {
  args: string[];
};

function nulList(paths: readonly string[]): Uint8Array {
  return encoder.encode(paths.map((path) => `${path}\0`).join(""));
}

export class GitCommitClient {
  public constructor(private readonly runs: GitCommitRuns) {}

  public async snapshot(input: GitSnapshotInput): Promise<string | null> {
    const folder = await mkdtemp(join(tmpdir(), "verdikt-index-"));
    try {
      const env = { GIT_INDEX_FILE: join(folder, "index") };
      const tree = await this.treeOf(input, env);
      if (tree === null) {
        return null;
      }
      const ran = await this.write(input, [
        "commit-tree",
        "--no-gpg-sign",
        tree,
        "-p",
        input.parent,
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

  private async treeOf(
    input: GitSnapshotInput,
    env: Record<string, string>,
  ): Promise<string | null> {
    const read = await this.write(input, {
      args: ["read-tree", input.parent],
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
    if (!succeeded(added)) {
      return null;
    }
    const tree = await this.write(input, { args: ["write-tree"], env });
    return succeeded(tree) ? text(tree.output) : null;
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
