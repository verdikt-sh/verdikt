import { isDeepStrictEqual } from "node:util";

import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { DocumentHeldBackEvent } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncStatusDomainService } from "@repo/core/modules/sync/domain/services/sync-status/sync-status.domain-service";
import type {
  SyncRestored,
  SyncStatus,
  SyncUnsent,
  UnsentElsewhere,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";

export const PROGRESS_INTERVAL_MS = 250;

export interface WatchSyncStatusInput {
  after: number;
}

export interface WatchSyncStatusOptions {
  signal?: AbortSignal | undefined;
}

interface ShownStatus {
  orgId: string | null;
  status: SyncStatus;
  unsent: SyncUnsent;
  unsentElsewhere: UnsentElsewhere[];
  restored: SyncRestored | null;
  live: boolean;
  pulled: number;
}

function sameStatus(shown: ShownStatus, status: ShownStatus): boolean {
  return JSON.stringify(shown) === JSON.stringify(status);
}

function stepOfSameUpload(shown: SyncStatus, status: SyncStatus): boolean {
  return (
    shown.state === "uploading" &&
    status.state === "uploading" &&
    shown.again === status.again &&
    shown.tasks.total === status.tasks.total &&
    shown.documents.total === status.documents.total
  );
}

type SyncStatusTrigger =
  | DocumentHeldBackEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | MemberDirectoryChangedEvent
  | PickedUpTaskChangedEvent
  | PreferenceChangedEvent;

@EventsHandler(
  DocumentHeldBackEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
  MemberDirectoryChangedEvent,
  PickedUpTaskChangedEvent,
  PreferenceChangedEvent,
)
@Injectable()
export class SyncStatusService implements IEventHandler<SyncStatusTrigger> {
  private readonly stream = new VersionedStream<ShownStatus>({
    same: sameStatus,
  });
  private readonly logger: LoggerPort;
  private publishedAt = 0;
  private pulled = 0;
  private readonly reads = new CoalescedRun(() => this.read());

  public constructor(
    private readonly sync: SyncSessionService,
    private readonly progress: SyncProgressService,
    private readonly statuses: SyncStatusDomainService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public handle(event: SyncStatusTrigger): Promise<void> {
    if (
      event instanceof PreferenceChangedEvent &&
      event.name !== "currentOrganisation"
    ) {
      return Promise.resolve();
    }
    if (
      event instanceof MemberDirectoryChangedEvent ||
      event instanceof PickedUpTaskChangedEvent
    ) {
      this.notePulled();
    }
    return this.show();
  }

  public show(): Promise<void> {
    return this.refresh().catch((error: unknown) => {
      this.logger.warn("the sync status could not be read", { err: error });
    });
  }

  public refresh(): Promise<void> {
    return this.reads.run();
  }

  public notePulled(): void {
    this.pulled += 1;
  }

  public async showPulled(): Promise<void> {
    if (this.stream.latest?.value.pulled !== this.pulled) {
      await this.show();
    }
  }

  public async current(): Promise<GetSyncStatusResponseDto> {
    const latest = this.stream.latest ?? (await this.first());
    return { ...latest.value, next: latest.next };
  }

  public async *watch(
    { after }: WatchSyncStatusInput,
    { signal }: WatchSyncStatusOptions,
  ): AsyncGenerator<GetSyncStatusResponseDto> {
    if (this.stream.latest === null) {
      await this.first();
    }
    for await (const change of this.stream.changes({ after, signal })) {
      yield { ...change.value, next: change.next };
    }
  }

  private async first(): Promise<{ value: ShownStatus; next: number }> {
    await this.refresh();
    const latest = this.stream.latest;
    if (latest === null) {
      throw new Error("the sync status was read but not kept");
    }
    return latest;
  }

  private async read(): Promise<void> {
    const orgId = await this.sync.shown();
    const [progress, { played, ...link }] = await Promise.all([
      this.progress.progress(orgId),
      this.sync.status(orgId),
    ]);
    const facts = { ...link, ...(played ?? progress) };
    const status = this.statuses.statusOf(facts);
    const { unsentElsewhere, live, restored } = facts;
    const unsent = this.statuses.unsentOf(facts, status);
    const shown = this.stream.latest?.value ?? null;
    const now = this.clock.now().getTime();
    if (
      shown?.pulled === this.pulled &&
      shown.orgId === orgId &&
      shown.live === live &&
      isDeepStrictEqual(shown.unsent, unsent) &&
      isDeepStrictEqual(shown.unsentElsewhere, unsentElsewhere) &&
      isDeepStrictEqual(shown.restored, restored) &&
      stepOfSameUpload(shown.status, status) &&
      now - this.publishedAt < PROGRESS_INTERVAL_MS
    ) {
      return;
    }
    if (
      this.stream.publish({
        orgId,
        status,
        unsent,
        unsentElsewhere,
        live,
        restored,
        pulled: this.pulled,
      })
    ) {
      this.publishedAt = now;
    }
  }
}
