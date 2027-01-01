import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DEFAULT_SCOPE } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { StorageChoicesUnreadableException } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import { StorageChoicesChangedEvent } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices-changed.event";
import type {
  DeviceStorageChoices,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

const CHOICES = "deviceStorage";

@Injectable()
export class StorageChoicesService {
  private readonly changes = new KeyedQueue();

  public constructor(
    private readonly preferences: PreferenceService,
    private readonly rules: StorageChoicesDomainService,
    private readonly shown: StorageChangesService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {}

  public async read(): Promise<DeviceStorageChoices | null> {
    const read = await this.preferences.readable(CHOICES);
    if (read === "unreadable") {
      this.logger.error(
        "the storage choices are unreadable, nothing is removed nor sent by choice",
      );
      return null;
    }
    return read.value;
  }

  public async neverSentTo(
    orgId: string | null,
  ): Promise<readonly string[] | null> {
    const choices = await this.read();
    return choices === null
      ? null
      : choices.customRules.flatMap(({ action, pattern, scope }) =>
          action.type === "never-send" && (scope === "all" || scope === orgId)
            ? [pattern]
            : [],
        );
  }

  public change(change: StorageChoicesChange): Promise<void> {
    return this.changes.run(CHOICES, async () => {
      const choices = await this.changeable(change);
      await this.preferences.set(
        CHOICES,
        this.rules.changed(choices, this.named(choices, change)),
      );
      this.shown.changed("choices");
      if (change.type === "device") {
        this.shown.changed("overview");
      }
      this.events.publish(new StorageChoicesChangedEvent());
    });
  }

  private async changeable(
    change: StorageChoicesChange,
  ): Promise<DeviceStorageChoices> {
    const choices = await this.read();
    if (choices !== null) {
      return choices;
    }
    if (change.type === "reset" && change.scope === DEFAULT_SCOPE) {
      return this.rules.initial();
    }
    throw new StorageChoicesUnreadableException(
      "The storage choices are unreadable, so they are not changed",
    );
  }

  private named(
    choices: DeviceStorageChoices,
    change: StorageChoicesChange,
  ): StorageChoicesChange {
    if (change.type !== "save-rule") {
      return change;
    }
    const { rule } = change;
    if (rule.id !== null) {
      this.rules.assertKnown(choices, rule.id);
      return change;
    }
    return {
      type: "save-rule",
      rule: { ...rule, id: uuidV7(this.clock.now()) },
    };
  }
}
