import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import type {
  UnsentRows,
  UnsentWriteRepositoryPort,
} from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository.port";
import {
  isOvertakenId,
  UnsentWriteAggregate,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import { UnsentWriteMapper } from "@repo/core/modules/sync/mappers/unsent-write.mapper";

const ROWS_AT_ONCE = 200;

function chunksOf<Row>(rows: readonly Row[]): Row[][] {
  return Array.from(
    { length: Math.ceil(rows.length / ROWS_AT_ONCE) },
    (_chunk, index) =>
      rows.slice(index * ROWS_AT_ONCE, (index + 1) * ROWS_AT_ONCE),
  );
}

@Injectable()
export class UnsentWriteRepository implements UnsentWriteRepositoryPort {
  readonly #mapper = new UnsentWriteMapper();

  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async findAll(): Promise<UnsentWriteAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_unsent_write")
      .selectAll()
      .orderBy("first_failed_at")
      .orderBy("row_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<UnsentWriteAggregate | null> {
    const [orgId = "", name = "", rowId = ""] = id.split(":");
    const row = await this.db
      .selectFrom("sync_unsent_write")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("name", "=", name)
      .where("row_id", "=", rowId)
      .where("overtaken", "=", isOvertakenId(id))
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findOf({
    orgId,
    owner,
  }: SyncWriter): Promise<UnsentWriteAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_unsent_write")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .orderBy("first_failed_at", "desc")
      .orderBy("row_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfName(
    { orgId, owner }: SyncWriter,
    name: SyncedName,
  ): Promise<UnsentWriteAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_unsent_write")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("name", "=", name)
      .where("owner", "=", owner)
      .orderBy("updated_at")
      .orderBy("row_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findRows(
    { orgId, owner }: SyncWriter,
    { name, ids }: UnsentRows,
  ): Promise<UnsentWriteAggregate[]> {
    const rows = await readList(ids, (some) =>
      this.db
        .selectFrom("sync_unsent_write")
        .selectAll()
        .where("org_id", "=", orgId)
        .where("name", "=", name)
        .where("owner", "=", owner)
        .where("overtaken", "=", false)
        .where("row_id", "in", some)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    unsent: UnsentWriteAggregate | readonly UnsentWriteAggregate[],
  ): Promise<void> {
    const rows = (
      unsent instanceof UnsentWriteAggregate ? [unsent] : unsent
    ).map((each) => this.#mapper.toPersistence(each));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const some of chunksOf(rows)) {
        await trx
          .insertInto("sync_unsent_write")
          .orReplace()
          .values(some)
          .execute();
      }
    });
  }

  public async delete(unsent: UnsentWriteAggregate): Promise<boolean> {
    return (await this.deleted([unsent])) > 0n;
  }

  public async deleteAll(
    unsent: readonly UnsentWriteAggregate[],
  ): Promise<void> {
    await this.deleted(unsent);
  }

  public async forget(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("sync_unsent_write")
      .where("org_id", "=", orgId)
      .execute();
  }

  private async deleted(
    unsent: readonly UnsentWriteAggregate[],
  ): Promise<bigint> {
    if (unsent.length === 0) {
      return 0n;
    }
    let count = 0n;
    await this.db.transaction().execute(async (trx) => {
      for (const some of chunksOf(unsent)) {
        const { numDeletedRows } = await trx
          .deleteFrom("sync_unsent_write")
          .where((where) =>
            where.or(
              some.map(({ orgId, name, rowId, overtaken }) =>
                where.and([
                  where("org_id", "=", orgId),
                  where("name", "=", name),
                  where("row_id", "=", rowId),
                  where("overtaken", "=", overtaken !== null),
                ]),
              ),
            ),
          )
          .executeTakeFirst();
        count += numDeletedRows;
      }
    });
    return count;
  }
}
