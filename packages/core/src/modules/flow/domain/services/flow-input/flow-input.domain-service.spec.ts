import type { FlowInput } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { describe, expect, it } from "vitest";

const inputs = new FlowInputDomainService();

function input(
  name: string,
  rest: Partial<Omit<FlowInput, "name">> = {},
): FlowInput {
  return {
    name,
    types: ["text"],
    required: false,
    default: null,
    label: null,
    description: null,
    options: [],
    many: false,
    min: null,
    max: null,
    suggest: null,
    strict: false,
    secret: false,
    ...rest,
  };
}

function bound(argument: string, declared: FlowInput[]) {
  return inputs.bound(declared, {
    flow: "ship",
    argument,
    argumentSecret: false,
    filled: null,
  });
}

function valueOf(argument: string, declared: FlowInput): string | null {
  const binding = bound(argument, [declared]);
  return binding.kind === "bound" ? (binding.values[0]?.value ?? null) : null;
}

describe("FlowInputDomainService", () => {
  it("fills the first input with the text after /name, recognising the first of its types the text fits", () => {
    const issue = input("issue", { types: ["url", "text"], required: true });

    expect(bound("NW-482", [issue])).toEqual({
      kind: "bound",
      argumentSecret: false,
      values: [{ name: "issue", value: "NW-482", type: "text", secret: false }],
    });
    expect(bound("https://example.com/issues/482", [issue])).toEqual({
      kind: "bound",
      argumentSecret: false,
      values: [
        {
          name: "issue",
          value: "https://example.com/issues/482",
          type: "url",
          secret: false,
        },
      ],
    });
  });

  it("gives the other inputs their default, and leaves out an empty one that is not required", () => {
    expect(
      bound("NW-482", [
        input("issue"),
        input("base", { types: ["branch"], default: "main" }),
        input("notes"),
      ]),
    ).toEqual({
      kind: "bound",
      argumentSecret: false,
      values: [
        { name: "issue", value: "NW-482", type: "text", secret: false },
        { name: "base", value: "main", type: "branch", secret: false },
      ],
    });
  });

  it("recognises a number in its bounds, a switch, a day and a choice among its options", () => {
    expect(valueOf("42", input("n", { types: ["number"], min: 1 }))).toBe("42");
    expect(valueOf("0", input("n", { types: ["number"], min: 1 }))).toBeNull();
    expect(valueOf("Yes", input("s", { types: ["switch"] }))).toBe("true");
    expect(valueOf("2026-12-18", input("d", { types: ["date"] }))).toBe(
      "2026-12-18",
    );
    expect(valueOf("18/12", input("d", { types: ["date"] }))).toBeNull();
    expect(
      valueOf(
        "minor, patch",
        input("k", {
          types: ["choice"],
          options: ["minor", "patch"],
          many: true,
        }),
      ),
    ).toBe("minor,patch");
    expect(
      valueOf("major", input("k", { types: ["choice"], options: ["minor"] })),
    ).toBeNull();
  });

  it("refuses the launch, naming the input, when a required one is missing or no type fits its text", () => {
    expect(bound("", [input("issue", { required: true })])).toEqual({
      kind: "refused",
      reason: "/ship needs its issue: type it after /ship.",
    });
    expect(
      bound("NW-482", [
        input("issue"),
        input("goal", { types: ["prompt"], required: true }),
      ]),
    ).toEqual({
      kind: "refused",
      reason: "/ship needs its goal, and it has no default.",
    });
    expect(
      bound("two words\nand a line", [
        input("issue", { types: ["url", "text"] }),
      ]),
    ).toEqual({
      kind: "refused",
      reason:
        '/ship takes url or text for issue, and "two words\nand a line" is not one.',
    });
  });

  it("refuses a secret input of no type it takes without repeating its value", () => {
    expect(
      bound("hunter2", [input("port", { types: ["number"], secret: true })]),
    ).toEqual({
      kind: "refused",
      reason: "/ship takes number for port, and what you typed is not one.",
    });
  });

  it("binds the values a form filled by name instead of the text after /name, each empty one taking its default", () => {
    const declared = [
      input("goal", { types: ["prompt"], required: true }),
      input("issue", { types: ["url", "text"] }),
      input("base", { types: ["branch"], default: "origin/main" }),
    ];

    expect(
      inputs.bound(declared, {
        flow: "ship",
        argument: "",
        argumentSecret: false,
        filled: { goal: "Add a dark theme", issue: "NW-482", base: "" },
      }),
    ).toEqual({
      kind: "bound",
      argumentSecret: false,
      values: [
        {
          name: "goal",
          value: "Add a dark theme",
          type: "prompt",
          secret: false,
        },
        { name: "issue", value: "NW-482", type: "text", secret: false },
        { name: "base", value: "origin/main", type: "branch", secret: false },
      ],
    });
  });

  it("refuses a form that leaves a required input empty, or names an input the flow does not declare", () => {
    const goal = input("goal", { types: ["prompt"], required: true });

    expect(
      inputs.bound([goal], {
        flow: "ship",
        argument: "",
        argumentSecret: false,
        filled: { goal: " " },
      }),
    ).toEqual({ kind: "refused", reason: "/ship needs its goal." });
    expect(
      inputs.bound([goal], {
        flow: "ship",
        argument: "",
        argumentSecret: false,
        filled: { goal: "Ship it", colour: "red" },
      }),
    ).toEqual({ kind: "refused", reason: "/ship has no input named colour." });
  });

  it("names a missing input by its label, and refuses text after /name next to inputs filled by name", () => {
    const goal = input("goal", { types: ["prompt"], required: true });

    expect(
      inputs.bound([{ ...goal, label: "Goal" }], {
        flow: "ship",
        argument: "",
        argumentSecret: false,
        filled: {},
      }),
    ).toEqual({ kind: "refused", reason: "/ship needs its Goal." });
    expect(
      inputs.bound([goal], {
        flow: "ship",
        argument: "Ship it",
        argumentSecret: false,
        filled: { goal: "Ship it" },
      }),
    ).toEqual({
      kind: "refused",
      reason: "/ship takes its inputs by name or after its token, not both.",
    });
  });

  it("titles a run with inputs by the flow and its first input, by the flow alone when that input is secret, and one without inputs as before", () => {
    const named = { flow: "ship", argument: "NW-482" };

    expect(
      inputs.titleOf(named, [
        { name: "issue", value: "NW-482", type: "text", secret: false },
      ]),
    ).toBe("/ship NW-482");
    expect(
      inputs.titleOf(named, [
        { name: "token", value: "hunter2", type: "text", secret: true },
      ]),
    ).toBe("/ship");
    expect(inputs.titleOf(named, null)).toBe("NW-482");
    expect(inputs.titleOf({ flow: "ship", argument: "" }, null)).toBe("/ship");
  });

  it("leaves the JSON of a list input out of the title", () => {
    const named = { flow: "try", argument: "" };
    const list = {
      name: "approaches",
      value: '["fast","safe"]',
      type: "list" as const,
      secret: false,
    };

    expect(inputs.titleOf(named, [list])).toBe("/try");
    expect(
      inputs.titleOf(named, [
        list,
        { name: "goal", value: "cache", type: "text", secret: false },
      ]),
    ).toBe("/try cache");
  });

  it("marks the argument secret when the first input it fills is secret, or when it carries a secret, and that input secret with it", () => {
    const token = input("token", { secret: true });
    const goal = input("goal");

    expect(bound("s3cret", [token, goal])).toMatchObject({
      argumentSecret: true,
      values: [{ name: "token", secret: true }],
    });
    expect(
      inputs.bound([goal, token], {
        flow: "ship",
        argument: "k3y",
        argumentSecret: true,
        filled: null,
      }),
    ).toMatchObject({
      argumentSecret: true,
      values: [{ name: "goal", value: "k3y", secret: true }],
    });
    expect(
      inputs.bound([token], {
        flow: "ship",
        argument: "",
        argumentSecret: false,
        filled: { token: "s3cret" },
      }),
    ).toMatchObject({ argumentSecret: false });
    expect(bound("plain", [goal])).toMatchObject({ argumentSecret: false });
  });

  it("refuses a value the argument fills without repeating it when the argument carries a secret", () => {
    expect(
      inputs.bound([input("port", { types: ["number"] })], {
        flow: "ship",
        argument: "hunter2",
        argumentSecret: true,
        filled: null,
      }),
    ).toEqual({
      kind: "refused",
      reason: "/ship takes number for port, and what you typed is not one.",
    });
  });

  it("names every input at fault: unknown, missing or not of its type", () => {
    const declared = [
      input("client", { required: true, label: "Client" }),
      input("count", { types: ["number"] }),
      input("week", { required: true, default: "51" }),
    ];

    expect(inputs.faultsOf(declared, { count: "many", old: "x" })).toEqual([
      { name: "old", label: null, kind: "unknown" },
      { name: "client", label: "Client", kind: "missing" },
      { name: "count", label: null, kind: "invalid" },
    ]);
    expect(inputs.faultsOf(declared, { client: "acme", count: "3" })).toEqual(
      [],
    );
  });
});
