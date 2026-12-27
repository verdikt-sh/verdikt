import { expect, it } from "vitest";

import { filterText } from "~/features/insights/lib/filter-text";

const DIMENSIONS = [
  {
    by: "agent" as const,
    values: [
      { key: "claude", name: "Claude Code", detail: null },
      { key: "codex", name: "Codex", detail: null },
    ],
  },
];

function textOf(...keys: string[]): string {
  return filterText({ by: "agent", in: keys }, DIMENSIONS);
}

it("names what a filter keeps, two values at most", () => {
  expect(textOf("claude")).toBe("Claude Code");
  expect(textOf("claude", "codex")).toBe("Claude Code, Codex");
  expect(textOf("claude", "codex", "pi")).toBe("Claude Code and 2 more");
});

it("names what the period no longer holds as well as it can", () => {
  expect(filterText({ by: "flow", in: [null] }, [])).toBe("No flow");
  expect(filterText({ by: "flow", in: ["ship"] }, [])).toBe("ship");
  expect(filterText({ by: "label:client", in: [null] }, [])).toBe(
    "Without client",
  );
  expect(filterText({ by: "label:internal", in: [""] }, [])).toBe("internal");
  expect(
    filterText(
      { by: "task", in: ["0190a4c0-0000-7000-8000-000000000001"] },
      [],
    ),
  ).toBe("One task");
});
