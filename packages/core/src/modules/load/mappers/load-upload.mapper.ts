import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import type { LoadUploadTable } from "@repo/db/sqlite/tables/load-upload.table";
import type { Insertable, Selectable } from "kysely";

export class LoadUploadMapper implements PersistenceMapper<
  LoadUploadAggregate,
  LoadUploadTable
> {
  public toDomain(row: Selectable<LoadUploadTable>): LoadUploadAggregate {
    const group =
      row.sent_subject === null ||
      row.sent_subject_id === null ||
      row.sent_part === null
        ? null
        : {
            subject: row.sent_subject,
            subjectId: row.sent_subject_id,
            part: row.sent_part,
          };
    return new LoadUploadAggregate({
      id: LoadUploadAggregate.idOf(row.organisation_id, row.member_id),
      props: {
        organisationId: row.organisation_id,
        memberId: row.member_id,
        sent: { hour: row.sent_through, group },
      },
      createdAt: row.sent_through,
      updatedAt: row.sent_through,
    });
  }

  public toPersistence(
    upload: LoadUploadAggregate,
  ): Insertable<LoadUploadTable> {
    return {
      organisation_id: upload.organisationId,
      member_id: upload.memberId,
      sent_through: upload.sent.hour,
      sent_subject: upload.sent.group?.subject ?? null,
      sent_subject_id: upload.sent.group?.subjectId ?? null,
      sent_part: upload.sent.group?.part ?? null,
    };
  }
}
