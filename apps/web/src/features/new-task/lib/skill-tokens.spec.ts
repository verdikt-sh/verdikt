import { describe, expect, it } from "vitest";

import {
  localDraftOf,
  matching,
  menuOf,
  segmentsOf,
  tokenAt,
  withSkill,
} from "~/features/new-task/lib/skill-tokens";

const SKILLS = [
  { name: "code-review", description: null },
  { name: "create-plan", description: null },
  { name: "research-codebase", description: null },
  { name: "tdd", description: null },
];

describe("tokenAt", () => {
  it("finds a / that starts the text, with what follows it up to the caret", () => {
    expect(tokenAt("/", 1)).toEqual({ start: 0, end: 1, typed: "" });
    expect(tokenAt("/cre", 4)).toEqual({ start: 0, end: 4, typed: "cre" });
  });

  it("finds a / that starts a word in the middle of the text", () => {
    expect(tokenAt("Fix it with /tdd then ship", 16)).toEqual({
      start: 12,
      end: 16,
      typed: "tdd",
    });
    expect(tokenAt("First line\n/re", 14)).toEqual({
      start: 11,
      end: 14,
      typed: "re",
    });
  });

  it("covers the whole word around the caret, and filters on what is before it", () => {
    expect(tokenAt("go /create-plan now", 7)).toEqual({
      start: 3,
      end: 15,
      typed: "cre",
    });
  });

  it("keeps any character but a blank, so a name with : or . filters", () => {
    expect(tokenAt("/plugin:cmd.x", 13)).toEqual({
      start: 0,
      end: 13,
      typed: "plugin:cmd.x",
    });
  });

  it("finds nothing when the / does not start a word, or the caret is past a blank", () => {
    expect(tokenAt("~/Downloads/x.md", 16)).toBeNull();
    expect(tokenAt("and/or", 6)).toBeNull();
    expect(tokenAt("/tdd ", 5)).toBeNull();
    expect(tokenAt("", 0)).toBeNull();
    expect(tokenAt("Fix /tdd", 3)).toBeNull();
  });
});

describe("matching", () => {
  it("lists every skill, in the host's order, when nothing is typed", () => {
    expect(matching(SKILLS, "").map((skill) => skill.name)).toEqual([
      "code-review",
      "create-plan",
      "research-codebase",
      "tdd",
    ]);
  });

  it("keeps the skills that hold what was typed, whatever its case, those that start with it first", () => {
    expect(matching(SKILLS, "RE").map((skill) => skill.name)).toEqual([
      "research-codebase",
      "code-review",
      "create-plan",
    ]);
  });

  it("keeps the host's order within each group, without sorting again", () => {
    const unsorted = [
      { name: "tdd-b", description: null },
      { name: "x-tdd", description: null },
      { name: "tdd-a", description: null },
      { name: "a-tdd", description: null },
    ];

    expect(matching(unsorted, "tdd").map((skill) => skill.name)).toEqual([
      "tdd-b",
      "tdd-a",
      "x-tdd",
      "a-tdd",
    ]);
  });

  it("finds nothing when no name holds what was typed", () => {
    expect(matching(SKILLS, "deploy")).toEqual([]);
  });
});

describe("withSkill", () => {
  it("replaces the word with the skill's name and a space, the caret after it", () => {
    expect(
      withSkill("/cre", {
        token: { start: 0, end: 4, typed: "cre" },
        name: "create-plan",
      }),
    ).toEqual({ text: "/create-plan ", caret: 13 });
  });

  it("replaces the whole word in the middle of the text, without doubling the space", () => {
    expect(
      withSkill("Fix /tdx it", {
        token: { start: 4, end: 8, typed: "td" },
        name: "tdd",
      }),
    ).toEqual({ text: "Fix /tdd it", caret: 9 });
  });

  it("keeps the line break that follows the word", () => {
    expect(
      withSkill("/t\nnext", {
        token: { start: 0, end: 2, typed: "t" },
        name: "tdd",
      }),
    ).toEqual({ text: "/tdd \nnext", caret: 5 });
  });
});

describe("segmentsOf", () => {
  const names = new Set(["create-plan", "tdd"]);

  it("marks a known skill that starts the text, and leaves the rest as text", () => {
    expect(
      segmentsOf("/create-plan Rate limit", { names, token: null }),
    ).toEqual([
      { kind: "skill", text: "/create-plan", name: "create-plan" },
      { kind: "text", text: " Rate limit" },
    ]);
  });

  it("marks a known skill in the middle of the text, on any line", () => {
    expect(
      segmentsOf("Fix it\nwith /tdd then ship", { names, token: null }),
    ).toEqual([
      { kind: "text", text: "Fix it\nwith " },
      { kind: "skill", text: "/tdd", name: "tdd" },
      { kind: "text", text: " then ship" },
    ]);
  });

  it("leaves an unknown skill, a skill glued to another word and a path as text", () => {
    for (const text of [
      "/deploy now",
      "/tdd, then",
      "x/tdd",
      "/Users/me/tdd",
      "~/Downloads/x.md",
    ]) {
      expect(segmentsOf(text, { names, token: null })).toEqual([
        { kind: "text", text },
      ]);
    }
  });

  it("gives the word under the caret its own segment, which keeps the name of the known skill it spells", () => {
    expect(
      segmentsOf("/tdd and /cr", {
        names,
        token: { start: 9, end: 12, typed: "cr" },
      }),
    ).toEqual([
      { kind: "skill", text: "/tdd", name: "tdd" },
      { kind: "text", text: " and " },
      { kind: "token", text: "/cr", name: null },
    ]);
    expect(
      segmentsOf("/tdd", { names, token: { start: 0, end: 4, typed: "tdd" } }),
    ).toEqual([{ kind: "token", text: "/tdd", name: "tdd" }]);
  });

  it("gives nothing for an empty text, and keeps a final line break in the text", () => {
    expect(segmentsOf("", { names, token: null })).toEqual([]);
    expect(segmentsOf("/tdd\n", { names, token: null })).toEqual([
      { kind: "skill", text: "/tdd", name: "tdd" },
      { kind: "text", text: "\n" },
    ]);
  });
});

describe("menuOf", () => {
  const SHIP = {
    name: "ship",
    description: "Research then build.",
    stepCount: 2,
    launchable: true,
    local: null,
    deletedLocally: false,
  };
  const REVIEW_FLOW = {
    name: "code-review",
    description: null,
    stepCount: 3,
    launchable: true,
    local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    deletedLocally: false,
  };
  const BROKEN = {
    name: "broken",
    description: null,
    stepCount: 1,
    launchable: false,
    local: null,
    deletedLocally: false,
  };
  const FLOWS = [SHIP, REVIEW_FLOW, BROKEN];

  it("lists the flows the repo can launch before the skills, and a flow hides the skill of its name", () => {
    expect(
      menuOf({ flows: FLOWS, skills: SKILLS, token: tokenAt("/", 1) }),
    ).toEqual([
      {
        kind: "flow",
        name: "ship",
        description: "Research then build.",
        stepCount: 2,
        local: null,
        deletedLocally: false,
      },
      {
        kind: "flow",
        name: "code-review",
        description: null,
        stepCount: 3,
        local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
      },
      { kind: "skill", name: "create-plan", description: null },
      { kind: "skill", name: "research-codebase", description: null },
      { kind: "skill", name: "tdd", description: null },
    ]);
  });

  it("filters flows and skills on what was typed", () => {
    expect(
      menuOf({ flows: FLOWS, skills: SKILLS, token: tokenAt("/re", 3) }),
    ).toEqual([
      {
        kind: "flow",
        name: "code-review",
        description: null,
        stepCount: 3,
        local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
      },
      { kind: "skill", name: "research-codebase", description: null },
      { kind: "skill", name: "create-plan", description: null },
    ]);
  });

  it("offers flows only as the first word of the prompt, the only place a flow launches from", () => {
    expect(
      menuOf({ flows: FLOWS, skills: SKILLS, token: tokenAt("Then /sh", 8) }),
    ).toEqual([]);
    expect(
      menuOf({ flows: FLOWS, skills: SKILLS, token: tokenAt("Then /td", 8) }),
    ).toEqual([{ kind: "skill", name: "tdd", description: null }]);
  });

  it("lists nothing without a token", () => {
    expect(menuOf({ flows: FLOWS, skills: SKILLS, token: null })).toEqual([]);
  });
});

describe("localDraftOf", () => {
  const FLOWS = [
    { name: "ship", local: null },
    {
      name: "spike",
      local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    },
  ];

  it("names the local draft a prompt starts with", () => {
    expect(localDraftOf("/spike then ship it", FLOWS)).toBe("spike");
  });

  it("names nothing for a merged flow, a draft further in the prompt, or no flow", () => {
    expect(localDraftOf("/ship", FLOWS)).toBeNull();
    expect(localDraftOf("Then /spike", FLOWS)).toBeNull();
    expect(localDraftOf("/spiked", FLOWS)).toBeNull();
    expect(localDraftOf("", FLOWS)).toBeNull();
  });
});
