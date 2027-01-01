import { RulePatternDomainService } from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import { describe, expect, it } from "vitest";

const patterns = new RulePatternDomainService();

describe("RulePatternDomainService", () => {
  it.each([
    ["node_modules", "node_modules"],
    ["apps/*/dist/", "dist"],
    ["packages/**/dist", "dist"],
    ["docs/plan?.md", "plan*.md"],
    ["caf\u00e9", "caf*"],
    ["build/*", "build/*"],
    ["apps/build/**/*/?", "build/*/*"],
  ])("looks for %s as %s", (pattern, lookedFor) => {
    expect(patterns.lookedFor(pattern)).toBe(lookedFor);
  });

  it.each([
    ["node_modules", "apps/web/node_modules", true],
    ["node_modules", "node_modules_old", false],
    ["node_modules", "node_modules/a/index.js", true],
    ["Node_Modules", "node_modules", false],
    ["*.log", "logs/dev.log", true],
    ["*.log", "dev.logs", false],
    ["a?c", "x/abc", true],
    ["a?c", "x/ac", false],
    ["apps/*/dist", "apps/web/dist", true],
    ["apps/*/dist", "apps/web/dist/a.js", true],
    ["apps/*/dist", "apps/a/b/dist", false],
    ["apps/*/dist", "x/apps/web/dist", false],
    ["packages/**/dist", "packages/a/b/dist", true],
    ["packages/**/dist", "packages/dist", true],
    ["**/target", "a/b/target", true],
    ["dist/", "web/dist", true],
    ["./dist", "web/dist", false],
    ["./dist", "dist/index.js", true],
    [".g*", ".git/config", false],
    ["*.md", ".verdikt/tasks/plan.md", false],
    ["config", "sub/.GIT/config", false],
    ["caf\u00e9", "cafe\u0301", true],
    ["a[b]", "a[b]", true],
    ["a[b]", "ab", false],
    ["docs/", "docs/plan.md", true],
    ["docs/**/draft.md", "docs/draft.md", true],
    ["plan?.md", "docs/plan2.md", true],
    ["a.md", "docs/abmd", false],
    ["*", "docs/plan.md", false],
    ["../x", "../x", false],
  ] as const)("%s on %s: %s", (...[pattern, path, isMatched]) => {
    expect(patterns.matcherOf(pattern)(path)).toBe(isMatched);
  });

  it("answers at once for a pattern made to be slow", () => {
    const matches = patterns.matcherOf(`${"*a".repeat(60)}b`);

    expect(matches("a".repeat(250))).toBe(false);
  });
});
