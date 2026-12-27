import { CappedOutput } from "@repo/core/libs/process/capped-output";
import { describe, expect, it } from "vitest";

const encoder = new TextEncoder();

function read(mostBytes: number, pieces: readonly Uint8Array[]) {
  const output = new CappedOutput(mostBytes);
  for (const piece of pieces) {
    output.take(piece);
  }
  return output.read();
}

describe("CappedOutput", () => {
  it("joins the pieces, a character cut between two of them included", () => {
    const bytes = encoder.encode("aé");

    expect(read(3, [bytes.subarray(0, 2), bytes.subarray(2)])).toEqual({
      text: "aé",
      isCut: false,
    });
  });

  it("keeps the first bytes and says it cut the rest, never a half character", () => {
    expect(read(2, [encoder.encode("aé"), encoder.encode("b")])).toEqual({
      text: "a",
      isCut: true,
    });
  });
});
