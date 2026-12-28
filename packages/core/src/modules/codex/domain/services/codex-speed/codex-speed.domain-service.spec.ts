import { CodexSpeedDomainService } from "@repo/core/modules/codex/domain/services/codex-speed/codex-speed.domain-service";
import { describe, expect, it } from "vitest";

const FAST = { slug: "gpt-fast", tiers: ["priority"], defaultTier: null };
const PLAIN = { slug: "gpt-plain", tiers: [], defaultTier: null };
const FAST_FIRST = {
  slug: "gpt-first",
  tiers: ["priority"],
  defaultTier: "priority",
};
const OLD = [FAST, PLAIN];
const RECENT = [FAST, PLAIN, FAST_FIRST];
const OWN = { model: null, serviceTier: null };

const speeds = new CodexSpeedDomainService();

describe("CodexSpeedDomainService", () => {
  it.each([
    { model: "gpt-fast", fastMode: true, tier: "priority" },
    { model: "gpt-fast", fastMode: false, tier: "default" },
    { model: "gpt-first", fastMode: false, tier: "default" },
    { model: "gpt-plain", fastMode: true, tier: "default" },
    { model: "gpt-unlisted", fastMode: true, tier: null },
  ])(
    "gives $model with fast mode $fastMode the tier $tier, whatever the user's settings",
    ({ model, fastMode, tier }) => {
      const own = { model: "gpt-fast", serviceTier: "flex" };

      expect(speeds.tierOf({ model, fastMode, own, listed: RECENT })).toBe(
        tier,
      );
    },
  );

  it.each([
    { own: OWN, listed: OLD, tier: "default" },
    { own: OWN, listed: RECENT, tier: null },
    { own: { ...OWN, model: "gpt-fast" }, listed: RECENT, tier: "default" },
    { own: { ...OWN, model: "gpt-first" }, listed: RECENT, tier: null },
    {
      own: { ...OWN, serviceTier: "default" },
      listed: RECENT,
      tier: "default",
    },
    { own: { ...OWN, serviceTier: "fast" }, listed: RECENT, tier: null },
    {
      own: { model: "gpt-fast", serviceTier: "fast" },
      listed: RECENT,
      tier: "priority",
    },
    {
      own: { model: "gpt-plain", serviceTier: "fast" },
      listed: RECENT,
      tier: "default",
    },
    {
      own: { model: "gpt-unlisted", serviceTier: "fast" },
      listed: RECENT,
      tier: null,
    },
    { own: null, listed: RECENT, tier: null },
    { own: OWN, listed: null, tier: null },
  ])(
    "gives the model of the user's settings the tier $tier with $own",
    ({ own, listed, tier }) => {
      expect(speeds.tierOf({ model: null, fastMode: false, own, listed })).toBe(
        tier,
      );
    },
  );
});
