import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type {
  ConversationUploadRefusal,
  ConversationUploadState,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import type { ConversationUploadTable } from "@repo/db/sqlite/tables/conversation-upload.table";
import type { Selectable } from "kysely";

type StoredConversationUpload = Selectable<ConversationUploadTable>;

const STATES: readonly ConversationUploadState[] = [
  "following",
  "refused",
  "too-large",
  "missing",
];

const REFUSALS: readonly ConversationUploadRefusal[] = [
  "hash-mismatch",
  "conflict",
  "secrets-lost",
];

function stateOf(stored: string): ConversationUploadState {
  const state = STATES.find((each) => each === stored);
  if (state === undefined) {
    throw new ArgumentInvalidException(
      `no conversation upload state is called ${stored}`,
    );
  }
  return state;
}

function refusalOf(stored: string | null): ConversationUploadRefusal | null {
  return REFUSALS.find((refusal) => refusal === stored) ?? null;
}

export class ConversationUploadMapper implements PersistenceMapper<
  ConversationUploadAggregate,
  StoredConversationUpload
> {
  public toDomain(row: StoredConversationUpload): ConversationUploadAggregate {
    const tailHash = row.tail_hash ?? null;
    return new ConversationUploadAggregate({
      id: row.id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        conversationId: row.conversation_id,
        sessionId: row.session_id,
        taskId: row.task_id,
        file: row.file,
        copyId: row.copy_id,
        offset: row.offset,
        nextSeq: row.next_seq,
        pendingEnd: row.pending_end ?? null,
        tail:
          tailHash === null ? null : { start: row.tail_start, hash: tailHash },
        state: stateOf(row.state),
        refusal: refusalOf(row.refusal ?? null),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    upload: ConversationUploadAggregate,
  ): StoredConversationUpload {
    return {
      id: upload.id,
      org_id: upload.orgId,
      owner: upload.owner,
      conversation_id: upload.conversationId,
      session_id: upload.sessionId,
      task_id: upload.taskId,
      file: upload.file,
      copy_id: upload.copyId,
      offset: upload.offset,
      next_seq: upload.nextSeq,
      pending_end: upload.pendingEnd,
      tail_start: upload.tail?.start ?? 0,
      tail_hash: upload.tail?.hash ?? null,
      state: upload.state,
      refusal: upload.refusal,
      created_at: upload.createdAt,
      updated_at: upload.updatedAt,
    };
  }
}
