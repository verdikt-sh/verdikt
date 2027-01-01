import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import {
  SIDE_UPLOAD_REPOSITORY,
  type SideUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { ConversationUploadState } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import type {
  ConversationReadBack,
  FileReadBack,
  SideUploadState,
} from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.types";
import { ConversationUploadService } from "@repo/core/modules/conversation-upload/services/conversation-upload/conversation-upload.service";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { ReadBackService } from "@repo/core/modules/conversation-upload/services/read-back/read-back.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";

export type { ConversationReadBack, FileReadBack, SideUploadState };

export interface ConversationServerCopy {
  orgId: string;
  copyId: string;
  sessionId: string;
  sentSince: Date;
  bytes: number;
  hasReachedEnd: boolean;
  state: ConversationUploadState;
  beside: readonly { path: string; bytes: number; state: SideUploadState }[];
}

function hasReachedEnd({
  pendingEnd,
  offset,
}: Pick<ConversationUploadAggregate, "offset" | "pendingEnd">): boolean {
  return pendingEnd === null && offset % CONVERSATION_CHUNK_LARGEST_BYTES !== 0;
}

@Injectable()
export class CoreConversationUploadService {
  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(SIDE_UPLOAD_REPOSITORY)
    private readonly sides: SideUploadRepositoryPort,
    private readonly uploading: ConversationUploadService,
    private readonly back: ReadBackService,
    private readonly places: MaskedPlacesService,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
  ) {}

  public async serverCopyOf(
    sessionId: string,
  ): Promise<ConversationServerCopy | null> {
    const upload = await this.uploadOf(sessionId);
    if (upload === null) {
      return null;
    }
    const {
      orgId,
      copyId,
      sessionId: sentAs,
      createdAt: sentSince,
      offset: bytes,
      state,
    } = upload;
    const sides = await this.sides.findOfUpload(upload.id);
    return {
      orgId,
      copyId,
      sessionId: sentAs,
      sentSince,
      bytes,
      hasReachedEnd: hasReachedEnd(upload),
      state,
      beside: sides.map((side) => ({
        path: side.path,
        bytes: side.bytes,
        state: side.state,
      })),
    };
  }

  public async sentWhole(): Promise<ReadonlySet<string>> {
    const sent = new Set<string>();
    for (const { orgId } of await this.server.connections()) {
      const member = await this.server.membership(orgId);
      const uploads =
        member === null
          ? []
          : await this.uploads.findFollowedSince(
              { orgId, owner: member.memberId },
              new Date(0),
            );
      for (const upload of uploads.filter(hasReachedEnd)) {
        sent.add(upload.sessionId);
      }
    }
    return sent;
  }

  public mayHideSecrets(sessionIds: readonly string[]): Promise<boolean> {
    return this.places.mayBeIn(sessionIds);
  }

  public async readBack(sessionId: string): Promise<ConversationReadBack> {
    const upload = await this.uploadOf(sessionId);
    return upload === null
      ? { kind: "missing", path: null, why: "never-sent" }
      : this.back.of(upload);
  }

  public async sendAgain(sessionId: string): Promise<void> {
    const upload = await this.uploadOf(sessionId);
    if (upload !== null) {
      await this.uploading.sendAgain(upload.id);
    }
  }

  public async sendWhole(
    sessionId: string,
    { isNewCopy }: { isNewCopy: boolean },
  ): Promise<void> {
    const session = await this.sessions.kept.whoseIs(sessionId);
    const shared =
      session === null ? null : await this.tasks.sharedOwnerOf(session.taskId);
    if (session === null || shared === null) {
      return;
    }
    const conversation = (
      await this.sessions.conversationHistory().ofTasks([session.taskId])
    ).find((one) => one.sessionId === sessionId);
    if (conversation !== undefined) {
      await this.uploading.sendWanted({
        orgId: shared.orgId,
        conversation,
        isNewCopy,
      });
    }
  }

  private async uploadOf(
    sessionId: string,
  ): Promise<ConversationUploadAggregate | null> {
    const session = await this.sessions.kept.whoseIs(sessionId);
    const shared =
      session === null ? null : await this.tasks.sharedOwnerOf(session.taskId);
    const member =
      shared === null ? null : await this.server.membership(shared.orgId);
    return session === null || member === null
      ? null
      : this.uploads.findOfConversation(
          { orgId: member.organisationId, owner: member.memberId },
          session.conversationId,
        );
  }
}
