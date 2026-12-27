import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  TRUST_DB,
  type TrustDb,
} from "@repo/core/modules/trust/database/trust.tables";
import type { TrustedScriptRepositoryPort } from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import { TrustedScriptAggregate } from "@repo/core/modules/trust/domain/trusted-script/trusted-script.aggregate";
import { TrustedScriptMapper } from "@repo/core/modules/trust/mappers/trusted-script.mapper";

@Injectable()
export class TrustedScriptRepository implements TrustedScriptRepositoryPort {
  readonly #mapper = new TrustedScriptMapper();

  public constructor(@Inject(TRUST_DB) private readonly db: TrustDb) {}

  public async findAll(): Promise<TrustedScriptAggregate[]> {
    const rows = await this.db
      .selectFrom("trusted_script")
      .selectAll()
      .orderBy("root")
      .orderBy("script")
      .orderBy("updated_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByRoot(root: string): Promise<TrustedScriptAggregate[]> {
    const rows = await this.db
      .selectFrom("trusted_script")
      .selectAll()
      .where("root", "=", root)
      .orderBy("script")
      .orderBy("updated_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findLatestOfEachScript(): Promise<TrustedScriptAggregate[]> {
    const rows = await this.db
      .selectFrom("trusted_script")
      .selectAll()
      .where("id", "=", (query) =>
        query
          .selectFrom("trusted_script as newer")
          .select("newer.id")
          .whereRef("newer.root", "=", "trusted_script.root")
          .whereRef("newer.script", "=", "trusted_script.script")
          .orderBy("newer.updated_at", "desc")
          .orderBy("newer.id", "desc")
          .limit(1),
      )
      .orderBy("root")
      .orderBy("script")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<TrustedScriptAggregate | null> {
    const row = await this.db
      .selectFrom("trusted_script")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async approve(
    versions: readonly TrustedScriptAggregate[],
    kept: number,
  ): Promise<void> {
    if (versions.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const version of versions) {
        await trx
          .insertInto("trusted_script")
          .values(this.#mapper.toPersistence(version))
          .onConflict((conflict) =>
            conflict
              .columns(["root", "script", "fingerprint"])
              .doUpdateSet((update) => ({
                updated_at: update.ref("excluded.updated_at"),
              })),
          )
          .execute();
        await trx
          .deleteFrom("trusted_script")
          .where("root", "=", version.root)
          .where("script", "=", version.script)
          .where(
            "id",
            "not in",
            trx
              .selectFrom("trusted_script")
              .select("id")
              .where("root", "=", version.root)
              .where("script", "=", version.script)
              .orderBy("updated_at", "desc")
              .orderBy("id", "desc")
              .limit(kept),
          )
          .execute();
      }
    });
  }

  public async deleteScripts(
    root: string,
    scripts: readonly string[],
  ): Promise<void> {
    if (scripts.length === 0) {
      return;
    }
    await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("trusted_script")
          .where("root", "=", root)
          .where("script", "in", scripts)
          .execute(),
      );
  }

  public async save(
    versions: TrustedScriptAggregate | readonly TrustedScriptAggregate[],
  ): Promise<void> {
    const rows = (
      versions instanceof TrustedScriptAggregate ? [versions] : versions
    ).map((version) => this.#mapper.toPersistence(version));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("trusted_script")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .columns(["root", "script", "fingerprint"])
            .doUpdateSet((update) => ({
              updated_at: update.ref("excluded.updated_at"),
            })),
        )
        .execute();
    });
  }

  public async delete(version: TrustedScriptAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("trusted_script")
          .where("id", "=", version.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
