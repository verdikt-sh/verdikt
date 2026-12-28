import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type {
  CheckedChannel,
  PublishedRelease,
  ReleasePort,
} from "@repo/core/modules/release/adapters/release/release.port";
import type { ReleaseHistory } from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";
import { z } from "zod";

const NOT_FOUND = 404;
const HISTORY_LENGTH = 50;
const DOWNLOAD_SUFFIXES: Readonly<Record<HostPlatform, readonly string[]>> = {
  darwin: ["-arm64.dmg", "-x64.dmg"],
  linux: ["-arm64.deb", "-amd64.deb"],
};
const DOWNLOAD_NAMES: Readonly<Record<CheckedChannel, string>> = {
  stable: "Verdikt",
  beta: "Verdikt-Beta",
};

const releaseSchema = z.object({
  tag_name: z.string(),
  html_url: z.url(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  body: z.string().nullish(),
  assets: z.array(z.object({ name: z.string() })),
});
type GithubRelease = z.infer<typeof releaseSchema>;

interface Candidate {
  version: ReleaseVersionVO;
  url: string;
}

function notesOf({ body }: GithubRelease): string | null {
  return body === undefined || body === null || body.trim() === ""
    ? null
    : body;
}

export interface GithubReleaseAdapterOptions {
  latestUrl: string;
  releasesUrl: string;
  historyUrl: string;
  timeoutMs: number;
  fetch?: typeof fetch;
  platform: HostPlatform;
}

export class GithubReleaseAdapter implements ReleasePort {
  readonly #fetch: typeof fetch;

  public constructor(private readonly options: GithubReleaseAdapterOptions) {
    this.#fetch = options.fetch ?? fetch;
  }

  public async latest(
    channel: CheckedChannel,
  ): Promise<PublishedRelease | null> {
    const releases =
      channel === "stable"
        ? await this.read(
            this.options.latestUrl,
            releaseSchema.transform((one) => [one]),
          )
        : await this.read(this.options.releasesUrl, z.array(releaseSchema));
    let highest: Candidate | null = null;
    for (const release of releases) {
      const candidate = this.installable(release, channel);
      if (
        candidate !== null &&
        (highest === null || candidate.version.isAbove(highest.version))
      ) {
        highest = candidate;
      }
    }
    return highest === null
      ? null
      : { version: highest.version.toString(), url: highest.url };
  }

  public async history(): Promise<ReleaseHistory> {
    const url = new URL(this.options.historyUrl);
    url.searchParams.set("per_page", String(HISTORY_LENGTH));
    const releases = await this.read(url.toString(), z.array(releaseSchema));
    return {
      releases: releases
        .filter(({ draft }) => draft !== true)
        .map((release) => ({
          version: release.tag_name,
          url: release.html_url,
          notes: notesOf(release),
          isInstallable:
            release.prerelease !== true &&
            this.installable(release, "stable") !== null,
        })),
      isWhole: releases.length < HISTORY_LENGTH,
    };
  }

  private async read(
    url: string,
    schema: z.ZodType<GithubRelease[]>,
  ): Promise<GithubRelease[]> {
    const response = await this.#fetch(url, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (response.status === NOT_FOUND) {
      return [];
    }
    if (!response.ok) {
      throw new Error(`the releases API answered ${String(response.status)}`);
    }
    return schema.parse(await response.json());
  }

  private installable(
    release: GithubRelease,
    channel: CheckedChannel,
  ): Candidate | null {
    const version = ReleaseVersionVO.parse(release.tag_name);
    if (release.draft === true || version === null) {
      return null;
    }
    const prefix = `${DOWNLOAD_NAMES[channel]}-${version.toString()}`;
    const uploaded = DOWNLOAD_SUFFIXES[this.options.platform].every((suffix) =>
      release.assets.some(({ name }) => name === `${prefix}${suffix}`),
    );
    return uploaded ? { version, url: release.html_url } : null;
  }
}
