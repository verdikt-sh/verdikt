import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  STORAGE_ALERT_REPOSITORY,
  type OpenStorageAlert,
  type StorageAlertRepositoryPort,
} from "~/storage/database/storage-alert.repository.port";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  STORAGE_SNAPSHOT_REPOSITORY,
  type StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import {
  isLimited,
  limitOf,
  type MeasuredSubject,
  movedAlerts,
  percentOf,
  runsOut,
} from "~/storage/domain/storage-alert/storage-alert";
import { StorageAlertChangedEvent } from "~/storage/domain/storage-alert/storage-alert-changed.event";
import {
  bytesPerMonth,
  DAYS_IN_A_MONTH,
  firstDayOf,
  storedPerDay,
} from "~/storage/domain/storage-growth/storage-growth";

function shownOf(measured: readonly MeasuredSubject[]): string {
  return JSON.stringify(
    measured
      .filter(isLimited)
      .filter(runsOut)
      .map((subject) => [subject.subject, percentOf(subject)]),
  );
}

@Injectable()
export class StorageAlertService {
  #shown: string | null = null;

  public constructor(
    @Inject(STORAGE_ALERT_REPOSITORY)
    private readonly alerts: StorageAlertRepositoryPort,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    @Inject(STORAGE_SNAPSHOT_REPOSITORY)
    private readonly snapshots: StorageSnapshotRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly config: CoreConfigService,
    private readonly blobs: BlobStoreService,
  ) {}

  public open(): Promise<OpenStorageAlert[]> {
    return this.alerts.open(this.accounts.organizationId());
  }

  public async measured(): Promise<MeasuredSubject[]> {
    const organizationId = this.accounts.organizationId();
    const [policies, snapshots, disk] = await Promise.all([
      this.policies.all(organizationId),
      this.snapshots.since({
        organizationId,
        day: firstDayOf(this.clock.now(), DAYS_IN_A_MONTH),
      }),
      this.config.getDiskAlert() ? this.blobs.capacity() : null,
    ]);
    const kinds = policies.map(({ kind, keep, maxBytes }): MeasuredSubject => {
      const stored = snapshots.filter((snapshot) => snapshot.kind === kind);
      return {
        subject: kind,
        bytes: stored.at(-1)?.bytes ?? 0,
        limit: limitOf({ keep, maxBytes }),
        perMonth: bytesPerMonth(stored),
      };
    });
    return disk === null
      ? kinds
      : [
          ...kinds,
          {
            subject: "disk",
            bytes: disk.total - disk.free,
            limit: disk.total,
            perMonth: bytesPerMonth(storedPerDay(snapshots)),
          },
        ];
  }

  public async refresh(): Promise<void> {
    const organizationId = this.accounts.organizationId();
    const [measured, open] = await Promise.all([this.measured(), this.open()]);
    const moved = movedAlerts({
      measured,
      open: open.map(({ subject }) => subject),
    });
    const shown = shownOf(measured);
    const shownBefore = this.#shown ?? shown;
    const changed = moved.opened.length > 0 || moved.closed.length > 0;
    if (changed) {
      await this.alerts.move({
        organizationId,
        ...moved,
        at: this.clock.now(),
      });
    }
    this.#shown = shown;
    if (changed || shown !== shownBefore) {
      this.events.publish(new StorageAlertChangedEvent(organizationId));
    }
  }
}
