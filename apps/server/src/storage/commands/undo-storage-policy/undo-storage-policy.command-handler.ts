import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { UndoStoragePolicyCommand } from "~/storage/commands/undo-storage-policy/undo-storage-policy.command";
import type { UndoStoragePolicyResponseDto } from "~/storage/commands/undo-storage-policy/undo-storage-policy.response.dto";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import {
  StorageNothingPendingException,
  StoragePolicyChangedException,
} from "~/storage/domain/storage.exceptions";

@CommandHandler(UndoStoragePolicyCommand)
@Injectable()
export class UndoStoragePolicyCommandHandler implements ICommandHandler<UndoStoragePolicyCommand> {
  public constructor(
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    private readonly accounts: AccountsService,
    @Inject(EventBus) private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async execute({
    props: { kind, revision },
  }: UndoStoragePolicyCommand): Promise<UndoStoragePolicyResponseDto> {
    const organizationId = this.accounts.organizationId();
    const undone = await this.policies.undo({ organizationId, kind, revision });
    if (undone === null) {
      const policy = await this.policies.find(organizationId, kind);
      throw policy?.pending == null
        ? new StorageNothingPendingException()
        : new StoragePolicyChangedException();
    }
    this.events.publish(new StoragePolicyChangedEvent(kind));
    return undone;
  }
}
