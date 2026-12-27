import { ToolArgumentsDomainService } from "@repo/core/modules/tool/domain/services/tool-arguments/tool-arguments.domain-service";
import type { ToolInput } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const service = new ToolArgumentsDomainService();

function input(name: string, more: Partial<ToolInput> = {}): ToolInput {
  return {
    name,
    type: "text",
    required: false,
    default: null,
    options: [],
    min: null,
    max: null,
    many: false,
    description: null,
    ...more,
  };
}

function read(inputs: ToolInput[], values: Record<string, string[]>) {
  return service.argumentsOf(inputs, { values, arguments: [] });
}

describe("ToolArgumentsDomainService", () => {
  it("writes each filled input as --name value, in the order of the header", () => {
    expect(
      read([input("name"), input("note"), input("limit", { type: "number" })], {
        limit: ["5"],
        name: ["acme"],
        note: [""],
      }),
    ).toEqual({ args: ["--name", "acme", "--limit", "5"], problems: [] });
  });

  it.each(["a b", `"it's"`, "é à 你好", "two\nlines", "$HOME; ls", "  "])(
    "leaves %j as it was typed",
    (value) => {
      expect(read([input("name")], { name: [value] }).args).toEqual([
        "--name",
        value,
      ]);
    },
  );

  it.each(["-3", "--force", "-"])("sticks %s to its name", (value) => {
    expect(read([input("name")], { name: [value] }).args).toEqual([
      `--name=${value}`,
    ]);
  });

  it("writes a switch alone when it is on, and nothing when it is off", () => {
    const inputs = ["notify", "dry", "quiet"].map((name) =>
      input(name, { type: "switch" }),
    );

    expect(read(inputs, { notify: ["true"], dry: ["false"] }).args).toEqual([
      "--notify",
    ]);
  });

  it("repeats the name of an input that takes many values", () => {
    const tag = input("tag", { many: true });

    expect(read([tag], { tag: ["a", "", "-b"] }).args).toEqual([
      "--tag",
      "a",
      "--tag=-b",
    ]);
  });

  it("gives the default of an input left out, not of one emptied", () => {
    const size = input("size", { default: "10", type: "number" });

    expect(read([size], {}).args).toEqual(["--size", "10"]);
    expect(read([size], { size: [] }).args).toEqual([]);
    expect(read([size], { size: [""] }).args).toEqual([]);
  });

  it("passes the arguments in order when the tool declares no input", () => {
    const args = ["-v", "a b", ""];

    expect(service.argumentsOf([], { values: {}, arguments: args })).toEqual({
      args,
      problems: [],
    });
  });

  it.each<{
    what: string;
    asked: Partial<ToolInput>;
    given: string[];
    problem: string;
  }>([
    {
      what: "a required one left empty",
      asked: { required: true },
      given: [""],
      problem: "is required.",
    },
    {
      what: "two values for one",
      asked: {},
      given: ["a", "b"],
      problem: "takes one value.",
    },
    {
      what: "words for a number",
      asked: { type: "number" },
      given: ["ten"],
      problem: "is a number, not ten.",
    },
    {
      what: "a hexadecimal number",
      asked: { type: "number" },
      given: ["0x10"],
      problem: "is a number, not 0x10.",
    },
    {
      what: "a number under its min",
      asked: { type: "number", min: 1 },
      given: ["-3"],
      problem: "is at least 1.",
    },
    {
      what: "a number above its max",
      asked: { type: "number", max: 9.5 },
      given: ["10"],
      problem: "is at most 9.5.",
    },
    {
      what: "a choice out of its options",
      asked: { type: "choice", options: ["a", "b", "c"] },
      given: ["d"],
      problem: "is a, b or c, not d.",
    },
    {
      what: "a switch neither on nor off",
      asked: { type: "switch" },
      given: ["yes"],
      problem: "is true or false, not yes.",
    },
    {
      what: "a null character",
      asked: {},
      given: ["a\0b"],
      problem: "holds a null character.",
    },
  ])("refuses $what", ({ asked, given, problem }) => {
    expect(read([input("x", asked)], { x: given })).toEqual({
      args: [],
      problems: [`--x ${problem}`],
    });
  });

  it("names every problem at once, and the closest option of an unknown one", () => {
    expect(
      read([input("query", { required: true })], { qeury: ["a"] }).problems,
    ).toEqual([
      "--qeury is not an option of this tool. Did you mean --query?",
      "--query is required.",
    ]);
  });

  it("refuses arguments for a tool with inputs, and names for one without", () => {
    expect(
      service.argumentsOf([input("name")], { values: {}, arguments: ["a"] })
        .problems,
    ).toEqual(["This tool takes its values by name, such as --name."]);
    expect(read([], { name: ["a"] }).problems).toEqual([
      "--name is not an option of this tool: it takes a list of arguments.",
    ]);
  });

  it("says every value a tool runs with, in the order of its inputs, and which are defaults", () => {
    expect(
      service.effectiveOf(
        [
          input("env", { default: "production" }),
          input("note"),
          input("limit", { type: "number", default: "5" }),
          input("tags", { many: true }),
          input("region", { default: "eu" }),
        ],
        {
          values: { tags: ["a", "", "b"], limit: ["9"], region: [""] },
          arguments: [],
        },
      ),
    ).toEqual({
      given: {
        values: { env: ["production"], limit: ["9"], tags: ["a", "b"] },
        arguments: [],
      },
      defaults: ["env"],
    });
  });

  it("leaves the arguments of a tool without inputs as they are", () => {
    const given = { values: {}, arguments: ["cats", "--all"] };

    expect(service.effectiveOf([], given)).toEqual({ given, defaults: [] });
  });
});
