import { Injectable } from "@nestjs/common";

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;
const SCP_LIKE = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/u;
const GIT_SUFFIX = /\.git$/u;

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
