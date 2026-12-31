import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { SetStoragePolicyCommand } from "~/storage/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "~/storage/commands/set-storage-policy/set-storage-policy.response.dto";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  canStop,
  completed,
  effectiveAtOf,
  pruneLimitsOf,
} from "~/storage/domain/storage-policy";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import {
  StorageConfirmationNeededException,
  StoragePolicyChangedException,
  StorageStopRefusedException,
} from "~/storage/domain/storage.exceptions";
import { StorageTotalService } from "~/storage/storage-total.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@CommandHandler(SetStoragePolicyCommand)
@Injectable()
export class SetStoragePolicyCommandHandler implements ICommandHandler<SetStoragePolicyCommand> {
  public constructor(
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    private readonly kinds: StoredKindsService,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "takesFromOthers">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(EventBus) private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async execute({
    props: { memberId, kind, limits: asked, confirmed, revision },
  }: SetStoragePolicyCommand): Promise<SetStoragePolicyResponseDto> {
    const organizationId = this.accounts.organizationId();
    const policy = await this.policies.find(organizationId, kind);
    if (policy?.revision !== revision) {
      throw new StoragePolicyChangedException();
    }
    const limits = completed(asked, policy);
    if (limits.whenFull === "stop" && !canStop(kind)) {
      throw new StorageStopRefusedException();
    }
    const now = this.clock.now();
    const { bytes, count } = await this.kinds
      .get(kind)
      .preview(pruneLimitsOf(limits, { now, grant: null }));
    if (!confirmed && count > 0) {
      throw new StorageConfirmationNeededException();
    }
    const version = { organizationId, kind, revision, memberId };
    const effectiveAt = effectiveAtOf({
      policy,
      limits,
      leaving: { bytes, count },
      takesFromOthers: await this.total.takesFromOthers({ kind, limits }),
      at: now,
    });
    const isSet =
      effectiveAt === null
        ? await this.policies.set({ ...version, limits, at: now })
        : await this.policies.postpone({
            ...version,
            pending: { bytes, count, limits, effectiveAt },
          });
    if (!isSet) {
      throw new StoragePolicyChangedException();
    }
    this.events.publish(new StoragePolicyChangedEvent(kind));
    return { revision: revision + 1, effectiveAt };
  }
}
