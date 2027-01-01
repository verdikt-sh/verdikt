import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
import type { SideUploadState } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.types";
import type { ConversationSideUploadTable } from "@repo/db/sqlite/tables/conversation-side-upload.table";
import type { Selectable } from "kysely";

type StoredSideUpload = Selectable<ConversationSideUploadTable>;

const STATES: readonly SideUploadState[] = [
  "sending",
  "sent",
  "holds-secret",
  "refused",
  "secrets-lost",
  "too-large",
  "unreadable",
  "unsure",
];

function stateOf(stored: string): SideUploadState {
  const state = STATES.find((each) => each === stored);
  if (state === undefined) {
    throw new ArgumentInvalidException(
      `no state of a side file upload is called ${stored}`,
    );
  }
  return state;
}

export class SideUploadMapper implements PersistenceMapper<
  SideUploadAggregate,
  StoredSideUpload
> {
  public toDomain(row: StoredSideUpload): SideUploadAggregate {
    return new SideUploadAggregate({
      id: row.id,
      props: {
        uploadId: row.upload_id,
        path: row.path,
        copyId: row.copy_id,
        hash: row.hash,
        bytes: row.bytes,
        nextSeq: row.next_seq,
        sentHash: row.sent_hash ?? null,
        state: stateOf(row.state),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(side: SideUploadAggregate): StoredSideUpload {
    return {
      id: side.id,
      upload_id: side.uploadId,
      path: side.path,
      copy_id: side.copyId,
      hash: side.hash,
      bytes: side.bytes,
      next_seq: side.nextSeq,
      sent_hash: side.sentHash,
      state: side.state,
      created_at: side.createdAt,
      updated_at: side.updatedAt,
    };
  }
}
