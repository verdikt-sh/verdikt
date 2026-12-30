import {
  EVERY_SPACE,
  isRead,
  oneSpace,
} from "@repo/core/libs/space/space-read";
import { describe, expect, it } from "vitest";

const NORTH = "0190a3c2-7b1e-7c00-8000-00000000a001";

describe("a read of spaces", () => {
  it("reads one space alone, Personal included", () => {
    expect(isRead(oneSpace(NORTH), NORTH)).toBe(true);
    expect(isRead(oneSpace(NORTH), null)).toBe(false);
    expect(isRead(oneSpace(null), null)).toBe(true);
    expect(isRead(oneSpace(null), NORTH)).toBe(false);
  });

  it("reads every space", () => {
    expect(isRead(EVERY_SPACE, NORTH)).toBe(true);
    expect(isRead(EVERY_SPACE, null)).toBe(true);
  });
});
