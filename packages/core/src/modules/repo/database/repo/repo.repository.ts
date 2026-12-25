import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  REPO_DB,
  type RepoDb,
} from "@repo/core/modules/repo/database/repo.tables";
import type { RepoRepositoryPort } from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import { RepoMapper } from "@repo/core/modules/repo/mappers/repo.mapper";

@Injectable()
export class RepoRepository implements RepoRepositoryPort {
  readonly #mapper = new RepoMapper();

  public constructor(@Inject(REPO_DB) private readonly db: RepoDb) {}

  public async findAll(): Promise<RepoAggregate[]> {
    const rows = await this.db
      .selectFrom("repo")
      .selectAll()
      .orderBy("name")
      .orderBy("root")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<RepoAggregate | null> {
    const row = await this.db
      .selectFrom("repo")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findByRoot(root: string): Promise<RepoAggregate | null> {
    const row = await this.db
      .selectFrom("repo")
      .selectAll()
      .where("root", "=", root)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    repos: RepoAggregate | readonly RepoAggregate[],
  ): Promise<void> {
    const rows = (repos instanceof RepoAggregate ? [repos] : repos).map(
      (repo) => this.#mapper.toPersistence(repo),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("repo")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            name: update.ref("excluded.name"),
            disconnected_at: update.ref("excluded.disconnected_at"),
            start_ref: update.ref("excluded.start_ref"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(repo: RepoAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx.deleteFrom("repo").where("id", "=", repo.id).executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
