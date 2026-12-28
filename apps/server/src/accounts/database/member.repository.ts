import { Inject, Injectable } from "@nestjs/common";

import {
  ACCOUNTS_DB,
  type AccountsDb,
} from "~/accounts/database/accounts.tables";
import { LinkMapper } from "~/accounts/database/link.mapper";
import type {
  MemberRename,
  MemberRepositoryPort,
} from "~/accounts/database/member.repository.port";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";

const MEMBER_COLUMNS = [
  "id",
  "name",
  "email",
  "role",
  "created_at",
  "updated_at",
] as const;

@Injectable()
export class MemberRepository implements MemberRepositoryPort {
  readonly #mapper = new LinkMapper();

  public constructor(@Inject(ACCOUNTS_DB) private readonly db: AccountsDb) {}

  public async find(id: string): Promise<MemberEntity | null> {
    const row = await this.db
      .selectFrom("auth_user")
      .select(MEMBER_COLUMNS)
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toMember(row);
  }

  public async rename({
    memberId,
    name,
    at,
  }: MemberRename): Promise<MemberEntity | null> {
    const row = await this.db
      .updateTable("auth_user")
      .set({ name, updated_at: at })
      .where("id", "=", memberId)
      .returning(MEMBER_COLUMNS)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toMember(row);
  }
}
