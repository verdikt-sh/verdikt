import { Inject, Injectable } from "@nestjs/common";

import {
  ACCOUNTS_DB,
  type AccountsDb,
} from "~/accounts/database/accounts.tables";
import { LinkMapper } from "~/accounts/database/link.mapper";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";

export interface MemberRename {
  memberId: string;
  name: string;
  at: Date;
}

const MEMBER_COLUMNS = [
  "id",
  "name",
  "email",
  "role",
  "created_at",
  "updated_at",
] as const;

@Injectable()
export class MemberRepository {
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
