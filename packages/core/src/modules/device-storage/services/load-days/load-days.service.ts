import { Inject, Injectable } from "@nestjs/common";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import { DEFAULT_SCOPE } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { ChangedChoices } from "@repo/core/modules/device-storage/domain/services/removal-undo/removal-undo.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { RemovalHoldsService } from "@repo/core/modules/device-storage/services/removal-holds/removal-holds.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";

const KIND = "load";

@Injectable()
export class LoadDaysService {
  public constructor(
    @Inject(PENDING_REMOVAL_REPOSITORY)
    private readonly removals: PendingRemovalRepositoryPort,
    private readonly choices: StorageChoicesService,
    private readonly chosen: StorageChoicesDomainService,
    private readonly holds: RemovalHoldsService,
  ) {}

  public async days(): Promise<number | null> {
    const choices = await this.choices.read();
    const waiting = (await this.removals.findAll()).filter(
      ({ kind }) => kind === KIND,
    );
    const again = await this.choices.read();
    if (choices === null || again === null) {
      return null;
    }
    const isPinned = [choices, again].some(({ pinned }) =>
      pinned.some(({ kind }) => kind === KIND),
    );
    if (isPinned || waiting.some(({ restores }) => restores.type === "pin")) {
      return null;
    }
    return Math.max(
      this.daysIn(choices),
      this.daysIn(again),
      ...waiting.map(({ restores }) =>
        restores.type === "choose" && restores.keep.load !== undefined
          ? restores.keep.load
          : this.daysIn(this.chosen.initial()),
      ),
    );
  }

  public isShortened({ before, after }: ChangedChoices): boolean {
    return before === null || this.daysIn(after) < this.daysIn(before);
  }

  public async hold(choices: ChangedChoices): Promise<string> {
    const waiting = await this.removals.findAll();
    return this.holds.hold(choices, {
      kind: KIND,
      scope: DEFAULT_SCOPE,
      held: waiting.find(({ kind }) => kind === KIND) ?? null,
    });
  }

  private daysIn(choices: DeviceStorageChoices): number {
    return this.chosen.keepIn(choices, DEFAULT_SCOPE).load;
  }
}
