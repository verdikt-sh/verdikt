import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { mergeUpdateFeeds } from "./update-feed.js";

function feed(arch: string, releaseDate: string, version = "0.8.0"): string {
  const zip = `Verdikt-${version}-${arch}.zip`;
  return [
    `version: ${version}`,
    "files:",
    `  - url: ${zip}`,
    `    sha512: sha-of-${arch}`,
    "    size: 100",
    "    blockMapSize: 10",
    `path: ${zip}`,
    `sha512: sha-of-${arch}`,
    `releaseDate: '${releaseDate}'`,
    "",
  ].join("\n");
}

describe("mergeUpdateFeeds", () => {
  it("lists the zip of each arch in one feed, so each Mac finds its own", () => {
    const merged: unknown = parse(
      mergeUpdateFeeds([
        feed("x64", "2026-12-12T10:00:00.000Z"),
        feed("arm64", "2026-12-12T10:05:00.000Z"),
      ]),
    );

    expect(merged).toEqual({
      version: "0.8.0",
      files: [
        {
          url: "Verdikt-0.8.0-arm64.zip",
          sha512: "sha-of-arm64",
          size: 100,
          blockMapSize: 10,
        },
        {
          url: "Verdikt-0.8.0-x64.zip",
          sha512: "sha-of-x64",
          size: 100,
          blockMapSize: 10,
        },
      ],
      path: "Verdikt-0.8.0-arm64.zip",
      sha512: "sha-of-arm64",
      releaseDate: "2026-12-12T10:05:00.000Z",
    });
  });

  it("refuses feeds of different versions", () => {
    expect(() =>
      mergeUpdateFeeds([
        feed("x64", "2026-12-12T10:00:00.000Z", "0.8.0"),
        feed("arm64", "2026-12-12T10:00:00.000Z", "0.8.1"),
      ]),
    ).toThrow("the feeds are of versions 0.8.0 and 0.8.1");
  });

  it("refuses a download two feeds list", () => {
    expect(() =>
      mergeUpdateFeeds([
        feed("arm64", "2026-12-12T10:00:00.000Z"),
        feed("arm64", "2026-12-12T10:00:00.000Z"),
      ]),
    ).toThrow("Verdikt-0.8.0-arm64.zip is listed twice");
  });

  it("refuses to merge nothing", () => {
    expect(() => mergeUpdateFeeds([])).toThrow("no feed to merge");
  });

  it("refuses a feed with no file", () => {
    expect(() => mergeUpdateFeeds(["version: 0.8.0\nfiles: []\n"])).toThrow(
      "a feed lists no file",
    );
  });
});
