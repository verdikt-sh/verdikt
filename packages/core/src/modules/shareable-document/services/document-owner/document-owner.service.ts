import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
  type DocumentWriter,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import type { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import { TaskService } from "@repo/core/modules/task/task.service";

const OWNERS = "owners";

export interface DocumentScanWrites {
  taskId: string;
  documents: readonly DocumentAggregate[];
  uploading: string | null;
}

@Injectable()
export class DocumentOwnerService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly documents: DocumentRepositoryPort,
    private readonly tasks: TaskService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
  ) {}

  public async of(taskId: string): Promise<WriteIdentity> {
    return (
      (await this.tasks.ownerOf(taskId)) ??
      (await this.preferences.writeIdentity(this.clock.now(), null))
    );
  }

  public save({
    taskId,
    documents,
    uploading,
  }: DocumentScanWrites): Promise<WriteIdentity> {
    return this.turns.run(OWNERS, async () => {
      const owner = await this.of(taskId);
      for (const document of documents) {
        document.follow(owner);
      }
      await (owner.orgId === uploading
        ? this.documents.saveUnqueued(documents)
        : this.documents.save(documents));
      return owner;
    });
  }

  public followTasks(taskIds: readonly string[]): Promise<void> {
    return this.turns.run(OWNERS, async () => {
      const asked = new Set(taskIds);
      const owners = await this.tasks.owners();
      await this.documents.followTasks(
        owners.filter(({ taskId }) => asked.has(taskId)),
      );
    });
  }

  public leaveOrganisation(orgId: string, to: DocumentWriter): Promise<void> {
    return this.turns.run(OWNERS, () =>
      this.documents.leaveOrganisation(orgId, to),
    );
  }
}
