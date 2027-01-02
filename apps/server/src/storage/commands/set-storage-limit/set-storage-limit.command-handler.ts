import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { SetStorageLimitCommand } from "~/storage/commands/set-storage-limit/set-storage-limit.command";
import type { SetStorageLimitResponseDto } from "~/storage/commands/set-storage-limit/set-storage-limit.response.dto";
import {
  STORAGE_LIMIT_REPOSITORY,
  type StorageLimitRepositoryPort,
} from "~/storage/database/storage-limit.repository.port";
import { StorageLimitChangedEvent } from "~/storage/domain/storage-limit-changed.event";
import { postponed } from "~/storage/domain/storage-limit/storage-limit";
import { StoragePolicyChangedException } from "~/storage/domain/storage.exceptions";
import { StorageTotalService } from "~/storage/storage-total.service";

@CommandHandler(SetStorageLimitCommand)
@Injectable()
export class SetStorageLimitCommandHandler implements ICommandHandler<SetStorageLimitCommand> {
  public constructor(
    @Inject(STORAGE_LIMIT_REPOSITORY)
    private readonly limits: StorageLimitRepositoryPort,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "stored">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(EventBus) private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async execute({
    props: { memberId, maxBytes, revision },
  }: SetStorageLimitCommand): Promise<SetStorageLimitResponseDto> {
    const organizationId = this.accounts.organizationId();
    const current = await this.limits.find(organizationId);
    if (current.revision !== revision) {
      throw new StoragePolicyChangedException();
    }
    const at = this.clock.now();
    const pending = postponed({
      current,
      maxBytes,
      at,
      stored: await this.total.stored(),
    });
    const isSaved = await this.limits.save({
      organizationId,
      current,
      maxBytes: pending === null ? maxBytes : current.maxBytes,
      pending,
      memberId,
      at,
    });
    if (!isSaved) {
      throw new StoragePolicyChangedException();
    }
    this.events.publish(new StorageLimitChangedEvent());
    return {
      revision: revision + 1,
      effectiveAt: pending?.effectiveAt ?? null,
    };
  }
}
