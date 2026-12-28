import { Inject, Injectable } from "@nestjs/common";

import {
  ACCOUNTS_DB,
  type AccountsDb,
  type AccountsTransaction,
} from "~/accounts/database/accounts.tables";
import { LinkMapper } from "~/accounts/database/link.mapper";
import type { ResetLinkRepositoryPort } from "~/accounts/database/reset-link.repository.port";
import type { LinkAggregate } from "~/accounts/domain/link/link.aggregate";

interface AcceptedToken {
  trx: AccountsTransaction;
  tokenHash: string;
  at: Date;
}

interface Revocation {
  trx: AccountsTransaction;
  memberId: string;
  keptTokenHash: string;
  at: Date;
}

@Injectable()
export class ResetLinkRepository implements ResetLinkRepositoryPort {
  readonly #mapper = new LinkMapper();

  public constructor(@Inject(ACCOUNTS_DB) private readonly db: AccountsDb) {}

  public async replace(link: LinkAggregate): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const member = await trx
        .selectFrom("auth_user")
        .select("id")
        .where("id", "=", link.memberId)
        .forNoKeyUpdate()
        .executeTakeFirst();
      if (member === undefined) {
        return false;
      }
      await this.revokeOthers({
        trx,
        memberId: member.id,
        keptTokenHash: link.tokenHash,
        at: link.createdAt,
      });
      await trx
        .insertInto("link")
        .values(this.#mapper.toPersistence(link))
        .execute();
      return true;
    });
  }

  public async revokeOthersOnAccept({
    trx,
    tokenHash,
    at,
  }: AcceptedToken): Promise<void> {
    const member = await trx
      .selectFrom("link")
      .innerJoin("auth_user", "auth_user.id", "link.member_id")
      .select("auth_user.id")
      .where("link.token_hash", "=", tokenHash)
      .where("link.kind", "=", "reset")
      .forNoKeyUpdate("auth_user")
      .executeTakeFirst();
    if (member !== undefined) {
      await this.revokeOthers({
        trx,
        memberId: member.id,
        keptTokenHash: tokenHash,
        at,
      });
    }
  }

  private async revokeOthers({
    trx,
    memberId,
    keptTokenHash,
    at,
  }: Revocation): Promise<void> {
    await trx
      .updateTable("link")
      .set({ revoked_at: at })
      .where("kind", "=", "reset")
      .where("member_id", "=", memberId)
      .where("token_hash", "!=", keptTokenHash)
      .where("consumed_at", "is", null)
      .where("revoked_at", "is", null)
      .execute();
  }
}
