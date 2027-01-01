import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { DurableWrites } from "@repo/core/modules/database/database.module";
import {
  STORAGE_MOVE_DB,
  STORAGE_MOVE_DURABLE_WRITES,
  type StorageMoveDb,
} from "@repo/core/modules/storage-move/database/storage-move.tables";
import type { StorageMoveRepositoryPort } from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type { MovedKind } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { StorageMoveMapper } from "@repo/core/modules/storage-move/mappers/storage-move.mapper";

@Injectable()
export class StorageMoveRepository implements StorageMoveRepositoryPort {
  readonly #mapper = new StorageMoveMapper();

  public constructor(
    @Inject(STORAGE_MOVE_DB) private readonly db: StorageMoveDb,
    @Inject(STORAGE_MOVE_DURABLE_WRITES)
    private readonly durable: DurableWrites,
  ) {}

  public async findAll(): Promise<StorageMoveAggregate[]> {
    const rows = await this.db
      .selectFrom("storage_move")
      .selectAll()
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<StorageMoveAggregate | null> {
    const row = await this.db
      .selectFrom("storage_move")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async getByItem({
    kind,
    itemId,
  }: {
    kind: MovedKind;
    itemId: string;
  }): Promise<StorageMoveAggregate | null> {
    const row = await this.db
      .selectFrom("storage_move")
      .selectAll()
      .where("kind", "=", kind)
      .where("item_id", "=", itemId)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    moves: StorageMoveAggregate | readonly StorageMoveAggregate[],
  ): Promise<void> {
    const rows = (moves instanceof StorageMoveAggregate ? [moves] : moves).map(
      (move) => this.#mapper.toPersistence(move),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const row of rows) {
        await trx
          .insertInto("storage_move")
          .values(row)
          .onConflict((conflict) => conflict.column("id").doUpdateSet(row))
          .execute();
      }
    });
  }

  public async saveDurably(move: StorageMoveAggregate): Promise<void> {
    const row = this.#mapper.toPersistence(move);
    await this.durable.run((db: StorageMoveDb) =>
      db
        .insertInto("storage_move")
        .values(row)
        .onConflict((conflict) => conflict.column("id").doUpdateSet(row))
        .execute(),
    );
  }

  public async delete(move: StorageMoveAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("storage_move")
          .where("id", "=", move.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteOfOrganisation(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("storage_move")
        .where("org_id", "=", orgId)
        .execute();
    });
  }
}
