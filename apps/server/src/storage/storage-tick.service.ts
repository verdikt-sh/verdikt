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
  STORED_KINDS,
  type StoredKindName,
  type StoredSize,
} from "~/storage/domain/stored-kind";
import { StorageAlertService } from "~/storage/storage-alert.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

const HOUR_MS = 3_600_000;

@Injectable()
export class StorageTickService implements BeforeApplicationShutdown {
  #timer: NodeJS.Timeout | null = null;

  #ticking: Promise<void> | null = null;

  #measuring: Promise<boolean> | null = null;

  readonly #sizes = new Map<StoredKindName, StoredSize>();

  #stopped = false;

  public constructor(
    private readonly kinds: StoredKindsService,
    @Inject(StoragePruningService)
    private readonly pruning: Pick<StoragePruningService, "pruneAll">,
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
    await this.#measuring;
    await this.measureOnce();
  }

  private tick(): Promise<void> {
    this.#ticking ??= this.pruneThenMeasure().finally(() => {
      this.#ticking = null;
    });
    return this.#ticking;
  }

  private async pruneThenMeasure(): Promise<void> {
    await this.pruning.pruneAll();
    const sizesChanged = await this.measureOnce();
    if (sizesChanged) {
      this.events.publish(
        new StorageChangedEvent(this.accounts.organizationId()),
      );
    }
  }

  private measureOnce(): Promise<boolean> {
    this.#measuring ??= this.measure().finally(() => {
      this.#measuring = null;
    });
    return this.#measuring;
  }

  private async measure(): Promise<boolean> {
    const organizationId = this.accounts.organizationId();
    const day = dayOf(this.clock.now());
    let sizesChanged = false;
    for (const kind of this.kinds.all()) {
      try {
        const { bytes, count } = await kind.measure();
        await this.snapshots.save({
          organizationId,
          day,
          kind: kind.name,
          bytes,
          count,
        });
        const known = this.#sizes.get(kind.name);
        sizesChanged ||= known?.bytes !== bytes || known.count !== count;
        this.#sizes.set(kind.name, { bytes, count });
      } catch (error) {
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
    return sizesChanged;
  }
}
