import { expect, it } from "vitest";

import { frontmatterOf } from "./frontmatter.js";

it("blanks the frontmatter lines so the body keeps its line numbers", () => {
  expect(frontmatterOf("---\ntype: plan\n---\n# Title\n")).toEqual({
    fields: [{ key: "type", value: "plan" }],
    body: "\n\n\n# Title\n",
  });
});

it("orders type, status, date, branch and commit first, then the file's order", () => {
  const { fields } = frontmatterOf(
    '---\nzeta: last\ncommit: abc\nalpha: "quoted"\nstatus: done\nbranch: main\ndate: 2026-11-12\ntype: plan\n---\n',
  );
  expect(fields.map((field) => field.key)).toEqual([
    "type",
    "status",
    "date",
    "branch",
    "commit",
    "zeta",
    "alpha",
  ]);
  expect(fields.find((field) => field.key === "alpha")?.value).toBe("quoted");
});

it("skips lists, nested keys and empty values", () => {
  expect(
    frontmatterOf("---\ntags:\n  - a\n  nested: no\nowner: 'Alex'\n---\n")
      .fields,
  ).toEqual([{ key: "owner", value: "Alex" }]);
});

it("reads nothing without an opening or a closing fence", () => {
  expect(frontmatterOf("# Title\n---\n")).toEqual({
    fields: [],
    body: "# Title\n---\n",
  });
  expect(frontmatterOf("---\ntype: plan\n")).toEqual({
    fields: [],
    body: "---\ntype: plan\n",
  });
});
