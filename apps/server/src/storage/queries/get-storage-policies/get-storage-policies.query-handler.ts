import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_LIMIT_REPOSITORY,
  type StorageLimitRepositoryPort,
} from "~/storage/database/storage-limit.repository.port";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import { askedMaxBytes } from "~/storage/domain/storage-limit/storage-limit";
import {
  askedLimits,
  limitsOf,
  startsAt,
} from "~/storage/domain/storage-policy";
import { GetStoragePoliciesQuery } from "~/storage/queries/get-storage-policies/get-storage-policies.query";
import type { GetStoragePoliciesResponseDto } from "~/storage/queries/get-storage-policies/get-storage-policies.response.dto";
import { StorageHoldService } from "~/storage/storage-hold.service";

@QueryHandler(GetStoragePoliciesQuery)
@Injectable()
export class GetStoragePoliciesQueryHandler implements IQueryHandler<GetStoragePoliciesQuery> {
  public constructor(
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "all">,
    @Inject(STORAGE_LIMIT_REPOSITORY)
    private readonly limits: Pick<StorageLimitRepositoryPort, "find">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "heldUntil">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute(
    _query: GetStoragePoliciesQuery,
  ): Promise<GetStoragePoliciesResponseDto> {
    const organizationId = this.accounts.organizationId();
    const [policies, limit, heldUntil] = await Promise.all([
      this.policies.all(organizationId),
      this.limits.find(organizationId),
      this.hold.heldUntil(),
    ]);
    return {
      kinds: policies.map((policy) => ({
        kind: policy.kind,
        policy: { ...askedLimits(policy), revision: policy.revision },
        pending:
          policy.pending === null
            ? null
            : {
                effectiveAt: startsAt(policy.pending, heldUntil),
                replaces: limitsOf(policy),
              },
      })),
      limit: {
        maxBytes: askedMaxBytes(limit),
        revision: limit.revision,
        pending:
          limit.pending === null
            ? null
            : {
                effectiveAt: startsAt(limit.pending, heldUntil),
                replaces: limit.maxBytes,
              },
      },
      heldUntil,
      now: this.clock.now(),
    };
  }
}
