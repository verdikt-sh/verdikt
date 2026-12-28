import { once } from "node:events";
import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { versionOf } from "~/server-update/test-utils/server-update-contract";
import { originOf } from "~/updater/test-utils/origin-of";

import { GithubPublishedReleaseAdapter } from "./github-published-release.adapter";

describe("GithubPublishedReleaseAdapter", () => {
  const asked: string[] = [];
  let status = 302;
  let github: Server;

  beforeEach(async () => {
    asked.length = 0;
    github = createServer((request, response) => {
      asked.push(`${request.method ?? ""} ${request.url ?? ""}`);
      response.writeHead(status, { location: "https://example.com/" }).end();
    });
    github.listen(0, "127.0.0.1");
    await once(github, "listening");
  });

  afterEach(() => {
    github.closeAllConnections();
    github.close();
  });

  function isPublished(): Promise<boolean> {
    return new GithubPublishedReleaseAdapter({
      releasesUrl: `${originOf(github)}/releases`,
    }).isPublished(versionOf("0.9.0"));
  }

  it("finds a release by the sums it publishes last, without following them", async () => {
    status = 302;

    await expect(isPublished()).resolves.toBe(true);
    expect(asked).toEqual(["HEAD /releases/download/v0.9.0/SHA256SUMS.txt"]);
  });

  it("finds none once the release is deleted or a draft again", async () => {
    status = 404;

    await expect(isPublished()).resolves.toBe(false);
  });

  it("says when GitHub does not answer the question", async () => {
    status = 503;

    await expect(isPublished()).rejects.toThrow("503");
  });
});
