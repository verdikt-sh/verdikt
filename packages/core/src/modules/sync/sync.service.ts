import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import {
  type ServerDocumentList,
  type ServerDocumentRead,
  type ServerDocumentReadInput,
  SyncDocumentService,
} from "@repo/core/modules/sync/services/sync-document/sync-document.service";
import { SyncOnlyOnServerService } from "@repo/core/modules/sync/services/sync-only-on-server/sync-only-on-server.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import type {
  RefusalNotice,
  WatchRefusalNoticesOptions,
} from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { SyncRestoreService } from "@repo/core/modules/sync/services/sync-restore/sync-restore.service";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import {
  SyncStatusService,
  type WatchSyncStatusInput,
  type WatchSyncStatusOptions,
} from "@repo/core/modules/sync/services/sync-status/sync-status.service";

export type {
  RefusalNotice,
  ServerDocumentList,
  WatchRefusalNoticesOptions,
  WatchSyncStatusInput,
  WatchSyncStatusOptions,
};

@Injectable()
export class SyncService {
  public constructor(
    private readonly statuses: SyncStatusService,
    private readonly documents: SyncDocumentService,
    private readonly restores: SyncRestoreService,
    private readonly refusals: SyncRefusalService,
    private readonly returns: SyncReturnService,
    private readonly returned: SyncReturnedTaskService,
    public readonly onlyThere: SyncOnlyOnServerService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
  ) {}

  public async isAttached(orgId: string): Promise<boolean> {
    const attached = await this.organisations.findAttachedTo(orgId);
    return attached !== null && attached.stage !== "restamping";
  }

  public async rolledBackAt(orgId: string): Promise<Date | null> {
    const resends = (await this.organisations.findAttachedTo(orgId))?.resends;
    return resends?.owedAt ?? resends?.startedAt ?? null;
  }

  public watchStatus(
    input: WatchSyncStatusInput,
    options: WatchSyncStatusOptions = {},
  ): AsyncGenerator<GetSyncStatusResponseDto> {
    return this.statuses.watch(input, options);
  }

  public watchRefusalNotices(
    options: WatchRefusalNoticesOptions = {},
  ): AsyncGenerator<RefusalNotice> {
    return this.refusals.watch(options);
  }

  public returnedTasksInOrganisationAgain(): Promise<string[]> {
    return this.returns.tasksInOrganisationAgain();
  }

  public tasksWithCopiesToDelete(member: {
    orgId: string;
    owner: string;
  }): Promise<string[]> {
    return this.returned.withCopiesToDelete(member);
  }

  public deleteCopiesOfTasksAgain(tasks: {
    orgId: string;
    taskIds: readonly string[];
  }): Promise<void> {
    return this.returned.deleteCopiesOfTasksAgain(tasks);
  }

  public resumeReturns(): Promise<void> {
    return this.returns.resume();
  }

  public markCopiesDeleted(task: {
    orgId: string;
    taskId: string;
  }): Promise<void> {
    return this.returned.markCopiesDeleted(task);
  }

  public putBackDocuments(taskId: string): Promise<string[] | null> {
    return this.restores.putBack(taskId);
  }

  public documentsOf(taskId: string): Promise<ServerDocumentList> {
    return this.documents.list(taskId);
  }

  public readDocument(
    input: ServerDocumentReadInput,
  ): Promise<ServerDocumentRead> {
    return this.documents.read(input);
  }
}
