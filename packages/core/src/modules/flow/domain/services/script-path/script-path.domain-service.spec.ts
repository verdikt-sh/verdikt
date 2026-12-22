import { ScriptPathDomainService } from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import { describe, expect, it } from "vitest";

const paths = new ScriptPathDomainService();

describe("ScriptPathDomainService", () => {
  it("normalises a path that starts with ./ and stays under the flow's folder", () => {
    expect(paths.normalised("./scripts/check.sh")).toEqual({
      path: "scripts/check.sh",
      problem: null,
    });
    expect(paths.normalised("./scripts/./tools/../check.sh")).toEqual({
      path: "scripts/check.sh",
      problem: null,
    });
  });

  it("refuses an absolute path, a path that climbs out with .., a path without ./ and a folder", () => {
    expect(paths.normalised("/usr/bin/check").problem).toBe(
      "a run: path is relative to the flow's folder, not absolute",
    );
    expect(paths.normalised("./scripts/../../check.sh").problem).toBe(
      "a run: path stays inside the flow's folder, with no .. in it",
    );
    expect(paths.normalised("scripts/check.sh").problem).toBe(
      "a run: path starts with ./",
    );
    expect(paths.normalised("./").problem).toBe("a run: path names a file");
    expect(paths.normalised("./scripts/").problem).toBe(
      "a run: path names a file",
    );
  });

  it("reads a timeout in seconds, minutes or hours, from one second to a day", () => {
    expect(paths.timeoutMs("90s")).toBe(90_000);
    expect(paths.timeoutMs("10m")).toBe(600_000);
    expect(paths.timeoutMs("24h")).toBe(86_400_000);
    expect(paths.timeoutMs("1s")).toBe(1000);
  });

  it("refuses a timeout written another way, of zero, or longer than a day", () => {
    for (const written of ["10", "1.5m", "10 m", "0s", "25h", "1d", ""]) {
      expect(paths.timeoutMs(written)).toBeNull();
    }
  });
});
