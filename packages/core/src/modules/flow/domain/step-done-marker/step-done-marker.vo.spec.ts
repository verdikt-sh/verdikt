import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import { describe, expect, it } from "vitest";

function signalled(message: string | null): boolean {
  return new StepDoneMarkerVO({ message }).isSignalled();
}

describe("StepDoneMarkerVO", () => {
  it("is signalled by the marker alone on the last non-empty line", () => {
    expect(signalled("Research written.\n\n<verdikt-step-done/>")).toBe(true);
    expect(signalled("<verdikt-step-done/>")).toBe(true);
  });

  it("ignores the spaces and the empty lines around the last line", () => {
    expect(signalled("Done.\n  <verdikt-step-done/>  \n\n  \n")).toBe(true);
    expect(signalled("Done.\r\n<verdikt-step-done/>\r\n")).toBe(true);
  });

  it("is not signalled by a marker in the middle of the reply", () => {
    expect(signalled("<verdikt-step-done/>\nThen I will go on.")).toBe(false);
  });

  it("is not signalled by a marker that shares its line with other text", () => {
    expect(signalled("I end with <verdikt-step-done/>")).toBe(false);
    expect(signalled("`<verdikt-step-done/>`")).toBe(false);
  });

  it("is not signalled by a marker quoted in a code block", () => {
    expect(
      signalled("Write this when done:\n```\n<verdikt-step-done/>\n```"),
    ).toBe(false);
    expect(signalled("Example:\n```text\n<verdikt-step-done/>")).toBe(false);
  });

  it("is signalled by a marker after a closed code block", () => {
    expect(signalled("```ts\nconst a = 1;\n```\n<verdikt-step-done/>")).toBe(
      true,
    );
  });

  it("is not signalled without a message, nor by another marker", () => {
    expect(signalled(null)).toBe(false);
    expect(signalled("")).toBe(false);
    expect(signalled("<verdikt-step-done>")).toBe(false);
  });
});
