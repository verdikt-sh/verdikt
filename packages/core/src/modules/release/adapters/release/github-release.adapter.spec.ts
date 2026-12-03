import { GithubReleaseAdapter } from "@repo/core/modules/release/adapters/release/github-release.adapter";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

const LATEST_URL =
  "https://api.github.com/repos/verdikt-sh/verdikt/releases/latest";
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

describe("GithubReleaseAdapter", () => {
  it("waits on Linux for both debs, and finds a release once they are up", async () => {
    const dmgsOnly = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      fetch: answering(200, published),
      platform: "linux",
    });
    const withDebs = new GithubReleaseAdapter({
      url: LATEST_URL,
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

    await expect(dmgsOnly.latest()).resolves.toBeNull();
    await expect(withDebs.latest()).resolves.toEqual({
      version: "0.3.0",
      url: PAGE_URL,
    });
  });

  it("reads the latest release's version and page", async () => {
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, published),
    });

    await expect(adapter.latest()).resolves.toEqual({
      version: "0.3.0",
      url: PAGE_URL,
    });
  });

  it("asks the releases API for JSON at the given address", async () => {
    const asked: Request[] = [];
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: (input, init) => {
        asked.push(new Request(input, init));
        return answering(200, published)(input, init);
      },
    });

    await adapter.latest();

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
        url: LATEST_URL,
        timeoutMs: 1000,
        platform: "darwin",
        fetch: answering(200, { ...published, assets: [{ name: uploaded }] }),
      });

      await expect(adapter.latest()).resolves.toBeNull();
    },
  );

  it("finds no release before any dmg is uploaded", async () => {
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, { ...published, assets: [] }),
    });

    await expect(adapter.latest()).resolves.toBeNull();
  });

  it("finds no release when none is published", async () => {
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(404, { message: "Not Found" }),
    });

    await expect(adapter.latest()).resolves.toBeNull();
  });

  it("fails when the API refuses the request", async () => {
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(403, { message: "API rate limit exceeded" }),
    });

    await expect(adapter.latest()).rejects.toThrow("403");
  });

  it("fails on an answer it cannot read", async () => {
    const adapter = new GithubReleaseAdapter({
      url: LATEST_URL,
      timeoutMs: 1000,
      platform: "darwin",
      fetch: answering(200, { tag_name: 3 }),
    });

    await expect(adapter.latest()).rejects.toThrow(ZodError);
  });
});
