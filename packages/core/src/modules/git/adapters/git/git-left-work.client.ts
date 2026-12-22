import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import {
  namedCommitsOf,
  tipsOf,
} from "@repo/core/modules/git/adapters/git/git-left-work.mapper";
import {
  lines,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const NAMED_HEADS = [
  "ORIG_HEAD",
  "MERGE_HEAD",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
  "REBASE_HEAD",
  "MERGE_AUTOSTASH",
];

const HEAD_FILES = [
  "rebase-merge/orig-head",
  "rebase-merge/autostash",
  "rebase-apply/orig-head",
  "rebase-apply/autostash",
];

const REFS_OF_THE_WORKTREE = [
  "refs/worktree/*",
  "refs/bisect/*",
  "refs/rewritten/*",
];

const encoder = new TextEncoder();

export type GitLeftWorkRun = (
  repo: GitRepositoryInput,
  call: { args: string[]; input?: Uint8Array },
) => Promise<RunOutput>;

export class GitLeftWorkClient {
  public constructor(private readonly run: GitLeftWorkRun) {}

  public lostTips(
    repo: GitRepositoryInput,
    kept: string,
  ): Promise<string[] | null> {
    return this.unreached(repo, {
      from: [],
      kept: [
        "--single-worktree",
        ...REFS_OF_THE_WORKTREE.map((refs) => `--exclude=${refs}`),
        "--all",
        kept,
      ],
    });
  }

  public unpushedTips(
    repo: GitRepositoryInput,
    start: string | null,
  ): Promise<string[] | null> {
    return this.unreached(repo, {
      from: ["HEAD", "--branches"],
      kept: ["--remotes", ...(start === null ? [] : [start])],
    });
  }

  private async unreached(
    repo: GitRepositoryInput,
    { from, kept }: { from: string[]; kept: string[] },
  ): Promise<string[] | null> {
    const seen = await this.seenBy(repo);
    if (seen === null) {
      return null;
    }
    const listed = await this.run(repo, {
      args: ["rev-list", "--parents", ...from, "--stdin", "--not", ...kept],
      input: encoder.encode(seen.map((commit) => `${commit}\n`).join("")),
    });
    return succeeded(listed) && !listed.truncated
      ? tipsOf(lines(listed))
      : null;
  }

  private async seenBy(repo: GitRepositoryInput): Promise<string[] | null> {
    const logged = await this.run(repo, {
      args: ["rev-list", "--walk-reflogs", "HEAD"],
    });
    const named = await this.run(repo, {
      args: ["cat-file", "--batch-check"],
      input: encoder.encode(NAMED_HEADS.map((name) => `${name}\n`).join("")),
    });
    const filed = await this.headFiles(repo);
    if (
      !succeeded(logged) ||
      logged.truncated ||
      !succeeded(named) ||
      filed === null
    ) {
      return null;
    }
    return [
      ...new Set([...lines(logged), ...namedCommitsOf(lines(named)), ...filed]),
    ];
  }

  private async headFiles(repo: GitRepositoryInput): Promise<string[] | null> {
    const folder = await this.run(repo, {
      args: ["rev-parse", "--absolute-git-dir"],
    });
    if (!succeeded(folder)) {
      return null;
    }
    const commits: string[] = [];
    for (const file of HEAD_FILES) {
      try {
        const held = await readFile(join(text(folder.output), file), "utf8");
        commits.push(held.trim());
      } catch (error) {
        if (!isMissing(error)) {
          return null;
        }
      }
    }
    return commits.filter((commit) => commit !== "");
  }
}
