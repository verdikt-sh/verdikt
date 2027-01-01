import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import type { MemberDocumentCopyTable } from "@repo/db/sqlite/tables/member-document-copy.table";
import type { Insertable, Selectable } from "kysely";

export function openedAtOf({
  last_opened_at,
  copied_at,
}: Pick<
  Selectable<MemberDocumentCopyTable>,
  "last_opened_at" | "copied_at"
>): Date {
  return last_opened_at ?? copied_at;
}

export class MemberDocumentCopyMapper implements PersistenceMapper<
  MemberDocumentCopyAggregate,
  MemberDocumentCopyTable
> {
  public toDomain(
    row: Selectable<MemberDocumentCopyTable>,
  ): MemberDocumentCopyAggregate {
    return new MemberDocumentCopyAggregate({
      id: MemberDocumentCopyAggregate.idOf({
        taskId: row.task_id,
        path: row.path,
      }),
      props: {
        orgId: row.org_id,
        taskId: row.task_id,
        path: row.path,
        contentHash: row.content_hash,
        lastOpenedAt: openedAtOf(row),
        size: row.size,
      },
      createdAt: row.copied_at,
      updatedAt: row.copied_at,
    });
  }

  public toPersistence(
    copy: MemberDocumentCopyAggregate,
  ): Insertable<MemberDocumentCopyTable> {
    return {
      task_id: copy.taskId,
      path: copy.path,
      org_id: copy.orgId,
      content_hash: copy.contentHash,
      copied_at: copy.updatedAt,
      last_opened_at: copy.lastOpenedAt,
      size: copy.size,
    };
  }
}
