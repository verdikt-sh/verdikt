import { describe, expect, it } from "vitest";

import {
  callsOf,
  localDraftOf,
  menuOf,
  recalled,
  segmentsOf,
  tokenAt,
  withSkill,
} from "~/lib/skill-tokens";

const SKILLS = ["code-review", "create-plan", "research-codebase", "tdd"].map(
  (name) => ({ name, description: null, level: "project" as const }),
);

describe("tokenAt", () => {
  it("finds a / that starts the text, with what follows it up to the caret", () => {
    expect(tokenAt("/", { caret: 1 })).toEqual({
      sign: "/",
      start: 0,
      end: 1,
      typed: "",
    });
    expect(tokenAt("/cre", { caret: 4 })).toEqual({
      sign: "/",
      start: 0,
      end: 4,
      typed: "cre",
    });
  });

  it("finds a / that starts a word in the middle of the text", () => {
    expect(tokenAt("Fix it with /tdd then ship", { caret: 16 })).toEqual({
      sign: "/",
      start: 12,
      end: 16,
      typed: "tdd",
    });
    expect(tokenAt("First line\n/re", { caret: 14 })).toEqual({
      sign: "/",
      start: 11,
      end: 14,
      typed: "re",
    });
  });

  it("covers the whole word around the caret, and filters on what is before it", () => {
    expect(tokenAt("go /create-plan now", { caret: 7 })).toEqual({
      sign: "/",
      start: 3,
      end: 15,
      typed: "cre",
    });
  });

  it("keeps any character but a blank, so a name with : or . filters", () => {
    expect(tokenAt("/plugin:cmd.x", { caret: 13 })).toEqual({
      sign: "/",
      start: 0,
      end: 13,
      typed: "plugin:cmd.x",
    });
  });

  it("finds nothing when the / does not start a word, or the caret is past a blank", () => {
    expect(tokenAt("~/Downloads/x.md", { caret: 16 })).toBeNull();
    expect(tokenAt("and/or", { caret: 6 })).toBeNull();
    expect(tokenAt("/tdd ", { caret: 5 })).toBeNull();
    expect(tokenAt("", { caret: 0 })).toBeNull();
    expect(tokenAt("Fix /tdd", { caret: 3 })).toBeNull();
  });
});

describe("withSkill", () => {
  it("replaces the word with the skill's name and a space, the caret after it", () => {
    expect(
      withSkill("/cre", {
        token: { sign: "/", start: 0, end: 4, typed: "cre" },
        call: "/create-plan",
      }),
    ).toEqual({ text: "/create-plan ", caret: 13 });
  });

  it("replaces the whole word in the middle of the text, without doubling the space", () => {
    expect(
      withSkill("Fix /tdx it", {
        token: { sign: "/", start: 4, end: 8, typed: "td" },
        call: "/tdd",
      }),
    ).toEqual({ text: "Fix /tdd it", caret: 9 });
  });

  it("keeps the line break that follows the word", () => {
    expect(
      withSkill("/t\nnext", {
        token: { sign: "/", start: 0, end: 2, typed: "t" },
        call: "/tdd",
      }),
    ).toEqual({ text: "/tdd \nnext", caret: 5 });
  });
});

describe("segmentsOf", () => {
  const calls = callsOf({ flows: [], skills: SKILLS });

  it("marks a known skill that starts the text, and leaves the rest as text", () => {
    expect(
      segmentsOf("/create-plan Rate limit", { calls, token: null }),
    ).toEqual([
      { kind: "skill", text: "/create-plan", name: "create-plan" },
      { kind: "text", text: " Rate limit" },
    ]);
  });

  it("marks a known skill in the middle of the text, on any line", () => {
    expect(
      segmentsOf("Fix it\nwith /tdd then ship", { calls, token: null }),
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
      expect(segmentsOf(text, { calls, token: null })).toEqual([
        { kind: "text", text },
      ]);
    }
  });

  it("gives the word under the caret its own segment, which keeps the name of the known skill it spells", () => {
    expect(
      segmentsOf("/tdd and /cr", {
        calls,
        token: { sign: "/", start: 9, end: 12, typed: "cr" },
      }),
    ).toEqual([
      { kind: "skill", text: "/tdd", name: "tdd" },
      { kind: "text", text: " and " },
      { kind: "token", text: "/cr", name: null },
    ]);
    expect(
      segmentsOf("/tdd", {
        calls,
        token: { sign: "/", start: 0, end: 4, typed: "tdd" },
      }),
    ).toEqual([{ kind: "token", text: "/tdd", name: "tdd" }]);
  });

  it("gives nothing for an empty text, and keeps a final line break in the text", () => {
    expect(segmentsOf("", { calls, token: null })).toEqual([]);
    expect(segmentsOf("/tdd\n", { calls, token: null })).toEqual([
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
    onCheckout: false,
    launchable: true,
    local: null,
    deletedLocally: false,
  };
  const REVIEW_FLOW = {
    name: "code-review",
    description: null,
    stepCount: 3,
    onCheckout: false,
    launchable: true,
    local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    deletedLocally: false,
  };
  const BROKEN = {
    name: "broken",
    description: null,
    stepCount: 1,
    onCheckout: false,
    launchable: false,
    local: null,
    deletedLocally: false,
  };
  const FLOWS = [SHIP, REVIEW_FLOW, BROKEN];

  it("lists the flows the repo can launch before the skills, and a flow hides the skill of its name", () => {
    expect(
      menuOf({
        flows: FLOWS,
        skills: SKILLS,
        token: tokenAt("/", { caret: 1 }),
      }),
    ).toEqual([
      {
        kind: "flow",
        call: "/ship",
        name: "ship",
        description: "Research then build.",
        stepCount: 2,
        local: null,
        deletedLocally: false,
      },
      {
        kind: "flow",
        call: "/code-review",
        name: "code-review",
        description: null,
        stepCount: 3,
        local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
      },
      {
        kind: "skill",
        call: "/create-plan",
        name: "create-plan",
        description: null,
        level: "project",
      },
      {
        kind: "skill",
        call: "/research-codebase",
        name: "research-codebase",
        description: null,
        level: "project",
      },
      {
        kind: "skill",
        call: "/tdd",
        name: "tdd",
        description: null,
        level: "project",
      },
    ]);
  });

  it("filters flows and skills on what was typed", () => {
    expect(
      menuOf({
        flows: FLOWS,
        skills: SKILLS,
        token: tokenAt("/re", { caret: 3 }),
      }),
    ).toEqual([
      {
        kind: "flow",
        call: "/code-review",
        name: "code-review",
        description: null,
        stepCount: 3,
        local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
      },
      {
        kind: "skill",
        call: "/research-codebase",
        name: "research-codebase",
        description: null,
        level: "project",
      },
      {
        kind: "skill",
        call: "/create-plan",
        name: "create-plan",
        description: null,
        level: "project",
      },
    ]);
  });

  it("offers flows only as the first word of the prompt, the only place a flow launches from", () => {
    expect(
      menuOf({
        flows: FLOWS,
        skills: SKILLS,
        token: tokenAt("Then /sh", { caret: 8 }),
      }),
    ).toEqual([]);
    expect(
      menuOf({
        flows: FLOWS,
        skills: SKILLS,
        token: tokenAt("Then /td", { caret: 8 }),
      }),
    ).toEqual([
      {
        kind: "skill",
        call: "/tdd",
        name: "tdd",
        description: null,
        level: "project",
      },
    ]);
  });

  it("lists nothing without a token", () => {
    expect(menuOf({ flows: FLOWS, skills: SKILLS, token: null })).toEqual([]);
  });
});

describe("the calls of an agent with a sign of its own", () => {
  const sign = "$";
  const SHIP = {
    name: "tdd",
    description: null,
    stepCount: 2,
    launchable: true,
    local: null,
    deletedLocally: false,
  };

  function callsAt(text: string): string[] {
    const token = tokenAt(text, { caret: text.length, sign });
    return menuOf({ flows: [SHIP], skills: SKILLS, token, sign }).map(
      ({ call }) => call,
    );
  }

  it("lists its skills under its sign, and the flows with them under a / alone", () => {
    expect(callsAt("$")).toEqual([
      "$code-review",
      "$create-plan",
      "$research-codebase",
      "$tdd",
    ]);
    expect(callsAt("/td")).toEqual(["/tdd", "$tdd"]);
    expect(callsAt("Then /td")).toEqual(["$tdd"]);
    expect(callsAt("costs 5$")).toEqual([]);
    expect(tokenAt("$td", { caret: 3 })).toBeNull();
  });

  it("writes the call that works in place of what was typed", () => {
    const token = tokenAt("Then /td", { caret: 8, sign });

    expect(
      token === null ? null : withSkill("Then /td", { token, call: "$tdd" }),
    ).toEqual({ text: "Then $tdd ", caret: 10 });
  });

  it("marks its calls anywhere, and a / only where the start of a session turns it into its sign", () => {
    const calls = callsOf({ flows: [], skills: SKILLS, sign });

    expect(
      segmentsOf("/tdd then $tdd or /tdd", { calls, token: null }),
    ).toEqual([
      { kind: "skill", text: "/tdd", name: "tdd" },
      { kind: "text", text: " then " },
      { kind: "skill", text: "$tdd", name: "tdd" },
      { kind: "text", text: " or /tdd" },
    ]);
  });

  it("goes from one sign to the other for the skills it knows, and leaves the rest", () => {
    const text = "/tdd it, then\n/create-plan in /tmp";
    const moved = recalled(text, { skills: SKILLS, from: "/", to: sign });

    expect(moved).toBe("$tdd it, then\n$create-plan in /tmp");
    expect(recalled(moved, { skills: SKILLS, from: sign, to: "/" })).toBe(text);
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
