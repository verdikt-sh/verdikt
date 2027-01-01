import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { SideDueService } from "@repo/core/modules/conversation-upload/services/side-due/side-due.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class UnsentConversationService implements OnModuleInit {
  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    private readonly storage: DeviceStorageService,
    private readonly sides: SideDueService,
  ) {}

  public onModuleInit(): void {
    this.storage.holdRemovalWith({
      kind: "conversations",
      held: (sessionIds) => this.unsentAmong(sessionIds),
    });
  }

  private async unsentAmong(
    sessionIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const [uploads, held] = await Promise.all([
      this.uploads.findOfSessions(sessionIds),
      this.sessions.conversationHistory().ofSessions(sessionIds),
    ]);
    const owners = await this.tasks.ownersAmong(
      held.map(({ taskId }) => taskId),
    );
    const orgIds = new Set([
      ...uploads.map(({ orgId }) => orgId),
      ...owners.map(({ orgId }) => orgId),
    ]);
    const sending = new Set<string>();
    const owing = new Set<string>();
    for (const orgId of orgIds) {
      if (await this.storage.sends(orgId, "conversations")) {
        sending.add(orgId);
        if ((await this.storage.pastOwed(orgId, "conversations")) !== null) {
          owing.add(orgId);
        }
      }
    }
    const behind = await inBatches(
      uploads.filter(
        ({ orgId, isFollowing }) => isFollowing && sending.has(orgId),
      ),
      {
        size: FILE_READS_AT_ONCE,
        map: async (upload) =>
          (await this.isBehind(upload, owing)) ? [upload.sessionId] : [],
      },
    );
    const begun = new Set(uploads.map(({ sessionId }) => sessionId));
    const owingTasks = new Set(
      owners.flatMap(({ taskId, orgId }) => (owing.has(orgId) ? [taskId] : [])),
    );
    return new Set([
      ...behind.flat(),
      ...(await this.sides.sessionsAmong(uploads)),
      ...held.flatMap(({ sessionId, taskId }) =>
        owingTasks.has(taskId) && !begun.has(sessionId) ? [sessionId] : [],
      ),
    ]);
  }

  private async isBehind(
    { file, offset, pendingEnd, orgId }: ConversationUploadAggregate,
    owing: ReadonlySet<string>,
  ): Promise<boolean> {
    const size = await this.files.size(file);
    return (
      pendingEnd !== null || (size === null ? owing.has(orgId) : size > offset)
    );
  }
}
