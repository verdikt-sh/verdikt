import { Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import type { StorageStatus } from "@repo/core/modules/insights/domain/insights/insights.types";
import { StorageStatusReadEvent } from "@repo/core/modules/insights/domain/insights/storage-status-read.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
import { INSIGHTS_FEATURE } from "@repo/server-contract/protocol";

export interface OrganisationStorageStatus extends StorageStatus {
  orgId: string;
  storageNumber: number | null;
}

export interface WatchedStorageStatus {
  organisations: OrganisationStorageStatus[];
  next: number;
}

export interface WatchStorageStatusInput {
  after: number;
}

export interface WatchStorageStatusOptions {
  signal?: AbortSignal | undefined;
}

type StorageStatusTrigger =
  | ServerCheckedEvent
  | ServerStateChangedEvent
  | StorageSeqPulledEvent;

@EventsHandler(
  ServerCheckedEvent,
  ServerStateChangedEvent,
  StorageSeqPulledEvent,
)
@Injectable()
export class StorageStatusService implements IEventHandler<StorageStatusTrigger> {
  private readonly logger: LoggerPort;
  private readonly statuses = new Map<string, StorageStatus>();
  private readonly storageNumbers = new Map<string, number>();
  private readonly stream = new VersionedStream<OrganisationStorageStatus[]>({
    same: (shown, value) => JSON.stringify(shown) === JSON.stringify(value),
  });
  private readonly queues = new Map<string, Promise<void>>();

  public constructor(
    private readonly server: ServerService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "insights" });
    this.stream.publish([]);
  }

  public handle(trigger: StorageStatusTrigger): Promise<void> {
    const { orgId } = trigger;
    if (trigger instanceof StorageSeqPulledEvent) {
      this.storageNumbers.set(orgId, trigger.storage);
    }
    const turn = (this.queues.get(orgId) ?? Promise.resolve()).then(() =>
      this.refresh(orgId),
    );
    this.queues.set(orgId, turn);
    return turn;
  }

  public async *watch(
    { after }: WatchStorageStatusInput,
    { signal }: WatchStorageStatusOptions,
  ): AsyncGenerator<WatchedStorageStatus> {
    for await (const { value, next } of this.stream.changes({
      after,
      signal,
    })) {
      yield { organisations: value, next };
    }
  }

  private async refresh(orgId: string): Promise<void> {
    try {
      const status = await this.read(orgId);
      if (status === null) {
        this.statuses.delete(orgId);
      } else {
        this.statuses.set(orgId, status);
        this.events.publish(new StorageStatusReadEvent(orgId, status));
      }
      this.stream.publish(
        [...this.statuses].map(([id, kept]) => ({
          orgId: id,
          storageNumber: this.storageNumbers.get(id) ?? null,
          ...kept,
        })),
      );
    } catch (error) {
      this.logger.warn("the storage status could not be read", {
        orgId,
        err: error,
      });
    }
  }

  private async read(orgId: string): Promise<StorageStatus | null> {
    const connection = await this.server.connection(orgId);
    if (connection === null) {
      return null;
    }
    if (!this.server.offers(orgId, INSIGHTS_FEATURE)) {
      return this.statuses.get(orgId) ?? null;
    }
    return this.server.offered.storage({
      needsPolicies: false,
      orgId,
      send: (storage, session) => storage.status(session),
      refusals: {},
    });
  }
}
