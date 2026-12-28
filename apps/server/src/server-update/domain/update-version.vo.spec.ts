import { describe, expect, it } from "vitest";

import { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

describe("UpdateVersionVO", () => {
  it.each([
    "",
    "1.2",
    "v1.2.3",
    "1.2.3-beta.1",
    "1.2.3+build",
    "01.2.3",
    "1.2.3\n",
    "latest",
    "evil/image:1.2.3",
    "1.2.3@sha256:ab",
  ])("reads no version in %j", (text) => {
    expect(UpdateVersionVO.parse(text)).toBeNull();
  });

  it.each([
    { left: "0.10.0", right: "0.9.9", above: true },
    { left: "1.0.0", right: "0.99.99", above: true },
    { left: "0.9.0", right: "0.9.0", above: false },
    { left: "0.8.9", right: "0.9.0", above: false },
  ])("tells whether $left is above $right", ({ left, right, above }) => {
    const [one, other] = [left, right].map((text) =>
      UpdateVersionVO.parse(text),
    );

    expect(one && other && one.isAbove(other)).toBe(above);
    expect(one?.toString()).toBe(left);
  });
});
