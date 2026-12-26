import { DocumentNameDomainService } from "@repo/core/modules/variant/domain/services/document-name/document-name.domain-service";
import { describe, expect, it } from "vitest";

const names = new DocumentNameDomainService();

describe("DocumentNameDomainService", () => {
  it.each([
    ["plan.md", "plan-2.md"],
    ["reports/v1.2/table.html", "reports/v1.2/table-2.html"],
    ["reports/README", "reports/README-2"],
    ["reports/.env", "reports/.env-2"],
    [`${"r".repeat(252)}.md`, `${"r".repeat(250)}-2.md`],
    [`${"é".repeat(126)}.md`, `${"é".repeat(125)}-2.md`],
  ])(
    "numbers %s before its extension, within a file name's length",
    (name, numbered) => {
      expect(names.numbered(name, 2)).toBe(numbered);
    },
  );
});
