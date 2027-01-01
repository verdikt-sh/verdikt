import type {
  InsightsLimitInForce,
  InsightsPolicyRules,
  InsightsStorageLimit,
} from "@repo/sdk";

export function toPolicyRules({
  keep,
  maxAgeDays,
  afterArchiveDays,
  maxBytes,
  whenFull,
}: InsightsPolicyRules): InsightsPolicyRules {
  return { keep, maxAgeDays, afterArchiveDays, maxBytes, whenFull };
}

export function toLimitInForce({
  maxBytes,
  pending,
}: InsightsLimitInForce): InsightsLimitInForce {
  return {
    maxBytes,
    pending:
      pending === null
        ? null
        : { effectiveAt: pending.effectiveAt, replaces: pending.replaces },
  };
}

export function toStorageLimit({
  maxBytes,
  percent,
  runningOut,
  revision,
  pending,
}: InsightsStorageLimit): InsightsStorageLimit {
  return {
    maxBytes,
    percent,
    runningOut,
    revision,
    pending:
      pending === null
        ? null
        : {
            effectiveAt: pending.effectiveAt,
            bytes: pending.bytes,
            replaces: pending.replaces,
          },
  };
}
