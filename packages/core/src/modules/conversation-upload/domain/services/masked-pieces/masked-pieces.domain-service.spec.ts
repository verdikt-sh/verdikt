import { MaskedPiecesDomainService } from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import { describe, expect, it } from "vitest";

const SECRET = "secret";

const MASK = {
  reach: SECRET.length,
  bytes: (bytes: Uint8Array): Uint8Array =>
    Buffer.from(
      Buffer.from(bytes)
        .toString("latin1")
        .replaceAll(SECRET, "*".repeat(SECRET.length)),
      "latin1",
    ),
};

async function* sourceOf(...texts: string[]): AsyncGenerator<Uint8Array> {
  for (const text of texts) {
    yield await Promise.resolve(Buffer.from(text));
  }
}

function holds(text: string): boolean {
  return new MaskedPiecesDomainService().holdsSecret(Buffer.from(text), MASK);
}

describe("MaskedPiecesDomainService", () => {
  const pieces = new MaskedPiecesDomainService();

  async function cut(largestBytes: number, ...texts: string[]) {
    const all: string[] = [];
    for await (const piece of pieces.of(sourceOf(...texts), {
      mask: MASK,
      largestBytes,
    })) {
      all.push(Buffer.from(piece).toString("utf8"));
    }
    return all;
  }

  it("cuts at the same places however the bytes come in", async () => {
    await expect(cut(4, "abcdefghij")).resolves.toEqual(["abcd", "efgh", "ij"]);
    await expect(cut(4, "a", "bcdefg", "", "hij")).resolves.toEqual([
      "abcd",
      "efgh",
      "ij",
    ]);
    await expect(cut(4, "abcdefgh")).resolves.toEqual(["abcd", "efgh"]);
  });

  it("gives one empty piece for an empty file", async () => {
    await expect(cut(4)).resolves.toEqual([""]);
  });

  it("hides the end of a secret the piece before began", async () => {
    await expect(cut(8, "say secret!")).resolves.toEqual(["say secr", "**!"]);
  });

  it("finds a secret in a value, and none in one that only looks like it", () => {
    expect(holds("say secret")).toBe(true);
    expect(holds("say secre")).toBe(false);
    expect(holds("")).toBe(false);
  });
});
