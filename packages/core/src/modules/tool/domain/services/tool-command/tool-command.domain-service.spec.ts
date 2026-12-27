import { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
import type {
  ToolInput,
  ToolInputType,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const service = new ToolCommandDomainService();

function input(name: string, type: ToolInputType = "text"): ToolInput {
  return {
    name,
    type,
    required: false,
    default: null,
    options: [],
    min: null,
    max: null,
    many: false,
    description: null,
  };
}

const INPUTS = [
  input("query"),
  input("limit", "number"),
  input("all", "switch"),
];

describe("ToolCommandDomainService", () => {
  it.each([
    { words: [], asked: { kind: "help" } },
    { words: ["--help"], asked: { kind: "help" } },
    { words: ["list"], asked: { kind: "list", within: [] } },
    {
      words: ["list", "videos/", "stats"],
      asked: { kind: "list", within: ["videos", "stats"] },
    },
    { words: ["show", "a/b"], asked: { kind: "show", name: "a/b" } },
    { words: ["wait", "c1"], asked: { kind: "wait", callId: "c1" } },
    { words: ["check"], asked: { kind: "check", name: null } },
    { words: ["check", "a/b"], asked: { kind: "check", name: "a/b" } },
    {
      words: ["run", "a/b", "--x", "1"],
      asked: { kind: "run", name: "a/b", words: ["--x", "1"] },
    },
    {
      words: ["runs", "--failed", "--since", "12h"],
      asked: { kind: "failed-runs", since: "12h" },
    },
    {
      words: ["runs", "--since=2026-12-20", "--failed"],
      asked: { kind: "failed-runs", since: "2026-12-20" },
    },
    {
      words: ["runs", "--failed"],
      asked: { kind: "failed-runs", since: "7d" },
    },
    { words: ["runs"], asked: { kind: "unreadable" } },
    { words: ["runs", "--since", "7d"], asked: { kind: "unreadable" } },
    { words: ["runs", "--failed", "a/b"], asked: { kind: "unreadable" } },
    {
      words: ["runs", "--failed", "--tool", "a/b"],
      asked: { kind: "unreadable" },
    },
    { words: ["runs", "--failed", "--since"], asked: { kind: "unreadable" } },
    { words: ["guide"], asked: { kind: "guide" } },
    { words: ["guide", "a/b"], asked: { kind: "unreadable" } },
    { words: ["run"], asked: { kind: "unreadable" } },
    { words: ["show"], asked: { kind: "unreadable" } },
    { words: ["show", "a", "b"], asked: { kind: "unreadable" } },
    { words: ["trust", "a/b"], asked: { kind: "unreadable" } },
    { words: ["answer", "q1", "yes"], asked: { kind: "unreadable" } },
  ])("reads $words", ({ words, asked }) => {
    expect(service.read(words)).toEqual(asked);
  });

  it.each([
    {
      what: "a value after its name, or after =",
      words: ["--query", "two words", "--limit=-3"],
      given: { values: { query: ["two words"], limit: ["-3"] }, arguments: [] },
    },
    {
      what: "a switch without a value",
      words: ["--all", "--query", "x"],
      given: { values: { all: ["true"], query: ["x"] }, arguments: [] },
    },
    {
      what: "a switch turned off",
      words: ["--all", "false"],
      given: { values: { all: ["false"] }, arguments: [] },
    },
    {
      what: "a value given twice",
      words: ["--query", "a", "--query", "b"],
      given: { values: { query: ["a", "b"] }, arguments: [] },
    },
    {
      what: "an empty value and one that holds =",
      words: ["--query=", "--limit=a=b"],
      given: { values: { query: [""], limit: ["a=b"] }, arguments: [] },
    },
    {
      what: "a word with no name",
      words: ["orbit"],
      given: { values: {}, arguments: ["orbit"] },
    },
  ])("takes $what", ({ words, given }) => {
    expect(service.givenOf(INPUTS, words)).toEqual({ given, problem: null });
  });

  it("says which option has no value", () => {
    expect(service.givenOf(INPUTS, ["--query", "--all"])).toEqual({
      given: null,
      problem: "--query needs a value.",
    });
  });

  it("passes every word as it is to a tool that declares no input", () => {
    expect(service.givenOf([], ["--query", "x", "y"])).toEqual({
      given: { values: {}, arguments: ["--query", "x", "y"] },
      problem: null,
    });
  });
});
