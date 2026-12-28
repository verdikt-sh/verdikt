import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

import type { PublishedReleasePort } from "./published-release.port";

const RELEASES_URL = "https://github.com/verdikt-sh/verdikt/releases";
const LAST_PUBLISHED_FILE = "SHA256SUMS.txt";
const CALL_TIMEOUT_MS = 10_000;
const FOUND = [200, 302];
const NOT_FOUND = 404;

export interface GithubPublishedReleaseOptions {
  releasesUrl?: string;
}

export class GithubPublishedReleaseAdapter implements PublishedReleasePort {
  public constructor(
    private readonly options: GithubPublishedReleaseOptions = {},
  ) {}

  public async isPublished(version: UpdateVersionVO): Promise<boolean> {
    const releases = this.options.releasesUrl ?? RELEASES_URL;
    const { status } = await fetch(
      `${releases}/download/v${version.toString()}/${LAST_PUBLISHED_FILE}`,
      {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      },
    );
    if (status !== NOT_FOUND && !FOUND.includes(status)) {
      throw new Error(`GitHub answered ${String(status)}`);
    }
    return status !== NOT_FOUND;
  }
}
