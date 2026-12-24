import { join } from "node:path";

import {
  lines,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  BASE_BRANCHES,
  baseBranchOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitBaseRef,
  GitBetweenInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export interface GitBaseReads {
  read(invocation: GitReadInvocation): Promise<RunOutput>;
}

const REMOTES_PREFIX = "refs/remotes/";
const ORIGIN = `${REMOTES_PREFIX}origin`;
const ORIGIN_HEAD = `${ORIGIN}/HEAD`;

export class GitBaseClient {
  public constructor(private readonly reads: GitBaseReads) {}

  public async baseRef(input: GitRepositoryInput): Promise<GitBaseRef | null> {
    const pointed = await this.pointedBy(input, ["--quiet", ORIGIN_HEAD]);
    const found = pointed?.startsWith(REMOTES_PREFIX)
      ? await this.refAt(input, pointed)
      : null;
    if (found !== null) {
      return found;
    }
    const branch = baseBranchOf(
      await this.originBranches(
        input,
        BASE_BRANCHES.map((name) => `${ORIGIN}/${name}`),
      ),
    );
    return branch === null ? null : this.refAt(input, `${ORIGIN}/${branch}`);
  }

  public async defaultBase(input: GitRepositoryInput): Promise<string | null> {
    return (
      (await this.baseRef(input))?.name ?? (await this.currentBranch(input))
    );
  }

  public async head({ git, root }: GitRepositoryInput): Promise<string | null> {
    const ran = await this.reads.read({
      git,
      args: ["rev-parse", "--verify", "--quiet", "HEAD"],
      cwd: root,
    });
    return succeeded(ran) ? text(ran.output) : null;
  }

  public currentBranch(input: GitRepositoryInput): Promise<string | null> {
    return this.pointedBy(input, ["--quiet", "--short", "HEAD"]);
  }

  public async remoteRefsFolder({
    git,
    root,
  }: GitRepositoryInput): Promise<string | null> {
    const ran = await this.reads.read({
      git,
      args: ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      cwd: root,
    });
    return succeeded(ran) ? join(text(ran.output), ORIGIN) : null;
  }

  public async mergeBase({
    git,
    root,
    from,
    to,
  }: GitBetweenInput): Promise<string | null> {
    const ran = await this.reads.read({
      git,
      args: ["merge-base", from, to],
      cwd: root,
    });
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async pointedBy(
    { git, root }: GitRepositoryInput,
    args: readonly string[],
  ): Promise<string | null> {
    const ran = await this.reads.read({
      git,
      args: ["symbolic-ref", ...args],
      cwd: root,
    });
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async refAt(
    { git, root }: GitRepositoryInput,
    ref: string,
  ): Promise<GitBaseRef | null> {
    const ran = await this.reads.read({
      git,
      args: [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
        `${ref}^{commit}`,
      ],
      cwd: root,
    });
    const [commonDir, commit] = succeeded(ran) ? lines(ran) : [];
    if (commonDir === undefined || commit === undefined) {
      return null;
    }
    return {
      name: ref.slice(REMOTES_PREFIX.length),
      commit,
      refFile: join(commonDir, ref),
    };
  }

  private async originBranches(
    { git, root }: GitRepositoryInput,
    patterns: readonly string[],
  ): Promise<string[]> {
    const ran = await this.reads.read({
      git,
      args: ["for-each-ref", "--format=%(refname)", ...patterns],
      cwd: root,
    });
    return (succeeded(ran) ? lines(ran) : []).map((ref) =>
      ref.slice(ORIGIN.length + 1),
    );
  }
}
