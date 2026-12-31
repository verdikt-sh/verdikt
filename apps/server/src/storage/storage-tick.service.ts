import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  STORAGE_SNAPSHOT_REPOSITORY,
  type StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import { dayOf } from "~/storage/domain/storage-growth/storage-growth";
import { firstPolicy } from "~/storage/domain/storage-policy";
import {
  heldBytesOf,
  type MeasuredKindName,
  type StoredSize,
  STORED_KINDS,
} from "~/storage/domain/stored-kind";
import { StorageAlertService } from "~/storage/storage-alert.service";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";
import { StorageTotalService } from "~/storage/storage-total.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

const HOUR_MS = 3_600_000;

interface Measure {
  hasChanged: boolean;
  isComplete: boolean;
}

interface KnownSize extends StoredSize {
  heldBytes: number | null;
}

@Injectable()
export class StorageTickService implements BeforeApplicationShutdown {
  #timer: NodeJS.Timeout | null = null;

  #ticking: Promise<void> | null = null;

  #measuring: Promise<Measure> | null = null;

  readonly #sizes = new Map<MeasuredKindName, KnownSize>();

  #resizedOn: string | null = null;

  #stopped = false;

  public constructor(
    private readonly kinds: StoredKindsService,
    @Inject(StoragePruningService)
    private readonly pruning: Pick<
      StoragePruningService,
      "pruneAll" | "resizePending"
    >,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "makeRoom">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "start" | "markToday">,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "seed">,
    @Inject(STORAGE_SNAPSHOT_REPOSITORY)
    private readonly snapshots: Pick<StorageSnapshotRepositoryPort, "save">,
    @Inject(StorageAlertService)
    private readonly alerts: Pick<StorageAlertService, "refresh">,
    private readonly accounts: AccountsService,
    @Inject(CoreConfigService)
    private readonly config: Pick<
      CoreConfigService,
      "getConversationsMaxBytes"
    >,
    private readonly clock: ClockService,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "warn">,
    @Inject(EventBus)
    private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async start(): Promise<void> {
    await this.hold.start();
    await this.policies.seed({
      organizationId: this.accounts.organizationId(),
      policies: STORED_KINDS.map((kind) =>
        firstPolicy(kind, this.config.getConversationsMaxBytes()),
      ),
      at: this.clock.now(),
    });
    await this.measureOnce();
    if (!this.#stopped) {
      this.#timer = setInterval(() => {
        void this.tick();
      }, HOUR_MS);
    }
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.#stopped = true;
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    await this.#measuring;
  }

  public async measureAgain(): Promise<void> {
    await this.measureAfresh();
  }

  private tick(): Promise<void> {
    this.#ticking ??= this.pruneThenMeasure().finally(() => {
      this.#ticking = null;
    });
    return this.#ticking;
  }

  private async pruneThenMeasure(): Promise<void> {
    await this.hold.markToday();
    const isApplied = await this.pruning.pruneAll();
    const measured = await this.measureAfresh();
    let hasChanged = measured.hasChanged || isApplied;
    if (measured.isComplete && (await this.roomMade())) {
      await this.measureOnce();
      hasChanged = true;
    }
    await this.resizePendingToday();
    if (hasChanged) {
      this.events.publish(
        new StorageChangedEvent(this.accounts.organizationId()),
      );
    }
  }

  private async resizePendingToday(): Promise<void> {
    const today = dayOf(this.clock.now());
    if (this.#resizedOn !== today) {
      await this.pruning.resizePending();
      this.#resizedOn = today;
    }
  }

  private async roomMade(): Promise<boolean> {
    try {
      return await this.total.makeRoom();
    } catch (error) {
      this.logger.warn("the storage could not be brought under its limit", {
        err: error,
      });
      return false;
    }
  }

  private async measureAfresh(): Promise<Measure> {
    await this.#measuring;
    return this.measureOnce();
  }

  private measureOnce(): Promise<Measure> {
    this.#measuring ??= this.measure().finally(() => {
      this.#measuring = null;
    });
    return this.#measuring;
  }

  private async measure(): Promise<Measure> {
    const organizationId = this.accounts.organizationId();
    const day = dayOf(this.clock.now());
    let hasChanged = false;
    let isComplete = true;
    for (const kind of [...this.kinds.all(), ...this.kinds.fixed()]) {
      try {
        const measured = await kind.measure();
        const size = { ...measured, heldBytes: heldBytesOf(measured) };
        await this.snapshots.save({
          organizationId,
          day,
          kind: kind.name,
          bytes: size.bytes,
          count: size.count,
          heldBytes: size.heldBytes,
        });
        const known = this.#sizes.get(kind.name);
        hasChanged ||=
          known?.bytes !== size.bytes ||
          known.count !== size.count ||
          known.heldBytes !== size.heldBytes;
        this.#sizes.set(kind.name, size);
      } catch (error) {
        isComplete = false;
        this.logger.warn("the storage of a kind could not be measured", {
          kind: kind.name,
          err: error,
        });
      }
    }
    try {
      await this.alerts.refresh();
    } catch (error) {
      this.logger.warn("the storage alert could not be computed", {
        err: error,
      });
    }
    return { hasChanged, isComplete };
  }
}
