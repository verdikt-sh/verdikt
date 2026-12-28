import { Inject, Injectable } from "@nestjs/common";

import {
  ACCOUNTS_DB,
  type AccountsDb,
} from "~/accounts/database/accounts.tables";
import type { OrganizationRepositoryPort } from "~/accounts/database/organization.repository.port";
import { namingMissingTable } from "~/libs/postgres/missing-table";

const ORGANIZATION_ID = "organization-id";

@Injectable()
export class OrganizationRepository implements OrganizationRepositoryPort {
  public constructor(@Inject(ACCOUNTS_DB) private readonly db: AccountsDb) {}

  public async findId(): Promise<string | null> {
    const kept = await namingMissingTable(
      this.db
        .selectFrom("server_setting")
        .select("value")
        .where("name", "=", ORGANIZATION_ID)
        .executeTakeFirst(),
    );
    return kept?.value ?? null;
  }

  public ensureId(candidate: { value: string; at: Date }): Promise<string> {
    return this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("server_setting")
        .values({
          name: ORGANIZATION_ID,
          value: candidate.value,
          created_at: candidate.at,
        })
        .onConflict((conflict) => conflict.column("name").doNothing())
        .execute();
      const kept = await trx
        .selectFrom("server_setting")
        .select("value")
        .where("name", "=", ORGANIZATION_ID)
        .executeTakeFirstOrThrow();
      return kept.value;
    });
  }
}
