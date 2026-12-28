import { inputsInText } from "@repo/host/command/flow-text-inputs";
import { describe, expect, it } from "vitest";

describe("inputsInText", () => {
  it.each([
    ["--input who=Zoe", ["who=Zoe"]],
    ["--input=who=Zoe", ["who=Zoe"]],
    ["--change 'a banner'", ["change=a banner"]],
    ['--change="a banner" --input who=Zoe', ["change=a banner", "who=Zoe"]],
    ["--change", ["change=<value>"]],
  ])("reads the inputs left in %s", (text, inputs) => {
    expect(inputsInText(text, ["change", "who"])).toEqual(inputs);
  });

  it.each(["", "the logout", "--verbose", "fix it --input who=Zoe"])(
    "leaves %s to the flow",
    (text) => {
      expect(inputsInText(text, ["change"])).toBeNull();
    },
  );
});
