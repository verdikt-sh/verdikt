import { rm } from "node:fs/promises";

import type {
  GitCommitRuns,
  WriteCall,
} from "@repo/core/modules/git/adapters/git/git-commit.client";
import { stagedEntries } from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import {
  CHANGE_DATE_TRUSTED,
  type GitIndexClient,
  indexApart,
  nulList,
} from "@repo/core/modules/git/adapters/git/git-index.client";
import { WRITE_TIMEOUT_MS } from "@repo/core/modules/git/adapters/git/git-nested.client";
import {
  literalPath,
  pathsIn,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  GitRepositoryInput,
  GitSnapshotInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const NO_CACHED_LISTING = ["-c", "core.untrackedCache=false"];
const ATTRIBUTE_FILES = ":(top,glob,icase)**/.gitattributes";

export class GitSnapshotTreeClient {
  public constructor(
    private readonly runs: GitCommitRuns,
    private readonly write: (
      repo: GitRepositoryInput,
      call: string[] | WriteCall,
    ) => Promise<RunOutput>,
    private readonly indexes: GitIndexClient,
  ) {}

  public async fullTreeOf(
    input: GitSnapshotInput,
    index: string,
  ): Promise<string | null> {
    const env = indexApart(index);
    const overrides = await this.runs.filters({
      git: input.git,
      args: ["add"],
      cwd: input.root,
    });
    if (await this.indexes.copiedWhereSure(input, { index, overrides })) {
      const tree = await this.treeOf(input, {
        env,
        known: true,
        overrides: [...CHANGE_DATE_TRUSTED, ...NO_CACHED_LISTING],
      });
      if (tree !== null && (await this.rewritesAlike(input, tree))) {
        return tree;
      }
    }
    await rm(index, { force: true });
    return this.treeOf(input, { env, known: false });
  }

  public async treeOf(
    input: GitSnapshotInput,
    {
      env,
      known,
      looksEverywhere = false,
      leftOut = [],
      overrides = [],
    }: {
      env: Record<string, string>;
      known: boolean;
      looksEverywhere?: boolean;
      leftOut?: readonly string[];
      overrides?: string[];
    },
  ): Promise<string | null> {
    const onlyStaged = await this.onlyStaged(input, { env, leftOut });
    if (onlyStaged === null) {
      return null;
    }
    const read = await this.write(input, {
      args: ["read-tree", ...(known ? ["--reset"] : []), input.parent],
      env,
    });
    if (!this.runs.isDone(input, { command: "read-tree", ran: read })) {
      return null;
    }
    const added = await this.filtered(input, {
      args: ["add", "-A", ...(looksEverywhere ? ["--sparse"] : [])],
      overrides: looksEverywhere ? CHANGE_DATE_TRUSTED : overrides,
      env,
    });
    if (
      !added ||
      !(await this.addedToo(input, env)) ||
      !(await this.putBack(input, { entries: onlyStaged, env }))
    ) {
      return null;
    }
    const tree = await this.write(input, { args: ["write-tree"], env });
    return this.runs.isDone(input, { command: "write-tree", ran: tree })
      ? text(tree.output)
      : null;
  }

  private async rewritesAlike(
    { parent, ...repo }: GitSnapshotInput,
    tree: string,
  ): Promise<boolean> {
    const changed = await this.write(repo, [
      "diff-tree",
      "-r",
      "--name-only",
      "-z",
      parent,
      tree,
      "--",
      ATTRIBUTE_FILES,
    ]);
    return succeeded(changed) && changed.output.length === 0;
  }

  private async onlyStaged(
    { parent, ...repo }: GitSnapshotInput,
    {
      env,
      leftOut,
    }: { env: Record<string, string>; leftOut: readonly string[] },
  ): Promise<Uint8Array | null> {
    if (leftOut.length === 0) {
      return new Uint8Array();
    }
    const staged = await this.write(repo, {
      args: [
        "diff-index",
        "--cached",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        "-z",
        parent,
      ],
      env,
    });
    return this.runs.isDone(repo, { command: "diff-index", ran: staged })
      ? stagedEntries(staged.output, leftOut)
      : null;
  }

  private async putBack(
    repo: GitRepositoryInput,
    { entries, env }: { entries: Uint8Array; env: Record<string, string> },
  ): Promise<boolean> {
    return (
      entries.length === 0 ||
      this.runs.isDone(repo, {
        command: "update-index",
        ran: await this.write(repo, {
          args: ["update-index", "--add", "-z", "--index-info"],
          input: entries,
          env,
        }),
      })
    );
  }

  private async addedToo(
    { whole, folders, ...input }: GitSnapshotInput,
    env: Record<string, string>,
  ): Promise<boolean> {
    const ignored = whole?.ignored ?? [];
    const added =
      ignored.length === 0 ||
      (await this.filtered(input, {
        args: ["add", "--force", "--sparse", "--", ...ignored.map(literalPath)],
        env,
      }));
    return (
      added &&
      (folders === undefined ||
        folders.length === 0 ||
        this.foldersAdded(input, { folders, env }))
    );
  }

  private async foldersAdded(
    repo: GitRepositoryInput,
    {
      folders,
      env,
    }: { folders: readonly string[]; env: Record<string, string> },
  ): Promise<boolean> {
    const listed = await this.write(repo, {
      args: ["ls-files", "-z", "--others", "--", ...folders.map(literalPath)],
      env,
    });
    const files = pathsIn(listed).filter((path) => !path.endsWith("/"));
    return (
      this.runs.isDone(repo, { command: "ls-files", ran: listed }) &&
      (files.length === 0 ||
        this.filtered(repo, {
          args: ["update-index", "--add", "-z", "--stdin"],
          input: nulList(files),
          env,
        }))
    );
  }

  private async filtered(
    repo: GitRepositoryInput,
    { args, overrides = [], ...options }: WriteCall,
  ): Promise<boolean> {
    const invocation = { git: repo.git, args, cwd: repo.root };
    const ran = await this.runs.run(invocation, {
      timeoutMs: WRITE_TIMEOUT_MS,
      ...options,
      overrides: [...(await this.runs.filters(invocation)), ...overrides],
    });
    return this.runs.isDone(repo, { command: args[0] ?? "git", ran });
  }
}
