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

  it("answers no for what is not an error", () => {
    expect(isMissing({ code: "ENOENT" })).toBe(false);
    expect(isTaken(null)).toBe(false);
  });
});
