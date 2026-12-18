import { CommandNotFoundDomainService } from "@repo/core/modules/script/domain/services/command-not-found/command-not-found.domain-service";
import { describe, expect, it } from "vitest";

const PATH = "/usr/bin:/bin";

function err(text: string): { n: number; stream: "err"; text: string } {
  return { n: 0, stream: "err", text };
}

const rule = new CommandNotFoundDomainService();

function named(text: string): string | null {
  return rule.missingCommand({ exitCode: 127, lines: [err(text)] });
}

describe("CommandNotFoundDomainService", () => {
  it("shows the PATH only when a script exits 127, and none when it ran with no PATH", () => {
    expect(rule.pathToShow({ exitCode: 127, path: PATH })).toBe(PATH);
    expect(rule.pathToShow({ exitCode: 127, path: null })).toBeNull();
    expect(rule.pathToShow({ exitCode: 1, path: PATH })).toBeNull();
    expect(rule.pathToShow({ exitCode: null, path: PATH })).toBeNull();
  });

  it("names the command a shell could not find, in the formats of bash, dash, zsh and env", () => {
    expect(named("./scripts/check.sh: line 3: jq: command not found")).toBe(
      "jq",
    );
    expect(named("./scripts/check.sh: 3: jq: not found")).toBe("jq");
    expect(named("zsh: command not found: jq")).toBe("jq");
    expect(named("zsh:1: command not found: jq")).toBe("jq");
    expect(named("env: ‘node’: No such file or directory")).toBe("node");
  });

  it("takes the last line of the standard error that names a missing command", () => {
    expect(
      rule.missingCommand({
        exitCode: 127,
        lines: [
          err("zsh: command not found: jq"),
          err("./scripts/check.sh: 4: yq: not found"),
          err("giving up"),
        ],
      }),
    ).toBe("yq");
  });

  it("names none from the standard output, from no line that says so, or below 127", () => {
    expect(
      rule.missingCommand({
        exitCode: 127,
        lines: [{ n: 0, stream: "out", text: "jq: command not found" }],
      }),
    ).toBeNull();
    expect(
      rule.missingCommand({ exitCode: 127, lines: [err("it broke")] }),
    ).toBeNull();
    expect(
      rule.missingCommand({ exitCode: 1, lines: [err("jq: not found")] }),
    ).toBeNull();
  });
});
