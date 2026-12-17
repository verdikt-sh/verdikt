import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { MemberDirectoryRepositoryPort } from "@repo/core/modules/server/database/member-directory/member-directory.repository.port";
import {
  SERVER_DB,
  type ServerDb,
} from "@repo/core/modules/server/database/server.tables";
import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import { MemberDirectoryMapper } from "@repo/core/modules/server/mappers/member-directory.mapper";

@Injectable()
export class MemberDirectoryRepository implements MemberDirectoryRepositoryPort {
  readonly #mapper = new MemberDirectoryMapper();

  public constructor(@Inject(SERVER_DB) private readonly db: ServerDb) {}

  public async findAll(): Promise<MemberDirectoryAggregate[]> {
    const rows = await this.db
      .selectFrom("member_directory")
      .selectAll()
      .orderBy("org_id")
      .orderBy("member_id")
      .execute();
    const orgIds = [...new Set(rows.map((row) => row.org_id))];
    return orgIds.map((orgId) =>
      this.#mapper.toDomain({
        orgId,
        rows: rows.filter((row) => row.org_id === orgId),
      }),
    );
  }

  public async getById(
    orgId: AggregateID,
  ): Promise<MemberDirectoryAggregate | null> {
    const rows = await this.db
      .selectFrom("member_directory")
      .selectAll()
      .where("org_id", "=", orgId)
      .orderBy("member_id")
      .execute();
    return rows.length === 0 ? null : this.#mapper.toDomain({ orgId, rows });
  }

  public async save(
    directories: MemberDirectoryAggregate | readonly MemberDirectoryAggregate[],
  ): Promise<void> {
    const rows = (
      directories instanceof MemberDirectoryAggregate
        ? [directories]
        : directories
    ).flatMap((directory) => this.#mapper.toPersistence(directory).rows);
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("member_directory")
        .values(rows)
        .onConflict((conflict) =>
          conflict.columns(["org_id", "member_id"]).doUpdateSet((update) => ({
            name: update.ref("excluded.name"),
            listed: update.ref("excluded.listed"),
            email: update.ref("excluded.email"),
            refreshed_at: update.ref("excluded.refreshed_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(directory: MemberDirectoryAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("member_directory")
          .where("org_id", "=", directory.orgId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
