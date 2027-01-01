import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type DeviceStorageChoices,
  DeviceStorageService,
  scopeOf,
  type StorageScope,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  DAY_MS,
  type MovableItem,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { ArchivedTasksService } from "@repo/core/modules/storage-move/services/archived-tasks/archived-tasks.service";
import type { ArchivedMovable } from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";

@Injectable()
export class MoveRuleService {
  public constructor(
    private readonly storage: DeviceStorageService,
    private readonly tasks: ArchivedTasksService,
    private readonly clock: ClockService,
  ) {}

  public concerns(
    choices: DeviceStorageChoices,
    one: ArchivedMovable,
  ): boolean {
    const { days, isPinned } = this.storage.moveRuleOf(choices, {
      scope: this.scopeOf(one),
      item: { kind: one.item.kind, id: one.item.itemId },
    });
    return (
      days !== null &&
      !isPinned &&
      one.archivedAt.getTime() + days * DAY_MS <= this.clock.now().getTime()
    );
  }

  public decidingScope(
    choices: DeviceStorageChoices,
    one: ArchivedMovable,
  ): StorageScope {
    return this.storage.moveRuleOf(choices, {
      scope: this.scopeOf(one),
      item: { kind: one.item.kind, id: one.item.itemId },
    }).decidedIn;
  }

  public async isAsked(item: MovableItem): Promise<boolean> {
    const [choices, task] = await Promise.all([
      this.storage.choices(),
      this.tasks.of(item.taskId),
    ]);
    return (
      choices !== null &&
      task !== null &&
      this.concerns(choices, { item, ...task })
    );
  }

  private scopeOf({ item, isPersonal }: ArchivedMovable): StorageScope {
    return scopeOf(isPersonal ? null : item.orgId);
  }
}
