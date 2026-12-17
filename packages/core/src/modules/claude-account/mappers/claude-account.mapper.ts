import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ClaudeAccountAggregate } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import type { ClaudeAccountTable } from "@repo/db/sqlite/tables/claude-account.table";
import type { Insertable, Selectable } from "kysely";

export class ClaudeAccountMapper implements PersistenceMapper<
  ClaudeAccountAggregate,
  ClaudeAccountTable
> {
  public toDomain(row: Selectable<ClaudeAccountTable>): ClaudeAccountAggregate {
    return new ClaudeAccountAggregate({
      id: row.id,
      props: { name: row.name, email: row.email, plan: row.plan },
      createdAt: row.added_at,
      updatedAt: row.added_at,
    });
  }

  public toPersistence(
    account: ClaudeAccountAggregate,
  ): Insertable<ClaudeAccountTable> {
    return {
      id: account.id,
      name: account.name,
      email: account.email,
      plan: account.plan,
      added_at: account.addedAt,
    };
  }
}
