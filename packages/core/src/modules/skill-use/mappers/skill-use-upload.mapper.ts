import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import type { SkillUseUploadTable } from "@repo/db/sqlite/tables/skill-use-upload.table";
import type { Insertable, Selectable } from "kysely";

export class SkillUseUploadMapper implements PersistenceMapper<
  SkillUseUploadAggregate,
  SkillUseUploadTable
> {
  public toDomain(
    row: Selectable<SkillUseUploadTable>,
  ): SkillUseUploadAggregate {
    return new SkillUseUploadAggregate({
      id: row.org_id,
      props: { offset: row.offset },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    upload: SkillUseUploadAggregate,
  ): Insertable<SkillUseUploadTable> {
    return {
      org_id: upload.orgId,
      offset: upload.offset,
      created_at: upload.createdAt,
      updated_at: upload.updatedAt,
    };
  }
}
