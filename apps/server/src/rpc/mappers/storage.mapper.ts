import type {
  Storage,
  StorageBreakdown,
  StorageInput,
  StorageLimitInput,
  StorageLimitPreview,
  StorageLimitPreviewInput,
  StorageLimitSet,
  StorageLimitsInput,
  StoragePolicies,
  StoragePolicy,
  StoragePolicyInput,
  StoragePreview,
  StorageStatus,
  StorageUndoInput,
} from "@repo/server-contract/storage.contract";

import type { Viewer } from "~/access/viewer";
import { SetStorageLimitCommand } from "~/storage/commands/set-storage-limit/set-storage-limit.command";
import type { SetStorageLimitResponseDto } from "~/storage/commands/set-storage-limit/set-storage-limit.response.dto";
import { SetStoragePolicyCommand } from "~/storage/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "~/storage/commands/set-storage-policy/set-storage-policy.response.dto";
import { UndoStoragePolicyCommand } from "~/storage/commands/undo-storage-policy/undo-storage-policy.command";
import type { UndoStoragePolicyResponseDto } from "~/storage/commands/undo-storage-policy/undo-storage-policy.response.dto";
import type { AskedLimitsInput } from "~/storage/domain/storage-policy";
import { GetStorageBreakdownQuery } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.query";
import type { GetStorageBreakdownResponseDto } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.response.dto";
import { GetStoragePoliciesQuery } from "~/storage/queries/get-storage-policies/get-storage-policies.query";
import type { GetStoragePoliciesResponseDto } from "~/storage/queries/get-storage-policies/get-storage-policies.response.dto";
import {
  type GetStorageStatusProps,
  GetStorageStatusQuery,
} from "~/storage/queries/get-storage-status/get-storage-status.query";
import type { GetStorageStatusResponseDto } from "~/storage/queries/get-storage-status/get-storage-status.response.dto";
import { GetStorageQuery } from "~/storage/queries/get-storage/get-storage.query";
import type { GetStorageResponseDto } from "~/storage/queries/get-storage/get-storage.response.dto";
import { PreviewStorageLimitQuery } from "~/storage/queries/preview-storage-limit/preview-storage-limit.query";
import type { PreviewStorageLimitResponseDto } from "~/storage/queries/preview-storage-limit/preview-storage-limit.response.dto";
import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "~/storage/queries/preview-storage-policy/preview-storage-policy.response.dto";

function isoOrNull(date: Date | null): string | null {
  return date?.toISOString() ?? null;
}

export function toGetStorageQuery(input: StorageInput): GetStorageQuery {
  return new GetStorageQuery({ period: input.period });
}

export function toGetStorageStatusQuery(
  props: GetStorageStatusProps,
): GetStorageStatusQuery {
  return new GetStorageStatusQuery(props);
}

export function toStorageStatus(
  found: GetStorageStatusResponseDto,
): StorageStatus {
  return {
    runningOut: found.runningOut,
    since: found.since?.toISOString() ?? null,
    detail:
      found.detail?.map((alert) => ({
        subject: alert.subject,
        bytes: alert.bytes,
        limit: alert.limit,
        percent: alert.percent,
        perMonth: alert.perMonth,
        fullInDays: alert.fullInDays,
        since: alert.since.toISOString(),
        whenFull: alert.whenFull,
      })) ?? null,
    pending: found.pending.map(({ subject, bytes, effectiveAt }) => ({
      subject,
      bytes,
      effectiveAt: effectiveAt.toISOString(),
    })),
  };
}

function toLimits(input: StorageLimitsInput): AskedLimitsInput {
  return {
    keep: input.keep,
    maxAgeDays: input.maxAgeDays,
    maxBytes: input.maxBytes,
    afterArchiveDays: input.afterArchiveDays,
    whenFull: input.whenFull,
  };
}

export function toPreviewStoragePolicyQuery(
  input: StorageLimitsInput,
): PreviewStoragePolicyQuery {
  return new PreviewStoragePolicyQuery({
    kind: input.kind,
    limits: toLimits(input),
  });
}

export function toSetStoragePolicyCommand(
  input: StoragePolicyInput,
  viewer: Viewer,
): SetStoragePolicyCommand {
  return new SetStoragePolicyCommand({
    memberId: viewer.memberId,
    kind: input.kind,
    limits: toLimits(input),
    confirmed: input.confirmed,
    revision: input.revision,
  });
}

export function toStoragePreview(
  found: PreviewStoragePolicyResponseDto,
): StoragePreview {
  return {
    bytes: found.bytes,
    count: found.count,
    revision: found.revision,
    ...(found.heldBytes === null ? {} : { heldBytes: found.heldBytes }),
    effectiveAt: isoOrNull(found.effectiveAt),
  };
}

export function toStoragePolicy(
  set: SetStoragePolicyResponseDto,
): StoragePolicy {
  return {
    revision: set.revision,
    effectiveAt: isoOrNull(set.effectiveAt),
  };
}

export function toUndoStoragePolicyCommand(
  input: StorageUndoInput,
): UndoStoragePolicyCommand {
  return new UndoStoragePolicyCommand({
    kind: input.kind,
    revision: input.revision ?? null,
  });
}

export function toStoragePolicyUndone(
  undone: UndoStoragePolicyResponseDto,
): StoragePolicy {
  return { revision: undone.revision };
}

export function toPreviewStorageLimitQuery({
  maxBytes,
}: StorageLimitPreviewInput): PreviewStorageLimitQuery {
  return new PreviewStorageLimitQuery({ maxBytes });
}

export function toStorageLimitPreview({
  bytes,
  effectiveAt,
}: PreviewStorageLimitResponseDto): StorageLimitPreview {
  return { bytes, effectiveAt: isoOrNull(effectiveAt) };
}

export function toSetStorageLimitCommand(
  input: StorageLimitInput,
  viewer: Viewer,
): SetStorageLimitCommand {
  return new SetStorageLimitCommand({
    memberId: viewer.memberId,
    maxBytes: input.maxBytes,
    revision: input.revision,
  });
}

export function toStorageLimitSet(
  set: SetStorageLimitResponseDto,
): StorageLimitSet {
  return {
    revision: set.revision,
    effectiveAt: isoOrNull(set.effectiveAt),
  };
}

export function toGetStorageBreakdownQuery(): GetStorageBreakdownQuery {
  return new GetStorageBreakdownQuery();
}

export function toStorageBreakdown(
  found: GetStorageBreakdownResponseDto,
): StorageBreakdown {
  return {
    byMember: found.byMember,
    byRepo: found.byRepo,
    byTaskState: found.byTaskState,
  };
}

export function toGetStoragePoliciesQuery(): GetStoragePoliciesQuery {
  return new GetStoragePoliciesQuery();
}

export function toStoragePolicies(
  found: GetStoragePoliciesResponseDto,
): StoragePolicies {
  const { limit } = found;
  return {
    kinds: found.kinds.map(({ kind, policy, pending }) => ({
      kind,
      policy,
      pending:
        pending === null
          ? null
          : {
              effectiveAt: pending.effectiveAt.toISOString(),
              replaces: pending.replaces,
            },
    })),
    limit: {
      maxBytes: limit.maxBytes,
      revision: limit.revision,
      pending:
        limit.pending === null
          ? null
          : {
              effectiveAt: limit.pending.effectiveAt.toISOString(),
              replaces: limit.pending.replaces,
            },
    },
    heldUntil: isoOrNull(found.heldUntil),
    now: found.now.toISOString(),
  };
}

export function toStorage(found: GetStorageResponseDto): Storage {
  const { limit } = found;
  return {
    total: found.total,
    disk: found.disk,
    perMonth: found.perMonth,
    curve: found.curve,
    kinds: found.kinds.map(({ heldBytes, pending, ...stored }) => ({
      kind: stored.kind,
      bytes: stored.bytes,
      count: stored.count,
      percent: stored.percent,
      runningOut: stored.runningOut,
      policy: stored.policy,
      ...(heldBytes === null ? {} : { heldBytes }),
      canStop: stored.canStop,
      pending:
        pending === null
          ? null
          : {
              effectiveAt: pending.effectiveAt.toISOString(),
              bytes: pending.bytes,
              count: pending.count,
              replaces: pending.replaces,
            },
    })),
    fixedKinds: found.fixedKinds,
    limit: {
      maxBytes: limit.maxBytes,
      percent: limit.percent,
      runningOut: limit.runningOut,
      revision: limit.revision,
      pending:
        limit.pending === null
          ? null
          : {
              effectiveAt: limit.pending.effectiveAt.toISOString(),
              bytes: limit.pending.bytes,
              replaces: limit.pending.replaces,
            },
    },
    heldUntil: isoOrNull(found.heldUntil),
  };
}
