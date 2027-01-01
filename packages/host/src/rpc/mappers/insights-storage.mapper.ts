import { SetStorageLimitCommand } from "@repo/core/modules/insights/commands/set-storage-limit/set-storage-limit.command";
import type { SetStorageLimitResponseDto } from "@repo/core/modules/insights/commands/set-storage-limit/set-storage-limit.response.dto";
import { SetStoragePolicyCommand } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.response.dto";
import { UndoStoragePolicyCommand } from "@repo/core/modules/insights/commands/undo-storage-policy/undo-storage-policy.command";
import { GetStorageBreakdownQuery } from "@repo/core/modules/insights/queries/get-storage-breakdown/get-storage-breakdown.query";
import type { GetStorageBreakdownResponseDto } from "@repo/core/modules/insights/queries/get-storage-breakdown/get-storage-breakdown.response.dto";
import { GetStorageInsightsQuery } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query";
import type { GetStorageInsightsResponseDto } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.response.dto";
import { GetStoragePoliciesQuery } from "@repo/core/modules/insights/queries/get-storage-policies/get-storage-policies.query";
import type { GetStoragePoliciesResponseDto } from "@repo/core/modules/insights/queries/get-storage-policies/get-storage-policies.response.dto";
import { PreviewStorageLimitQuery } from "@repo/core/modules/insights/queries/preview-storage-limit/preview-storage-limit.query";
import type { PreviewStorageLimitResponseDto } from "@repo/core/modules/insights/queries/preview-storage-limit/preview-storage-limit.response.dto";
import { PreviewStoragePolicyQuery } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.response.dto";
import {
  toLimitInForce,
  toPolicyRules,
  toStorageLimit,
} from "@repo/host/rpc/mappers/policy-rules.mapper";
import type {
  InsightsDisk,
  InsightsStorage,
  InsightsStoragePolicies,
  InsightsStorageBreakdown,
  InsightsStorageInput,
  InsightsStorageLimitInput,
  InsightsStorageLimitPreview,
  InsightsStorageLimitPreviewInput,
  InsightsStorageLimitSet,
  InsightsStorageLimitsInput,
  InsightsStoragePolicy,
  InsightsStoragePolicyInput,
  InsightsStoragePreview,
  InsightsUndoStoragePolicyInput,
  OrganisationInput,
} from "@repo/sdk";

export function toGetStorageInsightsQuery({
  orgId,
  period,
}: InsightsStorageInput): GetStorageInsightsQuery {
  return new GetStorageInsightsQuery({ orgId, period });
}

export function toStorage(
  found: GetStorageInsightsResponseDto,
): InsightsStorage {
  return {
    total: found.total,
    disk: found.disk === null ? null : toDisk(found.disk),
    perMonth: found.perMonth,
    curve: found.curve.map(({ day, bytes }) => ({ day, bytes })),
    kinds: found.kinds.map((stored) => ({
      kind: stored.kind,
      bytes: stored.bytes,
      count: stored.count,
      percent: stored.percent,
      runningOut: stored.runningOut,
      policy: {
        keep: stored.policy.keep,
        maxAgeDays: stored.policy.maxAgeDays,
        afterArchiveDays: stored.policy.afterArchiveDays,
        maxBytes: stored.policy.maxBytes,
        whenFull: stored.policy.whenFull,
        revision: stored.policy.revision,
      },
      heldBytes: stored.heldBytes,
      canStop: stored.canStop,
      pending:
        stored.pending === null
          ? null
          : {
              effectiveAt: stored.pending.effectiveAt,
              bytes: stored.pending.bytes,
              count: stored.pending.count,
              replaces: toPolicyRules(stored.pending.replaces),
            },
    })),
    fixedKinds: found.fixedKinds.map(({ kind, bytes, count }) => ({
      kind,
      bytes,
      count,
    })),
    limit: found.limit === null ? null : toStorageLimit(found.limit),
    heldUntil: found.heldUntil,
  };
}

export function toPreviewStoragePolicyQuery({
  orgId,
  kind,
  keep,
  maxAgeDays,
  afterArchiveDays,
  maxBytes,
  whenFull,
}: InsightsStorageLimitsInput): PreviewStoragePolicyQuery {
  return new PreviewStoragePolicyQuery({
    orgId,
    kind,
    keep,
    maxAgeDays,
    afterArchiveDays,
    maxBytes,
    whenFull,
  });
}

export function toStoragePreview({
  bytes,
  count,
  revision,
  heldBytes,
  effectiveAt,
}: PreviewStoragePolicyResponseDto): InsightsStoragePreview {
  return { bytes, count, revision, heldBytes, effectiveAt };
}

export function toSetStoragePolicyCommand({
  orgId,
  kind,
  keep,
  maxAgeDays,
  afterArchiveDays,
  maxBytes,
  whenFull,
  confirmed,
  revision,
}: InsightsStoragePolicyInput): SetStoragePolicyCommand {
  return new SetStoragePolicyCommand({
    orgId,
    kind,
    keep,
    maxAgeDays,
    afterArchiveDays,
    maxBytes,
    whenFull,
    confirmed,
    revision,
  });
}

export function toStoragePolicy({
  revision,
  effectiveAt,
}: SetStoragePolicyResponseDto): InsightsStoragePolicy {
  return { revision, effectiveAt };
}

export function toUndoStoragePolicyCommand({
  orgId,
  kind,
  revision,
}: InsightsUndoStoragePolicyInput): UndoStoragePolicyCommand {
  return new UndoStoragePolicyCommand({ orgId, kind, revision });
}

export function toPreviewStorageLimitQuery({
  orgId,
  maxBytes,
}: InsightsStorageLimitPreviewInput): PreviewStorageLimitQuery {
  return new PreviewStorageLimitQuery({ orgId, maxBytes });
}

export function toStorageLimitPreview({
  bytes,
  effectiveAt,
}: PreviewStorageLimitResponseDto): InsightsStorageLimitPreview {
  return { bytes, effectiveAt };
}

export function toSetStorageLimitCommand({
  orgId,
  maxBytes,
  revision,
}: InsightsStorageLimitInput): SetStorageLimitCommand {
  return new SetStorageLimitCommand({ orgId, maxBytes, revision });
}

export function toStorageLimitSet({
  revision,
}: SetStorageLimitResponseDto): InsightsStorageLimitSet {
  return { revision };
}

export function toGetStorageBreakdownQuery({
  orgId,
}: OrganisationInput): GetStorageBreakdownQuery {
  return new GetStorageBreakdownQuery({ orgId });
}

export function toStorageBreakdown(
  found: GetStorageBreakdownResponseDto,
): InsightsStorageBreakdown {
  return {
    byMember: found.byMember.map(({ memberId, name, bytes, count }) => ({
      memberId,
      name,
      bytes,
      count,
    })),
    byRepo: found.byRepo.map(({ repo, bytes, count }) => ({
      repo,
      bytes,
      count,
    })),
    byTaskState: found.byTaskState.map(({ state, bytes, count }) => ({
      state,
      bytes,
      count,
    })),
  };
}

export function toGetStoragePoliciesQuery({
  orgId,
}: OrganisationInput): GetStoragePoliciesQuery {
  return new GetStoragePoliciesQuery({ orgId });
}

export function toStoragePolicies({
  kinds,
  limit,
  heldUntil,
}: GetStoragePoliciesResponseDto): InsightsStoragePolicies {
  return {
    kinds: kinds.map(({ kind, pending, ...rules }) => ({
      kind,
      ...toPolicyRules(rules),
      pending:
        pending === null
          ? null
          : {
              effectiveAt: pending.effectiveAt,
              replaces: toPolicyRules(pending.replaces),
            },
    })),
    limit: toLimitInForce(limit),
    heldUntil,
  };
}

export function toDisk({ total, free }: InsightsDisk): InsightsDisk {
  return { total, free };
}
