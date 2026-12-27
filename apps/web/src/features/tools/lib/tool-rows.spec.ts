import { expect, it } from "vitest";

import { toolSummary } from "~/__tests__/tools";
import { toolRowKey, toolRowsOf } from "~/features/tools/lib/tool-rows";

const TOOLS = [
  "videos/search",
  "clients/find",
  "videos/fetch",
  "tidy",
  "clients/add",
].map((name) => ({ tool: toolSummary({ name }), repoId: null }));

it("puts the tools of no folder first, then each folder by name with its tools", () => {
  expect(toolRowsOf(TOOLS, () => false).map(toolRowKey)).toEqual([
    "tidy",
    "clients/",
    "clients/add",
    "clients/find",
    "videos/",
    "videos/fetch",
    "videos/search",
  ]);
});

it("keeps the row and the count of a folded folder, without its tools", () => {
  const rows = toolRowsOf(TOOLS, (folder) => folder === "clients");

  expect(rows.map(toolRowKey)).toEqual([
    "tidy",
    "clients/",
    "videos/",
    "videos/fetch",
    "videos/search",
  ]);
  expect(rows[1]).toEqual({
    kind: "folder",
    folder: "clients",
    count: 2,
    folded: true,
  });
});
