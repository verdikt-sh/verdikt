import type { FlowInput } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  controlOf,
  filledOf,
  initialValuesOf,
  labelOf,
  unmetOf,
  refusedOf,
  toggled,
} from "~/features/new-task/lib/flow-form";

function input(overrides: Partial<FlowInput> = {}): FlowInput {
  return {
    name: "goal",
    types: ["prompt"],
    required: false,
    default: null,
    label: null,
    description: null,
    options: [],
    many: false,
    min: null,
    max: null,
    suggests: false,
    strict: false,
    secret: false,
    items: null,
    budget: null,
    ...overrides,
  };
}

describe("controlOf", () => {
  it.each([
    [["switch"], "switch"],
    [["number"], "number"],
    [["date"], "date"],
    [["prompt"], "textarea"],
    [["list"], "variants"],
    [["url"], "url"],
    [["text"], "text"],
    [["path"], "code"],
    [["file"], "code"],
    [["branch"], "code"],
    [["member"], "text"],
    [["model"], "model"],
    [["skill"], "skill"],
  ] as const)("gives %j the %s control", (types, control) => {
    expect(controlOf(input({ types: [...types] }))).toBe(control);
  });

  it("gives a flow input of several types a text box that takes either", () => {
    expect(controlOf(input({ types: ["url", "text"] }))).toBe("text");
  });

  it("gives a flow input that also takes a prompt a box of several lines", () => {
    expect(controlOf(input({ types: ["url", "prompt"] }))).toBe("textarea");
  });

  it("gives a choice without options a text box", () => {
    expect(controlOf(input({ types: ["choice"], options: [] }))).toBe("text");
    expect(controlOf(input({ types: ["choice"], options: ["a", "b"] }))).toBe(
      "choice",
    );
  });
});

describe("labelOf", () => {
  it("takes the label, or else the name", () => {
    expect(labelOf(input({ label: "Goal of the run" }))).toBe(
      "Goal of the run",
    );
    expect(labelOf(input())).toBe("goal");
  });
});

describe("initialValuesOf", () => {
  it("starts each flow input from its default, a switch from off", () => {
    expect(
      initialValuesOf({
        source: null,
        inputs: [
          input({ name: "base", types: ["branch"], default: "origin/main" }),
          input({ name: "goal" }),
          input({ name: "draft", types: ["switch"] }),
        ],
      }),
    ).toEqual({ base: "origin/main", goal: "", draft: "false" });
  });

  it("starts a list from every variant it lists, as a JSON list", () => {
    expect(
      initialValuesOf({
        source: null,
        inputs: [
          input({
            name: "variants",
            types: ["list"],
            default: "careful\nterse",
            items: [
              { value: "careful", label: "careful", budget: null },
              { value: "terse", label: "terse", budget: null },
            ],
          }),
          input({ name: "empty", types: ["list"] }),
        ],
      }),
    ).toEqual({ variants: '["careful","terse"]', empty: "" });
  });

  it("starts a branch without a default from the base the flow was read at", () => {
    expect(
      initialValuesOf({
        source: { kind: "base", ref: "origin/trunk", commit: "a1b2c3d" },
        inputs: [input({ name: "base", types: ["branch"] })],
      }),
    ).toEqual({ base: "origin/trunk" });
  });
});

describe("unmetOf", () => {
  const inputs = [
    input({ name: "goal", required: true }),
    input({ name: "base", required: true, default: "origin/main" }),
    input({ name: "issue" }),
    input({ name: "note", required: true, default: "" }),
  ];

  it("names each required input left empty whose default is empty too", () => {
    expect(
      unmetOf({ token: "/ship", inputs }, { goal: " ", base: "", issue: "" }),
    ).toEqual({ goal: "/ship needs its goal.", note: "/ship needs its note." });
  });

  it("names nothing once the required inputs are filled", () => {
    expect(
      unmetOf(
        { token: "/ship", inputs },
        { goal: "Ship it", base: "", note: "Soon" },
      ),
    ).toEqual({});
  });
});

describe("unmetOf, for a web address", () => {
  const link = input({ name: "link", types: ["url"] });

  it.each(["not a url", "ftp://example.com", "https://"])(
    "refuses %j",
    (value) => {
      expect(
        unmetOf({ token: "/ship", inputs: [link] }, { link: value }),
      ).toEqual({ link: "A web address, such as https://example.com." });
    },
  );

  it.each(["", "https://example.com/a?b=c"])("takes %j", (value) => {
    expect(
      unmetOf({ token: "/ship", inputs: [link] }, { link: value }),
    ).toEqual({});
  });
});

describe("refusedOf", () => {
  it.each([
    [{ min: null, max: 5 }, "6", "5 at most."],
    [{ min: 1, max: null }, "0", "1 at least."],
    [{ min: 1, max: 5 }, "6", "5 at most."],
  ])(
    "says the bounds %j of a number as soon as it leaves them",
    (bounds, value, reason) => {
      const rounds = input({ name: "rounds", types: ["number"], ...bounds });

      expect(refusedOf([rounds], { rounds: value })).toEqual({
        rounds: reason,
      });
    },
  );

  it("accepts a number at its bounds, and one left empty", () => {
    const rounds = input({ name: "rounds", types: ["number"], min: 1, max: 5 });

    expect(refusedOf([rounds], { rounds: "5" })).toEqual({});
    expect(refusedOf([rounds], { rounds: "1" })).toEqual({});
    expect(refusedOf([rounds], { rounds: "" })).toEqual({});
  });

  it("asks for one variant when all are unchecked, even when the list is optional", () => {
    const variants = input({
      name: "variants",
      types: ["list"],
      default: "careful\nterse",
    });

    expect(refusedOf([variants], { variants: "[]" })).toEqual({
      variants: "Check at least one variant.",
    });
    expect(refusedOf([variants], { variants: '["terse"]' })).toEqual({});
  });

  it("says the limit of a text over 100,000 characters", () => {
    const goal = input({ name: "goal" });

    expect(refusedOf([goal], { goal: "a".repeat(100_000) })).toEqual({});
    expect(refusedOf([goal], { goal: "a".repeat(100_001) })).toEqual({
      goal: "100,000 characters at most. Put the rest in a file.",
    });
  });
});

describe("filledOf", () => {
  it("sends each value by name, trimmed, and leaves empty ones out", () => {
    expect(
      filledOf([input({ name: "goal" }), input({ name: "issue" })], {
        goal: "  Ship it ",
        issue: "",
      }),
    ).toEqual({ goal: "Ship it" });
  });
});

describe("toggled", () => {
  it("adds or removes an option of a comma-separated value, in option order", () => {
    const options = ["api", "web", "docs"];
    expect(toggled({ value: "", option: "web", options })).toBe("web");
    expect(toggled({ value: "web", option: "api", options })).toBe("api, web");
    expect(toggled({ value: "api, web", option: "api", options })).toBe("web");
  });
});
