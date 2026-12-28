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
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import {
  StorageConfirmationNeededException,
  StoragePolicyChangedException,
} from "~/storage/domain/storage.exceptions";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@CommandHandler(SetStoragePolicyCommand)
@Injectable()
export class SetStoragePolicyCommandHandler implements ICommandHandler<SetStoragePolicyCommand> {
  public constructor(
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    private readonly kinds: StoredKindsService,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(EventBus) private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async execute({
    props: { memberId, kind, limits, confirmed, revision },
  }: SetStoragePolicyCommand): Promise<SetStoragePolicyResponseDto> {
    const organizationId = this.accounts.organizationId();
    const policy = await this.policies.find(organizationId, kind);
    if (policy?.revision !== revision) {
      throw new StoragePolicyChangedException();
    }
    if (!confirmed) {
      const leaving = await this.kinds.get(kind).preview(limits);
      if (leaving.count > 0) {
        throw new StorageConfirmationNeededException();
      }
    }
    const isSet = await this.policies.set({
      organizationId,
      kind,
      limits,
      revision,
      memberId,
      at: this.clock.now(),
    });
    if (!isSet) {
      throw new StoragePolicyChangedException();
    }
    this.events.publish(new StoragePolicyChangedEvent(kind));
    return { revision: revision + 1 };
  }
}
