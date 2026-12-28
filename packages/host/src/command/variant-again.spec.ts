import { asksVariants, variantsAgain } from "@repo/host/command/variant-again";
import type { AbAgainView } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const VIEW: AbAgainView = {
  stepId: "try",
  input: "ways",
  starts: ["scope", "try"],
  goal: "the logout",
  variants: [
    { value: "careful", label: "careful", ran: true },
    { value: { model: "opus" }, label: "opus", ran: false },
  ],
};
const NOTHING = { from: null, goal: null, variant: [], without: [] };

describe("the variants of a run played again", () => {
  it("are asked by any of their options", () => {
    expect(asksVariants(NOTHING)).toBe(false);
    expect(asksVariants({ ...NOTHING, without: ["opus"] })).toBe(true);
  });

  it("all play from the first step when only the goal changes", () => {
    expect(variantsAgain(VIEW, { ...NOTHING, goal: "the login" })).toEqual({
      from: "scope",
      goal: "the login",
      variants: [
        { value: "careful", checked: true },
        { value: { model: "opus" }, checked: true },
      ],
    });
  });

  it("play when named, new ones too, and the others keep their result", () => {
    expect(
      variantsAgain(VIEW, {
        ...NOTHING,
        from: "try",
        variant: ["opus", "bold"],
      }),
    ).toEqual({
      from: "try",
      goal: "the logout",
      variants: [
        { value: "careful", checked: false },
        { value: { model: "opus" }, checked: true },
        { value: "bold", checked: true },
      ],
    });
  });

  it("are left out for good with --without", () => {
    expect(
      variantsAgain(VIEW, { ...NOTHING, without: ["careful"] }).variants,
    ).toEqual([{ value: { model: "opus" }, checked: true }]);
    expect(() =>
      variantsAgain(VIEW, { ...NOTHING, without: ["bold"] }),
    ).toThrow("It has: careful, opus.");
    expect(() =>
      variantsAgain(VIEW, { ...NOTHING, without: ["careful", "opus"] }),
    ).toThrow("at least one variant");
  });

  it("refuses a step it cannot start from, and a run without variants", () => {
    expect(() => variantsAgain(VIEW, { ...NOTHING, from: "merge" })).toThrow(
      "It can from: scope, try.",
    );
    expect(() => variantsAgain(null, NOTHING)).toThrow(
      "Those written in the flow change with it",
    );
  });
});
