import { GithubReleaseAdapter } from "@repo/core/modules/release/adapters/release/github-release.adapter";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

const LATEST_URL =
  "https://api.github.com/repos/verdikt-sh/verdikt/releases/latest";
const RELEASES_URL =
  "https://api.github.com/repos/verdikt-sh/verdikt/releases?per_page=30";
const HISTORY_URL = "https://api.example.com/history";
const PAGE_URL = "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0";

function answering(status: number, body: unknown): typeof fetch {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );
}

const published = {
  tag_name: "v0.3.0",
  html_url: PAGE_URL,
  draft: false,
  prerelease: false,
  assets: [
    { name: "Verdikt-0.3.0-arm64.dmg" },
    { name: "Verdikt-0.3.0-x64.dmg" },
    { name: "SHA256SUMS.txt" },
  ],
};

function release(
  version: string,
  fields: { draft?: boolean; downloads?: string[] },
): unknown {
  return {
    tag_name: `v${version}`,
    html_url: `https://github.com/verdikt-sh/verdikt/releases/tag/v${version}`,
    draft: fields.draft ?? false,
    prerelease: version.includes("-"),
    assets: (
      fields.downloads ?? [
        `Verdikt-Beta-${version}-arm64.dmg`,
        `Verdikt-Beta-${version}-x64.dmg`,
      ]
    ).map((name) => ({ name })),
  };
}

function listing(releases: unknown[]): {
  adapter: GithubReleaseAdapter;
  asked: string[];
} {
  const asked: string[] = [];
  const adapter = new GithubReleaseAdapter({
    latestUrl: LATEST_URL,
    releasesUrl: RELEASES_URL,
    historyUrl: HISTORY_URL,
    timeoutMs: 1000,
    platform: "darwin",
    fetch: (input, init) => {
      asked.push(new Request(input, init).url);
      return answering(200, releases)(input, init);
    },
  });
  return { adapter, asked };
}

describe("GithubReleaseAdapter", () => {
  it("waits on Linux for both debs, and finds a release once they are up", async () => {
    const dmgsOnly = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      fetch: answering(200, published),
      platform: "linux",
    });
    const withDebs = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      fetch: answering(200, {
        ...published,
        assets: [
          ...published.assets,
          { name: "Verdikt-0.3.0-arm64.deb" },
          { name: "Verdikt-0.3.0-amd64.deb" },
        ],
      }),
      platform: "linux",
    });

    await expect(dmgsOnly.latest("stable")).resolves.toBeNull();
    await expect(withDebs.latest("stable")).resolves.toEqual({
      version: "0.3.0",
      url: PAGE_URL,
    });
  });

  it("reads the latest release's version and page", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, published),
    });

    await expect(adapter.latest("stable")).resolves.toEqual({
      version: "0.3.0",
      url: PAGE_URL,
    });
  });

  it("asks the releases API for JSON at the given address", async () => {
    const asked: Request[] = [];
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: (input, init) => {
        asked.push(new Request(input, init));
        return answering(200, published)(input, init);
      },
    });

    await adapter.latest("stable");

    expect(asked.map((request) => request.url)).toEqual([LATEST_URL]);
    expect(asked[0]?.headers.get("accept")).toBe("application/vnd.github+json");
    expect(asked[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["arm64", "Verdikt-0.3.0-x64.dmg"],
    ["x64", "Verdikt-0.3.0-arm64.dmg"],
  ])(
    "finds no release while its %s dmg is not uploaded",
    async (_missing, uploaded) => {
      const adapter = new GithubReleaseAdapter({
        latestUrl: LATEST_URL,
        releasesUrl: RELEASES_URL,
        historyUrl: HISTORY_URL,
        timeoutMs: 1000,
        platform: "darwin",
        fetch: answering(200, { ...published, assets: [{ name: uploaded }] }),
      });

      await expect(adapter.latest("stable")).resolves.toBeNull();
    },
  );

  it("finds no release before any dmg is uploaded", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, { ...published, assets: [] }),
    });

    await expect(adapter.latest("stable")).resolves.toBeNull();
  });

  it("finds no release when none is published", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(404, { message: "Not Found" }),
    });

    await expect(adapter.latest("stable")).resolves.toBeNull();
  });

  it("fails when the API refuses the request", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(403, { message: "API rate limit exceeded" }),
    });

    await expect(adapter.latest("stable")).rejects.toThrow("403");
  });

  it("fails on an answer it cannot read", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, { tag_name: 3 }),
    });

    await expect(adapter.latest("stable")).rejects.toThrow(ZodError);
  });

  it("waits for the stable downloads, not the beta ones a stable release also holds", async () => {
    const adapter = new GithubReleaseAdapter({
      latestUrl: LATEST_URL,
      releasesUrl: RELEASES_URL,
      historyUrl: HISTORY_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, {
        ...published,
        assets: [
          { name: "Verdikt-Beta-0.3.0-arm64.dmg" },
          { name: "Verdikt-Beta-0.3.0-x64.dmg" },
        ],
      }),
    });

    await expect(adapter.latest("stable")).resolves.toBeNull();
  });

  describe("for a beta build", () => {
    it("reads the list of releases, betas included", async () => {
      const { adapter, asked } = listing([release("0.3.0-beta.1", {})]);

      await expect(adapter.latest("beta")).resolves.toEqual({
        version: "0.3.0-beta.1",
        url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0-beta.1",
      });
      expect(asked).toEqual([RELEASES_URL]);
    });

    it("finds the highest of the betas and the stable releases, whatever their order", async () => {
      const { adapter } = listing([
        release("0.3.0-beta.2", {}),
        release("0.3.0", {}),
        release("0.3.0-beta.1", {}),
        release("0.2.0", {}),
      ]);

      await expect(adapter.latest("beta")).resolves.toMatchObject({
        version: "0.3.0",
      });
    });

    it("skips a draft, and a release whose beta downloads are not all up", async () => {
      const { adapter } = listing([
        release("0.4.0-beta.1", { draft: true }),
        release("0.3.1", {
          downloads: ["Verdikt-0.3.1-arm64.dmg", "Verdikt-0.3.1-x64.dmg"],
        }),
        release("0.3.0-beta.3", {
          downloads: ["Verdikt-Beta-0.3.0-beta.3-arm64.dmg"],
        }),
        release("0.3.0-beta.2", {}),
      ]);

      await expect(adapter.latest("beta")).resolves.toMatchObject({
        version: "0.3.0-beta.2",
      });
    });

    it("skips a release whose tag is not a version", async () => {
      const { adapter } = listing([
        release("0.3.0-beta.1", {}),
        { ...(release("0.9.0", {}) as object), tag_name: "baseline" },
      ]);

      await expect(adapter.latest("beta")).resolves.toMatchObject({
        version: "0.3.0-beta.1",
      });
    });

    it("finds no release when none is published", async () => {
      const { adapter } = listing([]);

      await expect(adapter.latest("beta")).resolves.toBeNull();
    });
  });

  it("reads the notes of the past releases, and which one a server can be given", async () => {
    const { adapter, asked } = listing([
      { ...published, body: "### BREAKING CHANGES" },
      { ...published, tag_name: "v0.4.0" },
      { ...published, prerelease: true },
      { ...published, draft: true },
    ]);

    await expect(adapter.history()).resolves.toEqual({
      isWhole: true,
      releases: [
        {
          version: "v0.3.0",
          url: PAGE_URL,
          notes: "### BREAKING CHANGES",
          isInstallable: true,
        },
        { version: "v0.4.0", url: PAGE_URL, notes: null, isInstallable: false },
        { version: "v0.3.0", url: PAGE_URL, notes: null, isInstallable: false },
      ],
    });
    expect(asked).toEqual([`${HISTORY_URL}?per_page=50`]);
  });

  it("says when older releases were left out", async () => {
    const { adapter } = listing(Array.from({ length: 50 }, () => published));

    await expect(adapter.history()).resolves.toMatchObject({ isWhole: false });
  });
});
