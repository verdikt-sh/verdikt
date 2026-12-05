import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import type { FrictionUploadTable } from "@repo/db/sqlite/tables/friction-upload.table";
import type { Selectable } from "kysely";

type StoredFrictionUpload = Selectable<FrictionUploadTable>;

export class FrictionUploadMapper implements PersistenceMapper<
  FrictionUploadAggregate,
  StoredFrictionUpload
> {
  public toDomain(row: StoredFrictionUpload): FrictionUploadAggregate {
    return new FrictionUploadAggregate({
      id: row.id,
      props: { orgId: row.org_id, owner: row.owner, offset: row.offset },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(upload: FrictionUploadAggregate): StoredFrictionUpload {
    return {
      id: upload.id,
      org_id: upload.orgId,
      owner: upload.owner,
      offset: upload.offset,
      created_at: upload.createdAt,
      updated_at: upload.updatedAt,
    };
  }
}
