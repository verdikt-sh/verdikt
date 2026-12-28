import {
  toNewerRelease,
  toReleaseCheck,
} from "@repo/host/rpc/mappers/release.mapper";
import { newerReleaseSchema, releaseCheckSchema } from "@repo/sdk";
import { expect, it } from "vitest";

it("hands the page a newer release the contract accepts", () => {
  const newer = toNewerRelease({
    version: "0.3.0",
    url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0",
    breaking: {
      changes: [{ version: "0.3.0", text: "it breaks" }],
      isComplete: true,
    },
  });

  expect(newerReleaseSchema.parse(newer)).toEqual(newer);
});

it("hands the page nothing when no newer release is out", () => {
  expect(toNewerRelease(null)).toBeNull();
});

it("hands the page the answer of a check the contract accepts", () => {
  const check = toReleaseCheck({
    status: "newer",
    release: {
      version: "0.3.0",
      url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0",
      breaking: {
        changes: [{ version: "0.3.0", text: "it breaks" }],
        isComplete: true,
      },
    },
  });

  expect(releaseCheckSchema.parse(check)).toEqual(check);
});

it("hands the page a check that found nothing newer", () => {
  expect(toReleaseCheck({ status: "current", release: null })).toEqual({
    status: "current",
    release: null,
  });
});
