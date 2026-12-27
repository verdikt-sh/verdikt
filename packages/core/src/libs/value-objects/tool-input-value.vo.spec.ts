import {
  ToolInputValueVO,
  type ToolValueMismatch,
  type ToolValueType,
} from "@repo/core/libs/value-objects/tool-input-value.vo";
import { describe, expect, it } from "vitest";

function mismatch(type: ToolValueType, written: string) {
  return new ToolInputValueVO({
    input: { type, options: ["csv", "json"], min: 1, max: 10 },
    written,
  }).mismatch();
}

describe("the value of a tool's input", () => {
  it.each<[ToolValueType, string]>([
    ["text", "anything"],
    ["file", "notes/a.md"],
    ["choice", "csv"],
    ["switch", "false"],
    ["number", "2.5"],
    ["number", "10"],
    ["number", "010"],
    ["number", "1.0"],
  ])("fits a %s: %s", (type, written) => {
    expect(mismatch(type, written)).toBeNull();
  });

  it.each<{
    type: ToolValueType;
    written: string;
    expected: ToolValueMismatch;
  }>([
    { type: "choice", written: "xml", expected: "not-an-option" },
    { type: "switch", written: "yes", expected: "not-a-switch" },
    { type: "number", written: "ten", expected: "not-a-number" },
    { type: "number", written: "1e-7", expected: "not-a-number" },
    { type: "number", written: "0x10", expected: "not-a-number" },
    { type: "number", written: "+5", expected: "not-a-number" },
    { type: "number", written: "5.", expected: "not-a-number" },
    { type: "number", written: " 5", expected: "not-a-number" },
    { type: "number", written: " ", expected: "not-a-number" },
    { type: "number", written: "0", expected: "out-of-range" },
    { type: "number", written: "11", expected: "out-of-range" },
  ])("does not fit a $type: $written", ({ type, written, expected }) => {
    expect(mismatch(type, written)).toBe(expected);
  });
});
