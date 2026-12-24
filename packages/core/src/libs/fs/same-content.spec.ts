import { sameContent } from "@repo/core/libs/fs/same-content";
import { describe, expect, it } from "vitest";

const encoder = new TextEncoder();
const HELLO =
  "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

function same(held: string, onDisk: string): boolean {
  return sameContent(encoder.encode(held), encoder.encode(onDisk));
}

function pointer(oid: string, size: number): string {
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${String(size)}\n`;
}

describe("sameContent", () => {
  it("compares the bytes", () => {
    expect(same("a", "a")).toBe(true);
    expect(same("a", "b")).toBe(false);
  });

  it("knows the file a Git LFS pointer stands for, by its digest and its size", () => {
    expect(same(pointer(HELLO, 5), "hello")).toBe(true);
    expect(same(pointer(HELLO, 5), "hullo")).toBe(false);
    expect(same(pointer(HELLO, 6), "hello")).toBe(false);
  });
});
