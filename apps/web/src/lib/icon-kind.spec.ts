import { expect, it } from "vitest";

import { iconKindOf } from "~/lib/icon-kind";

it("draws a file by the kind its extension names", () => {
  expect(iconKindOf("docs/plan.md")).toBe("markdown");
  expect(iconKindOf("NOTES.Markdown")).toBe("markdown");
  expect(iconKindOf("report.html")).toBe("html");
  expect(iconKindOf("old/report.HTM")).toBe("html");
  expect(iconKindOf("src/api/router.ts")).toBe("text");
  expect(iconKindOf("Makefile")).toBe("text");
});
