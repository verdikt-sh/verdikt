import {
  FRICTION_SENTENCE_LONGEST,
  FrictionSentenceDomainService,
} from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { FRICTION_SENTENCE_LONGEST as CONTRACT_LONGEST } from "@repo/server-contract/frictions.contract";
import { describe, expect, it } from "vitest";

const rule = new FrictionSentenceDomainService();
const NOW = new Date("2026-12-05T10:00:00.000Z");

function read(text: string, earlier: readonly Date[] = []) {
  return rule.read({ text, earlier, now: NOW });
}

function minutesBefore(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * 60 * 1000);
}

describe("FrictionSentenceDomainService", () => {
  it("takes the longest sentence the server takes", () => {
    expect(FRICTION_SENTENCE_LONGEST).toBe(CONTRACT_LONGEST);
  });

  it("keeps the sentence an agent reported, without the spaces around it", () => {
    expect(read("  pnpm test:one ignores the file filter\n")).toEqual({
      sentence: "pnpm test:one ignores the file filter",
      earlier: [NOW],
      refusal: null,
    });
  });

  it("refuses a sentence with nothing in it", () => {
    expect(read(" \n\t ")).toEqual({
      sentence: null,
      refusal: "Write the friction in one sentence.",
      reason: "invalid",
    });
  });

  it("keeps a sentence of 1000 characters and refuses one of 1001", () => {
    expect(read("a".repeat(1000)).sentence).toHaveLength(1000);
    expect(read("a".repeat(1001))).toEqual({
      sentence: null,
      refusal: "A friction is one sentence of at most 1000 characters.",
      reason: "invalid",
    });
  });

  it("counts characters, not bytes, against the limit", () => {
    expect(read("é".repeat(1000)).sentence).toHaveLength(1000);
  });

  it("counts an emoji as two characters, as the server does", () => {
    expect(read("😀".repeat(500)).sentence).toHaveLength(1000);
    expect(read("😀".repeat(501)).sentence).toBeNull();
  });

  it("refuses a 21st friction of a session within an hour, and takes it once the oldest is an hour old", () => {
    const twenty = Array.from({ length: 20 }, (_, index) =>
      minutesBefore(59 - index),
    );

    expect(read("slow", twenty)).toEqual({
      sentence: null,
      refusal:
        "This session already reported 20 frictions in the last hour: report this one later.",
      reason: "too-many",
    });
    expect(read("slow", [minutesBefore(60), ...twenty.slice(1)])).toEqual({
      sentence: "slow",
      earlier: [...twenty.slice(1), NOW],
      refusal: null,
    });
  });
});
