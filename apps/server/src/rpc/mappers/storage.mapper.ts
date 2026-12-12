import type {
  Storage,
  StorageInput,
  StorageLimitsInput,
  StoragePolicy,
  StoragePolicyInput,
  StoragePreview,
  StorageStatus,
} from "@repo/server-contract/storage.contract";

import type { Viewer } from "~/access/viewer";
import { SetStoragePolicyCommand } from "~/storage/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "~/storage/commands/set-storage-policy/set-storage-policy.response.dto";
import {
  type GetStorageStatusProps,
  GetStorageStatusQuery,
} from "~/storage/queries/get-storage-status/get-storage-status.query";
import type { GetStorageStatusResponseDto } from "~/storage/queries/get-storage-status/get-storage-status.response.dto";
import { GetStorageQuery } from "~/storage/queries/get-storage/get-storage.query";
import type { GetStorageResponseDto } from "~/storage/queries/get-storage/get-storage.response.dto";
import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "~/storage/queries/preview-storage-policy/preview-storage-policy.response.dto";
import type { StorageLimits } from "~/storage/storage.service";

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
      })) ?? null,
  };
}

function toLimits(input: StorageLimitsInput): StorageLimits {
  return {
    keep: input.keep,
    maxAgeDays: input.maxAgeDays,
    maxBytes: input.maxBytes,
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
  return { bytes: found.bytes, count: found.count, revision: found.revision };
}

export function toStoragePolicy(
  set: SetStoragePolicyResponseDto,
): StoragePolicy {
  return { revision: set.revision };
}

export function toStorage(found: GetStorageResponseDto): Storage {
  return {
    total: found.total,
    disk: found.disk,
    perMonth: found.perMonth,
    curve: found.curve,
    kinds: found.kinds.map(
      ({ kind, bytes, count, percent, runningOut, policy }) => ({
        kind,
        bytes,
        count,
        percent,
        runningOut,
        policy: {
          keep: policy.keep,
          maxAgeDays: policy.maxAgeDays,
          maxBytes: policy.maxBytes,
          revision: policy.revision,
        },
      }),
    ),
  };
}
