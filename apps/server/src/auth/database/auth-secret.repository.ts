import { Inject, Injectable } from "@nestjs/common";

import type { AuthSecretRepositoryPort } from "~/auth/database/auth-secret.repository.port";
import { AUTH_DB, type AuthDb } from "~/auth/database/auth.tables";

const AUTH_SECRET = "auth-secret";

@Injectable()
export class AuthSecretRepository implements AuthSecretRepositoryPort {
  public constructor(@Inject(AUTH_DB) private readonly db: AuthDb) {}

  public ensure(candidate: { value: string; at: Date }): Promise<string> {
    return this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("server_setting")
        .values({
          name: AUTH_SECRET,
          value: candidate.value,
          created_at: candidate.at,
        })
        .onConflict((conflict) => conflict.column("name").doNothing())
        .execute();
      const kept = await trx
        .selectFrom("server_setting")
        .select("value")
        .where("name", "=", AUTH_SECRET)
        .executeTakeFirstOrThrow();
      return kept.value;
    });
  }
}
