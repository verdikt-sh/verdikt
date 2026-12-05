import { Injectable } from "@nestjs/common";

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;
const SCP_LIKE = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/u;
const GIT_SUFFIX = /\.git$/u;
const GITHUB_REMOTE_PREFIX = "github.com/";
const GITHUB_URL = "https://github.com";
const ORIGIN_BRANCH_PREFIX = "origin/";
const GITHUB_DEFAULT_BRANCH = "HEAD";

export interface GitHubFile {
  repository: string;
  base: string | null;
  path: string;
}

@Injectable()
export class RepoRemoteDomainService {
  public of(url: string): string | null {
    const located = this.locate(url.trim());
    if (located === null) {
      return null;
    }
    const path = located.path
      .split("/")
      .filter((part) => part !== "")
      .join("/")
      .replace(GIT_SUFFIX, "");
    return located.host === "" || path === ""
      ? null
      : `${located.host.toLowerCase()}/${path}`;
  }

  public gitHubRepositoryOf(remote: string): string | null {
    return remote.startsWith(GITHUB_REMOTE_PREFIX)
      ? remote.slice(GITHUB_REMOTE_PREFIX.length)
      : null;
  }

  public gitHubFileUrl({ repository, base, path }: GitHubFile): string {
    const branch =
      base?.startsWith(ORIGIN_BRANCH_PREFIX) === true
        ? base.slice(ORIGIN_BRANCH_PREFIX.length)
        : GITHUB_DEFAULT_BRANCH;
    return `${GITHUB_URL}/${repository}/blob/${branch}/${path}`;
  }

  private locate(url: string): { host: string; path: string } | null {
    if (SCHEME.test(url)) {
      try {
        const parsed = new URL(url);
        return parsed.protocol === "file:"
          ? null
          : {
              host: parsed.hostname,
              path: decodeURIComponent(parsed.pathname),
            };
      } catch {
        return null;
      }
    }
    const scp = SCP_LIKE.exec(url);
    return scp === null ? null : { host: scp[1] ?? "", path: scp[2] ?? "" };
  }
}
