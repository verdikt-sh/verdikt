import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  completed,
  effectiveAtOf,
  pruneLimitsOf,
  startsAt,
} from "~/storage/domain/storage-policy";
import { heldBytesOf } from "~/storage/domain/stored-kind";
import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "~/storage/queries/preview-storage-policy/preview-storage-policy.response.dto";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTotalService } from "~/storage/storage-total.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

const FIRST_REVISION = 1;

@QueryHandler(PreviewStoragePolicyQuery)
@Injectable()
export class PreviewStoragePolicyQueryHandler implements IQueryHandler<PreviewStoragePolicyQuery> {
  public constructor(
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "find">,
    private readonly kinds: StoredKindsService,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "takesFromOthers">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "heldUntil">,
  ) {}

  public async execute({
    props: { kind, limits },
  }: PreviewStoragePolicyQuery): Promise<PreviewStoragePolicyResponseDto> {
    const policy = await this.policies.find(
      this.accounts.organizationId(),
      kind,
    );
    const at = this.clock.now();
    const asked = completed(limits, policy);
    const leaving = await this.kinds
      .get(kind)
      .preview(pruneLimitsOf(asked, { now: at, grant: null }));
    const effectiveAt =
      policy === null
        ? null
        : effectiveAtOf({
            policy,
            limits: asked,
            leaving,
            takesFromOthers: await this.total.takesFromOthers({
              kind,
              limits: asked,
            }),
            at,
          });
    return {
      bytes: leaving.bytes,
      count: leaving.count,
      revision: policy?.revision ?? FIRST_REVISION,
      heldBytes: heldBytesOf(leaving),
      effectiveAt:
        effectiveAt === null
          ? null
          : startsAt({ effectiveAt }, await this.hold.heldUntil()),
    };
  }
}
