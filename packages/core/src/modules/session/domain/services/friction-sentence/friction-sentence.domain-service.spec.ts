import { FrictionSentenceDomainService } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { describe, expect, it } from "vitest";

const rule = new FrictionSentenceDomainService();

describe("FrictionSentenceDomainService", () => {
  it("keeps the sentence an agent reported, without the spaces around it", () => {
    expect(rule.read("  pnpm test:one ignores the file filter\n")).toEqual({
      sentence: "pnpm test:one ignores the file filter",
      refusal: null,
    });
  });

  it("refuses a sentence with nothing in it", () => {
    expect(rule.read(" \n\t ")).toEqual({
      sentence: null,
      refusal: "Write the friction in one sentence.",
    });
  });

  it("keeps a sentence of 1000 characters and refuses one of 1001", () => {
    expect(rule.read("a".repeat(1000)).sentence).toHaveLength(1000);
    expect(rule.read("a".repeat(1001))).toEqual({
      sentence: null,
      refusal: "A friction is one sentence of at most 1000 characters.",
    });
  });

  it("counts characters, not bytes, against the limit", () => {
    expect(rule.read("é".repeat(1000)).sentence).toHaveLength(1000);
  });

  it("counts an emoji as two characters, as the server does", () => {
    expect(rule.read("😀".repeat(500)).sentence).toHaveLength(1000);
    expect(rule.read("😀".repeat(501)).sentence).toBeNull();
  });
});
