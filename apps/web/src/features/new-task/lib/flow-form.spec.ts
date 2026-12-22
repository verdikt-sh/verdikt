import type { FlowInput } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  controlOf,
  filledOf,
  initialValuesOf,
  labelOf,
  missingOf,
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
  ] as const)("gives %j the %s control", (types, control) => {
    expect(controlOf(input({ types: [...types] }))).toBe(control);
  });

  it("gives a flow input of several types a text box that takes either", () => {
    expect(controlOf(input({ types: ["url", "text"] }))).toBe("text");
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

describe("missingOf", () => {
  const inputs = [
    input({ name: "goal", required: true }),
    input({ name: "base", required: true, default: "origin/main" }),
    input({ name: "issue" }),
    input({ name: "note", required: true, default: "" }),
  ];

  it("names each required input left empty whose default is empty too", () => {
    expect(
      missingOf({ token: "/ship", inputs }, { goal: " ", base: "", issue: "" }),
    ).toEqual({ goal: "/ship needs its goal.", note: "/ship needs its note." });
  });

  it("names nothing once the required inputs are filled", () => {
    expect(
      missingOf(
        { token: "/ship", inputs },
        { goal: "Ship it", base: "", note: "Soon" },
      ),
    ).toEqual({});
  });
});

describe("missingOf, a list of variants", () => {
  it("names a list whose variants are all unchecked, even when it is optional", () => {
    const variants = input({
      name: "variants",
      types: ["list"],
      default: "careful\nterse",
    });

    expect(
      missingOf({ token: "/ship", inputs: [variants] }, { variants: "[]" }),
    ).toEqual({ variants: "/ship has no variant to run. Check at least one." });
    expect(
      missingOf(
        { token: "/ship", inputs: [variants] },
        { variants: '["terse"]' },
      ),
    ).toEqual({});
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
