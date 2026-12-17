import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  CLAUDE_ACCOUNT_DB,
  type ClaudeAccountDb,
} from "@repo/core/modules/claude-account/database/claude-account.tables";
import type { ClaudeAccountRepositoryPort } from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository.port";
import { ClaudeAccountAggregate } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import { ClaudeAccountMapper } from "@repo/core/modules/claude-account/mappers/claude-account.mapper";

@Injectable()
export class ClaudeAccountRepository implements ClaudeAccountRepositoryPort {
  readonly #mapper = new ClaudeAccountMapper();

  public constructor(
    @Inject(CLAUDE_ACCOUNT_DB) private readonly db: ClaudeAccountDb,
  ) {}

  public async findAll(): Promise<ClaudeAccountAggregate[]> {
    const rows = await this.db
      .selectFrom("claude_account")
      .selectAll()
      .orderBy("added_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<ClaudeAccountAggregate | null> {
    const row = await this.db
      .selectFrom("claude_account")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    accounts: ClaudeAccountAggregate | readonly ClaudeAccountAggregate[],
  ): Promise<void> {
    const rows = (
      accounts instanceof ClaudeAccountAggregate ? [accounts] : accounts
    ).map((account) => this.#mapper.toPersistence(account));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("claude_account")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            name: update.ref("excluded.name"),
            email: update.ref("excluded.email"),
            plan: update.ref("excluded.plan"),
          })),
        )
        .execute();
    });
  }

  public async delete(account: ClaudeAccountAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("claude_account")
          .where("id", "=", account.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
