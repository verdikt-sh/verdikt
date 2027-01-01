import { DocumentNameDomainService } from "@repo/core/modules/shareable-document/domain/services/document-name/document-name.domain-service";
import { describe, expect, it } from "vitest";

describe("DocumentNameDomainService", () => {
  const names = new DocumentNameDomainService();

  it.each([
    [".verdikt/tasks/fix-the-login/plan.md", "plan.md"],
    [
      ".verdikt/tasks/fix-the-login/variants/blue/plan.md",
      "variants/blue/plan.md",
    ],
    ["notes/plan.md", "notes/plan.md"],
  ])("names %s as %s in its task folder", (path, name) => {
    expect(names.nameOf(path)).toBe(name);
  });
});
