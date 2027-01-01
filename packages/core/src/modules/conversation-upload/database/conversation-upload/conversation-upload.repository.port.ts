import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";

export const CONVERSATION_UPLOAD_REPOSITORY = Symbol(
  "CONVERSATION_UPLOAD_REPOSITORY",
);

export interface ConversationUploadRepositoryPort extends RepositoryPort<ConversationUploadAggregate> {
  findOfConversation(
    owner: ConversationUploadOwner,
    conversationId: string,
  ): Promise<ConversationUploadAggregate | null>;
  findOfSessions(
    sessionIds: readonly string[],
  ): Promise<ConversationUploadAggregate[]>;
  findFollowedSince(
    owner: ConversationUploadOwner,
    since: Date,
  ): Promise<ConversationUploadAggregate[]>;
  deleteOfTask(task: { taskId: string; orgId: string }): Promise<void>;
  deleteOfOrganisation(orgId: string): Promise<void>;
  deleteOutside(orgIds: readonly string[]): Promise<void>;
}
