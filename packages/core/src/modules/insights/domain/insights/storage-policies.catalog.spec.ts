import type { StoragePolicyLimits } from "@repo/core/modules/insights/domain/insights/insights.types";
import { needsStoragePolicies } from "@repo/core/modules/insights/domain/insights/storage-policies.catalog";
import { describe, expect, it } from "vitest";

const LIMITS: StoragePolicyLimits = {
  kind: "conversations",
  keep: true,
  maxAgeDays: 30,
  afterArchiveDays: null,
  maxBytes: 1_000,
  whenFull: "delete",
};

describe("needsStoragePolicies", () => {
  it("leaves what every server understands to every server", () => {
    expect(needsStoragePolicies(LIMITS)).toBe(false);
  });

  it.each([
    { afterArchiveDays: 7 },
    { whenFull: "stop" },
    { kind: "replaced-documents" },
  ] satisfies Partial<StoragePolicyLimits>[])(
    "needs a server that offers the storage policies for %o",
    (changed) => {
      expect(needsStoragePolicies({ ...LIMITS, ...changed })).toBe(true);
    },
  );
});
