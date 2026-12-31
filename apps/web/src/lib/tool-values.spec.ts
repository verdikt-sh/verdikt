import { describe, expect, it } from "vitest";

import { toolInput } from "~/__tests__/tools";
import {
  ARGUMENTS,
  givenOf,
  givenText,
  leftEmptyOf,
  rangeText,
  typedOf,
  valueProblem,
} from "~/lib/tool-values";

const NOTHING_MASKED = { masked: { values: [], arguments: false } };

const NAME = toolInput("name");
const SEATS = toolInput("seats", {
  type: "number",
  required: false,
  min: 1,
  max: 50,
});
const PLAN = toolInput("plan", {
  type: "choice",
  required: false,
  default: "pro",
  options: ["free", "pro"],
});
const WELCOME = toolInput("welcome", { type: "switch", required: false });
const TAG = toolInput("tag", { many: true, required: false });

describe("givenOf", () => {
  it("passes what is filled, and leaves the rest to the script", () => {
    expect(
      givenOf([NAME, SEATS, PLAN, WELCOME, TAG], { name: " Acme " }),
    ).toEqual({ values: { name: ["Acme"], plan: ["pro"] }, arguments: [] });
  });

  it("says that a default was emptied, or switched off", () => {
    const on = toolInput("notify", { type: "switch", default: "true" });
    expect(givenOf([PLAN, on], { plan: "", notify: "false" })).toEqual({
      values: { plan: [], notify: ["false"] },
      arguments: [],
    });
  });

  it("passes one value per line of a field that takes many", () => {
    expect(givenOf([TAG], { tag: "new client\n\n  beta " })).toEqual({
      values: { tag: ["new client", "beta"] },
      arguments: [],
    });
  });

  it("passes one argument per line to a tool without fields, as typed", () => {
    expect(givenOf([], { "": "--file\n out/a b.json\n" })).toEqual({
      values: {},
      arguments: ["--file", " out/a b.json"],
    });
  });
});

describe("typedOf", () => {
  it("fills the form again with what a run was given", () => {
    const typed = { name: "Acme", tag: "a\nb", plan: "", welcome: "true" };
    const inputs = [NAME, PLAN, WELCOME, TAG];
    const given = givenOf(inputs, typed);
    expect(
      givenOf(inputs, typedOf(inputs, { ...given, ...NOTHING_MASKED })),
    ).toEqual(given);
  });

  it("empties the field a run did not fill", () => {
    expect(
      typedOf([SEATS], { values: {}, arguments: [], ...NOTHING_MASKED }),
    ).toEqual({
      seats: "",
    });
  });

  it("fills the arguments again", () => {
    expect(
      typedOf([], { values: {}, arguments: ["a", "b"], ...NOTHING_MASKED }),
    ).toEqual({
      "": "a\nb",
    });
  });
});

describe("typedOf a run that was given a secret", () => {
  it("empties each field that held one, and fills the others", () => {
    const given = {
      values: { name: ["•••• MY_KEY"], tag: ["a"] },
      arguments: [],
      masked: { values: ["name"], arguments: false },
    };
    expect(typedOf([NAME, TAG], given)).toEqual({ name: "", tag: "a" });
    expect(leftEmptyOf(given)).toEqual(["name"]);
  });

  it("empties the arguments whole", () => {
    const given = {
      values: {},
      arguments: ["a", "•••• MY_KEY"],
      masked: { values: [], arguments: true },
    };
    expect(typedOf([], given)).toEqual({ [ARGUMENTS]: "" });
    expect(leftEmptyOf(given)).toEqual([ARGUMENTS]);
  });
});

describe("valueProblem", () => {
  it.each([
    [NAME, "", "The tool needs name."],
    [NAME, "Acme", null],
    [SEATS, "", null],
    [SEATS, "many", "Type a number."],
    [SEATS, "0", "At least 1."],
    [SEATS, "51", "At most 50."],
    [SEATS, "2.5", null],
    [{ ...SEATS, many: true }, "2\n51", "At most 50."],
    [{ ...PLAN, many: true }, "pro\nmax", "Pick among free and pro."],
  ])("reads %o given %j", (input, value, problem) => {
    expect(valueProblem(input, { [input.name]: value })).toBe(problem);
  });
});

it("shows the values of a run on one line", () => {
  expect(
    givenText({ values: { name: ["Acme"], tag: ["a", "b"] }, arguments: [] }),
  ).toBe("Acme, a, b");
  expect(givenText({ values: {}, arguments: ["-x", "1"] })).toBe("-x, 1");
});

it("says the limits of a number, whichever are there", () => {
  expect(rangeText({ min: 1, max: 100 })).toBe("From 1 to 100");
  expect(rangeText({ min: 0, max: null })).toBe("At least 0");
  expect(rangeText({ min: null, max: 9 })).toBe("At most 9");
  expect(rangeText({ min: null, max: null })).toBeNull();
});
