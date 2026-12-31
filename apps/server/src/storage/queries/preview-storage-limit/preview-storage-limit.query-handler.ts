import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import {
  bytesToFree,
  postponed,
} from "~/storage/domain/storage-limit/storage-limit";
import { startsAt } from "~/storage/domain/storage-policy";
import { PreviewStorageLimitQuery } from "~/storage/queries/preview-storage-limit/preview-storage-limit.query";
import type { PreviewStorageLimitResponseDto } from "~/storage/queries/preview-storage-limit/preview-storage-limit.response.dto";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTotalService } from "~/storage/storage-total.service";

@QueryHandler(PreviewStorageLimitQuery)
@Injectable()
export class PreviewStorageLimitQueryHandler implements IQueryHandler<PreviewStorageLimitQuery> {
  public constructor(
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "limit" | "stored">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "heldUntil">,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props: { maxBytes },
  }: PreviewStorageLimitQuery): Promise<PreviewStorageLimitResponseDto> {
    const [current, stored, heldUntil] = await Promise.all([
      this.total.limit(),
      this.total.stored(),
      this.hold.heldUntil(),
    ]);
    const at = this.clock.now();
    const pending = postponed({ current, maxBytes, at, stored });
    return {
      bytes: bytesToFree({ ...stored, maxBytes }),
      effectiveAt: pending === null ? null : startsAt(pending, heldUntil),
    };
  }
}
