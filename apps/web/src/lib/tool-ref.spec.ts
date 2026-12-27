import { expect, it } from "vitest";

import { toolGroups, toolRepoId, toolSummary } from "~/__tests__/tools";
import {
  listedToolsOf,
  toolAt,
  toolSearchOf,
  toolsSeenFrom,
  validateToolSearch,
} from "~/lib/tool-ref";

const PLATFORM = toolRepoId("platform");

const WEBSITE = toolRepoId("website");

const GROUPS = toolGroups(
  {
    platform: [toolSummary({ name: "notes" })],
    website: [toolSummary({ name: "notes" }), toolSummary({ name: "deploy" })],
  },
  [
    toolSummary({
      name: "notes",
      level: "personal",
      hiddenIn: ["platform", "website"],
    }),
    toolSummary({ name: "mine", level: "personal" }),
  ],
);

it("opens the tool of the repo a link names, and the one of the first repo that has it without one", () => {
  expect(toolAt(GROUPS, { name: "notes", repo: WEBSITE })?.repoId).toBe(
    WEBSITE,
  );
  expect(toolAt(GROUPS, { name: "notes", repo: undefined })?.repoId).toBe(
    PLATFORM,
  );
  expect(toolAt(GROUPS, { name: "mine", repo: undefined })?.repoId).toBeNull();
  expect(toolAt(GROUPS, { name: "deploy", repo: PLATFORM })).toBeNull();
});

it("gives every tool a link that opens that very tool", () => {
  for (const listed of listedToolsOf(GROUPS)) {
    const { repo } = toolSearchOf(listed);
    expect(toolAt(GROUPS, { name: listed.tool.name, repo })).toBe(listed);
  }
});

it("reads the repo of a link, and nothing else", () => {
  expect(validateToolSearch({ repo: PLATFORM, doc: "x" })).toEqual({
    repo: PLATFORM,
  });
  expect(validateToolSearch({ repo: 3 })).toEqual({});
  expect(validateToolSearch({ repo: "" })).toEqual({});
});

function seen(repoId: string | null) {
  return toolsSeenFrom(GROUPS, repoId).map(({ tool, repoId: at }) => [
    tool.name,
    at,
  ]);
}

it("gives a flow the tools of its repo before the personal ones, each name once", () => {
  expect(seen(WEBSITE)).toEqual([
    ["notes", WEBSITE],
    ["deploy", WEBSITE],
    ["mine", null],
  ]);
  expect(seen(null)).toEqual([
    ["notes", null],
    ["mine", null],
    ["deploy", WEBSITE],
  ]);
});
