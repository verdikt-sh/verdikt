import type { PieceMask } from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import { SentBytesDomainService } from "@repo/core/modules/conversation-upload/domain/services/sent-bytes/sent-bytes.domain-service";
import { describe, expect, it } from "vitest";

async function* sourceOf(...texts: string[]): AsyncGenerator<Uint8Array> {
  for (const text of texts) {
    yield await Promise.resolve(Buffer.from(text));
  }
}

const SECRET = "secret";

const MASK: PieceMask = {
  reach: SECRET.length,
  bytes: (bytes) =>
    Buffer.from(
      Buffer.from(bytes)
        .toString("latin1")
        .replaceAll(SECRET, "*".repeat(SECRET.length)),
      "latin1",
    ),
};

describe("SentBytesDomainService", () => {
  const sent = new SentBytesDomainService();

  it("follows what was sent, whatever the pieces it reads", async () => {
    const local = sent.against(sourceOf("ab", "", "cdef"), { mask: MASK });

    await expect(local.matches(Buffer.from("abc"))).resolves.toBe(true);
    await expect(local.isOver()).resolves.toBe(false);
    await expect(local.matches(Buffer.from("def"))).resolves.toBe(true);
    await expect(local.isOver()).resolves.toBe(true);
    expect(local.isMasked).toBe(false);
  });

  it("takes a masked byte for the one it hides, and says so", async () => {
    const local = sent.against(sourceOf("a secret"), { mask: MASK });

    await expect(local.matches(Buffer.from("a ******"))).resolves.toBe(true);
    expect(local.isMasked).toBe(true);
  });

  it("masks across two pieces as they were sent", async () => {
    const local = sent.against(sourceOf("a secret kept"), { mask: MASK });

    await expect(local.matches(Buffer.from("a sec"))).resolves.toBe(true);
    await expect(local.matches(Buffer.from("*** kept"))).resolves.toBe(true);
  });

  it("takes no masked byte where nothing here is to be masked", async () => {
    const local = sent.against(sourceOf("a word"), { mask: MASK });

    await expect(local.matches(Buffer.from("a ****"))).resolves.toBe(false);
  });

  it("does not take a secret that was sent as it is", async () => {
    const local = sent.against(sourceOf("a secret"), { mask: MASK });

    await expect(local.matches(Buffer.from("a secret"))).resolves.toBe(false);
  });

  it("takes no masked byte in a file that is never masked", async () => {
    const local = sent.against(sourceOf("a secret"), { mask: null });

    await expect(local.matches(Buffer.from("a ******"))).resolves.toBe(false);
  });

  it.each([
    { what: "another byte", bytes: "abd" },
    { what: "more than there is", bytes: "abcd" },
  ])("does not match $what", async ({ bytes }) => {
    const local = sent.against(sourceOf("abc"), { mask: MASK });

    await expect(local.matches(Buffer.from(bytes))).resolves.toBe(false);
  });
});
