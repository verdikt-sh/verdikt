import { homedir } from "node:os";

import { currentFolder } from "@repo/cli/current-folder";
import { describe, expect, it } from "vitest";

const gone = (): string => {
  throw new Error("ENOENT: process.cwd failed");
};

describe("currentFolder", () => {
  it("is where the shell stands, even once that folder is gone", () => {
    expect(currentFolder({ cwd: () => "/here", pwd: "/link" })).toBe("/here");
    expect(currentFolder({ cwd: gone, pwd: "/gone" })).toBe("/gone");
    expect(currentFolder({ cwd: gone, pwd: null })).toBe(homedir());
  });
});
