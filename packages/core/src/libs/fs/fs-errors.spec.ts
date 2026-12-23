import {
  isGone,
  isMissing,
  isOutOfReach,
  isReadOnly,
  isTaken,
} from "@repo/core/libs/fs/fs-errors";
import { describe, expect, it } from "vitest";

function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}

describe("fs errors", () => {
  it("tells a missing path from one that is gone, out of reach or taken", () => {
    expect(isMissing(failure("ENOENT"))).toBe(true);
    expect(isMissing(failure("ELOOP"))).toBe(false);
    expect(isGone(failure("ELOOP"))).toBe(true);
    expect(isGone(failure("EACCES"))).toBe(false);
    expect(isOutOfReach(failure("EACCES"))).toBe(true);
    expect(isOutOfReach(failure("EEXIST"))).toBe(false);
    expect(isTaken(failure("EEXIST"))).toBe(true);
    expect(isReadOnly(failure("EROFS"))).toBe(true);
    expect(isReadOnly(failure("EPERM"))).toBe(true);
    expect(isReadOnly(failure("EIO"))).toBe(false);
  });

  it.each([
    { code: "ENOENT", yes: ["missing", "gone", "out of reach"] },
    { code: "ELOOP", yes: ["gone", "out of reach"] },
    { code: "ENOTDIR", yes: ["out of reach"] },
    { code: "ENAMETOOLONG", yes: ["out of reach"] },
    { code: "EACCES", yes: ["out of reach", "read-only"] },
    { code: "EPERM", yes: ["out of reach", "read-only"] },
    { code: "EROFS", yes: ["read-only"] },
    { code: "EEXIST", yes: ["taken"] },
    { code: "", yes: [] },
  ])("answers for $code", ({ code, yes }) => {
    const answers = {
      missing: isMissing(failure(code)),
      gone: isGone(failure(code)),
      "out of reach": isOutOfReach(failure(code)),
      taken: isTaken(failure(code)),
      "read-only": isReadOnly(failure(code)),
    };

    expect(
      Object.entries(answers).flatMap(([name, is]) => (is ? [name] : [])),
    ).toEqual(yes);
  });

  it("answers no for what is not an error", () => {
    expect(isMissing({ code: "ENOENT" })).toBe(false);
    expect(isTaken(null)).toBe(false);
  });
});
