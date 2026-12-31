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
  STORAGE_LIMIT_REPOSITORY,
  type StorageLimitRepositoryPort,
} from "~/storage/database/storage-limit.repository.port";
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
  latestSizes,
  storedPerDay,
} from "~/storage/domain/storage-growth/storage-growth";
import {
  askedMaxBytes,
  isDeletionInVain,
} from "~/storage/domain/storage-limit/storage-limit";
import { askedLimits } from "~/storage/domain/storage-policy";

function shownOf(measured: readonly MeasuredSubject[]): string {
  return JSON.stringify(
    measured
      .filter(isLimited)
      .filter(runsOut)
      .map((subject) => [
        subject.subject,
        percentOf(subject),
        subject.whenFull,
      ]),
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
    @Inject(STORAGE_LIMIT_REPOSITORY)
    private readonly limits: Pick<StorageLimitRepositoryPort, "find">,
  ) {}

  public open(): Promise<OpenStorageAlert[]> {
    return this.alerts.open(this.accounts.organizationId());
  }

  public async measured(): Promise<MeasuredSubject[]> {
    const organizationId = this.accounts.organizationId();
    const now = this.clock.now();
    const [policies, snapshots, disk, limit] = await Promise.all([
      this.policies.all(organizationId),
      this.snapshots.since({
        organizationId,
        day: firstDayOf(now, DAYS_IN_A_MONTH),
      }),
      this.config.getDiskAlert() ? this.blobs.capacity() : null,
      this.limits.find(organizationId),
    ]);
    const latest = latestSizes(snapshots, now);
    const perMonth = bytesPerMonth(storedPerDay(snapshots));
    const kinds = policies.map((policy): MeasuredSubject => {
      const { kind } = policy;
      return {
        subject: kind,
        bytes: latest.of(kind)?.bytes ?? 0,
        limit: limitOf(askedLimits(policy)),
        perMonth: bytesPerMonth(
          snapshots.filter((snapshot) => snapshot.kind === kind),
        ),
        whenFull: askedLimits(policy).whenFull,
      };
    });
    const deletable = policies.flatMap((policy, index) =>
      askedLimits(policy).whenFull === "delete"
        ? [{ kind: policy.kind, bytes: kinds[index]?.bytes ?? 0 }]
        : [],
    );
    const maxBytes = askedMaxBytes(limit);
    const total: MeasuredSubject = {
      subject: "total",
      bytes: latest.total,
      limit: maxBytes,
      perMonth,
      whenFull: isDeletionInVain({ maxBytes, total: latest.total, deletable })
        ? "stop"
        : "delete",
    };
    return disk === null
      ? [...kinds, total]
      : [
          ...kinds,
          total,
          {
            subject: "disk",
            bytes: disk.total - disk.free,
            limit: disk.total,
            perMonth,
            whenFull: "stop",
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
