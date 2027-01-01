import { foldedPath } from "@repo/core/libs/fs/folded-path";
import type { GitExecutableClient } from "@repo/core/modules/git/adapters/git/git-executable.client";
import { nulList } from "@repo/core/modules/git/adapters/git/git-index.client";
import {
  pathsIn,
  succeeded,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  GitIgnoredPort,
  GitPathsInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";

const LIST_TIMEOUT_MS = 60_000;
const LIST_MAX_BYTES = 32 * 1024 * 1024;
const PATHS_AT_ONCE = 500;
const NONE_IGNORED_EXIT = 1;
const NEVER_MAGIC = "./";

function withFolders(tracked: readonly string[]): ReadonlySet<string> {
  const held = new Set<string>();
  for (const path of tracked) {
    let own = foldedPath(path);
    while (own !== "" && !held.has(own)) {
      held.add(own);
      own = own.slice(0, Math.max(0, own.lastIndexOf("/")));
    }
  }
  return held;
}

type InternalGit = Pick<GitExecutableClient, "internal">;

export class GitIgnoredClient implements GitIgnoredPort {
  public constructor(private readonly executable: InternalGit) {}

  public async list(repo: GitRepositoryInput): Promise<string[] | null> {
    const listed = await this.listed(repo, [
      "--others",
      "--ignored",
      "--directory",
    ]);
    if (listed === null) {
      return null;
    }
    const ignored = await this.among({ ...repo, paths: listed });
    return ignored && listed.filter((path) => ignored.has(path));
  }

  public seen(repo: GitRepositoryInput): Promise<string[] | null> {
    return this.listed(repo, ["--cached", "--others"]);
  }

  public async among({
    git,
    root,
    paths,
  }: GitPathsInput): Promise<Set<string> | null> {
    const ignored = new Set<string>();
    if (paths.length === 0) {
      return ignored;
    }
    const tracked = await this.listed({ git, root }, ["--cached"]);
    if (tracked === null) {
      return null;
    }
    const held = withFolders(tracked);
    for (let at = 0; at < paths.length; at += PATHS_AT_ONCE) {
      const some = await this.ignoredAmong(
        { git, root },
        paths.slice(at, at + PATHS_AT_ONCE),
      );
      if (some === null) {
        return null;
      }
      for (const path of some) {
        if (!held.has(foldedPath(path.replace(/\/$/u, "")))) {
          ignored.add(path);
        }
      }
    }
    return ignored;
  }

  private async ignoredAmong(
    { git, root }: GitRepositoryInput,
    paths: readonly string[],
  ): Promise<string[] | null> {
    const ran = await this.executable.internal(
      { git, args: ["check-ignore", "-z", "--stdin"], cwd: root },
      {
        input: nulList(paths.map((path) => `${NEVER_MAGIC}${path}`)),
        timeoutMs: LIST_TIMEOUT_MS,
        maxBytes: LIST_MAX_BYTES,
      },
    );
    if (!succeeded(ran)) {
      return ran.exit.code === NONE_IGNORED_EXIT &&
        !ran.timedOut &&
        !ran.truncated
        ? []
        : null;
    }
    return pathsIn(ran).map((shown) => shown.slice(NEVER_MAGIC.length));
  }

  private async listed(
    { git, root }: GitRepositoryInput,
    flags: readonly string[],
  ): Promise<string[] | null> {
    const ran = await this.executable.internal(
      {
        git,
        args: ["ls-files", "-z", "--exclude-standard", ...flags],
        cwd: root,
      },
      { timeoutMs: LIST_TIMEOUT_MS, maxBytes: LIST_MAX_BYTES },
    );
    return succeeded(ran) ? pathsIn(ran) : null;
  }
}
