import { ReleaseVersionVO } from "@repo/core/modules/release/domain/release-version/release-version.vo";
import { describe, expect, it } from "vitest";

function isAbove(candidate: string, current: string): boolean {
  const next = ReleaseVersionVO.parse(candidate);
  const running = ReleaseVersionVO.parse(current);
  if (next === null || running === null) {
    throw new Error("a version of this test does not parse");
  }
  return next.isAbove(running);
}

describe("ReleaseVersionVO", () => {
  it.each([
    ["0.10.0", "0.9.0"],
    ["0.7.0-beta.1", "0.6.0"],
    ["0.7.0-beta.2", "0.7.0-beta.1"],
    ["0.7.0-beta.10", "0.7.0-beta.9"],
    ["0.7.0", "0.7.0-beta.3"],
    ["v0.7.1", "0.7.0"],
  ])("puts %s above %s", (candidate, current) => {
    expect(isAbove(candidate, current)).toBe(true);
    expect(isAbove(current, candidate)).toBe(false);
  });

  it("puts no version above itself", () => {
    expect(isAbove("0.7.0-beta.1", "v0.7.0-beta.1")).toBe(false);
    expect(isAbove("0.7.0", "0.7.0")).toBe(false);
  });

  it("orders pre-release identifiers as semver does", () => {
    expect(isAbove("1.0.0-beta", "1.0.0-alpha.1")).toBe(true);
    expect(isAbove("1.0.0-alpha.1", "1.0.0-alpha")).toBe(true);
    expect(isAbove("1.0.0-alpha.beta", "1.0.0-alpha.1")).toBe(true);
  });

  it.each([
    "",
    "latest",
    "0.7",
    "0.7.0-",
    "0.7.0-beta..1",
    "desktop-v0.7.0",
    ".7.0",
    "0..0",
    "0.7.0 beta",
  ])("reads no version from %j", (text) => {
    expect(ReleaseVersionVO.parse(text)).toBeNull();
  });

  it("writes the version without the tag's v", () => {
    expect(ReleaseVersionVO.parse("v0.7.0-beta.1")?.toString()).toBe(
      "0.7.0-beta.1",
    );
  });
});
