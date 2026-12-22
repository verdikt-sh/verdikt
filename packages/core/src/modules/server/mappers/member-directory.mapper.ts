import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import type { MemberDirectoryTable } from "@repo/db/sqlite/tables/member-directory.table";
import type { Selectable } from "kysely";

export interface StoredMemberDirectory {
  orgId: string;
  rows: readonly Selectable<MemberDirectoryTable>[];
}

function times(rows: StoredMemberDirectory["rows"]): number[] {
  return rows.map((row) => row.refreshed_at.getTime());
}

export class MemberDirectoryMapper implements PersistenceMapper<
  MemberDirectoryAggregate,
  StoredMemberDirectory
> {
  public toDomain({
    orgId,
    rows,
  }: StoredMemberDirectory): MemberDirectoryAggregate {
    return new MemberDirectoryAggregate({
      id: orgId,
      props: {
        entries: rows.map((row) => ({
          id: row.member_id,
          name: row.name,
          listed: row.listed,
          email: row.email,
        })),
      },
      createdAt: new Date(Math.min(...times(rows))),
      updatedAt: new Date(Math.max(...times(rows))),
    });
  }

  public toPersistence(
    directory: MemberDirectoryAggregate,
  ): StoredMemberDirectory {
    return {
      orgId: directory.orgId,
      rows: directory.entries.map((entry) => ({
        org_id: directory.orgId,
        member_id: entry.id,
        name: entry.name,
        listed: entry.listed,
        email: entry.email,
        refreshed_at: directory.updatedAt,
      })),
    };
  }
}
