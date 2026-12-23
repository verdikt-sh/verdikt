import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";
import { describe, expect, it } from "vitest";

describe("RepoRemoteDomainService", () => {
  const remotes = new RepoRemoteDomainService();

  it.each([
    [
      "https://github.com/verdikt-sh/verdikt.git",
      "github.com/verdikt-sh/verdikt",
    ],
    ["https://GitHub.com/Verdikt-sh/Verdikt", "github.com/Verdikt-sh/Verdikt"],
    ["git@github.com:verdikt-sh/verdikt.git", "github.com/verdikt-sh/verdikt"],
    [
      "ssh://git@github.com:22/verdikt-sh/verdikt.git",
      "github.com/verdikt-sh/verdikt",
    ],
    [
      "https://ada:secret@gitlab.example.com/team/sub/app.git/",
      "gitlab.example.com/team/sub/app",
    ],
    ["git://example.com/team/app", "example.com/team/app"],
    ["git@github.com:/verdikt-sh/verdikt.git", "github.com/verdikt-sh/verdikt"],
    ["git@GitHub.com:verdikt-sh/verdikt", "github.com/verdikt-sh/verdikt"],
    ["github.com:verdikt-sh/verdikt.git", "github.com/verdikt-sh/verdikt"],
    [
      "git+ssh://git@github.com/verdikt-sh/verdikt.git",
      "github.com/verdikt-sh/verdikt",
    ],
    [
      "  https://github.com/verdikt-sh/verdikt\n",
      "github.com/verdikt-sh/verdikt",
    ],
    [
      "https://github.com/verdikt-sh/verdikt.github.io.git",
      "github.com/verdikt-sh/verdikt.github.io",
    ],
    ["https://example.com/my%20team/app.git", "example.com/my team/app"],
    ["git@example.com:team/a:b.git", "example.com/team/a:b"],
  ])("names %s as %s", (url, remote) => {
    expect(remotes.of(url)).toBe(remote);
  });

  it.each([
    "",
    "/Users/ada/repos/app",
    "file:///tmp/app.git",
    "../app",
    "https://github.com/",
    "file://server/share/app.git",
    "https://example.com/%zz",
    "git@example.com:",
  ])("names no remote for %j, which is not on a host", (url) => {
    expect(remotes.of(url)).toBeNull();
  });
});
