import type { StorageStatus } from "@repo/core/modules/insights/domain/insights/insights.types";

export class StorageStatusReadEvent {
  public constructor(
    public readonly orgId: string,
    public readonly status: StorageStatus,
  ) {}
}
