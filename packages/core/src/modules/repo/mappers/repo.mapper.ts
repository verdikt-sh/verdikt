import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import type { RepoTable } from "@repo/db/sqlite/tables/repo.table";
import type { Insertable, Selectable } from "kysely";

export class RepoMapper implements PersistenceMapper<RepoAggregate, RepoTable> {
  public toDomain(row: Selectable<RepoTable>): RepoAggregate {
    return new RepoAggregate({
      id: row.id,
      props: {
        root: row.root,
        name: row.name,
        disconnectedAt: row.disconnected_at,
        startRef: row.start_ref,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(repo: RepoAggregate): Insertable<RepoTable> {
    return {
      id: repo.id,
      root: repo.root,
      name: repo.name,
      created_at: repo.createdAt,
      updated_at: repo.updatedAt,
      disconnected_at: repo.disconnectedAt,
      start_ref: repo.startRef,
    };
  }
}
