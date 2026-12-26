import { describe, expect, it } from "vitest";

import { setPreferenceInputSchema } from "./preference.contract.js";

describe("setPreferenceInputSchema", () => {
  it("takes any model id Claude Code takes, trimmed, so a new model needs no new contract", () => {
    for (const model of [
      "fable",
      "opus[1m]",
      "opusplan",
      "claude-opus-5-5",
      "us.anthropic.claude-sonnet-5-5-v1:0",
    ]) {
      expect(
        setPreferenceInputSchema.parse({ name: "model", value: model }),
      ).toEqual({ name: "model", value: model });
    }
    expect(
      setPreferenceInputSchema.parse({ name: "model", value: " sonnet " }),
    ).toEqual({ name: "model", value: "sonnet" });
  });

  it("refuses a model id that is empty, too long, starts like a flag or holds a blank", () => {
    for (const model of ["", "  ", "x".repeat(201), "--resume", "opus 1m"]) {
      expect(
        setPreferenceInputSchema.safeParse({ name: "model", value: model })
          .success,
      ).toBe(false);
    }
  });

  it("takes the five efforts, extra high included, and nothing else", () => {
    expect(
      setPreferenceInputSchema.parse({ name: "effort", value: "xhigh" }),
    ).toEqual({ name: "effort", value: "xhigh" });
    expect(
      setPreferenceInputSchema.safeParse({ name: "effort", value: "extreme" })
        .success,
    ).toBe(false);
  });

  it("takes the fast mode as a boolean, and nothing else", () => {
    expect(
      setPreferenceInputSchema.parse({ name: "fastMode", value: true }),
    ).toEqual({ name: "fastMode", value: true });
    expect(
      setPreferenceInputSchema.safeParse({ name: "fastMode", value: "on" })
        .success,
    ).toBe(false);
  });

  it("takes the shortcuts the user changed, for each platform, and refuses a malformed chord", () => {
    const chord = {
      key: "j",
      code: "KeyJ",
      match: "key",
      meta: true,
      alt: false,
      shift: false,
      ctrl: false,
    };
    const input = {
      name: "shortcuts",
      value: { darwin: { "command-menu": [chord], find: [] } },
    };

    expect(setPreferenceInputSchema.parse(input)).toEqual(input);
    for (const value of [
      { win32: {} },
      { darwin: { find: [{ ...chord, code: "" }] } },
      { darwin: { find: [{ ...chord, extra: 1 }] } },
      { darwin: { find: chord } },
    ]) {
      expect(
        setPreferenceInputSchema.safeParse({ name: "shortcuts", value })
          .success,
      ).toBe(false);
    }
  });
});
