import { Inject, Injectable } from "@nestjs/common";
import type { ExpressionBuilder } from "kysely";

import type {
  Newcomer,
  LinkAcceptance,
  MemberWithDevices,
  MemberAt,
  SessionsAt,
  AccountRepositoryPort,
  AccountRowsSize,
  AppVersionCount,
} from "~/accounts/database/account.repository.port";
import {
  ACCOUNTS_DB,
  type AccountsDb,
  type AccountsTables,
  type AccountsTransaction,
} from "~/accounts/database/accounts.tables";
import { CredentialMapper } from "~/accounts/database/credential.mapper";
import { DeviceMapper } from "~/accounts/database/device.mapper";
import {
  LinkMapper,
  type LinkRow,
  type MemberRow,
} from "~/accounts/database/link.mapper";
import { ResetLinkRepository } from "~/accounts/database/reset-link.repository";
import {
  LinkNotFoundException,
  LinkUsedException,
  MemberEmailTakenException,
} from "~/accounts/domain/accounts.exceptions";
import type { DeviceEntity } from "~/accounts/domain/device/device.entity";
import type { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";
import { CREDENTIAL_PROVIDER_ID } from "~/auth/auth.constants";
import { sizeOfTables } from "~/libs/postgres/table-size";

type AcceptedMember = MemberRow & { credential_version: number };

interface RetiredCredential {
  member: AcceptedMember;
  devicesSignedOut: number;
}

interface MemberSessions extends MemberAt {
  trx: AccountsTransaction;
}

interface Admitting {
  trx: AccountsTransaction;
  link: LinkRow;
  acceptance: LinkAcceptance;
}

const MEMBER_COLUMNS = [
  "id",
  "name",
  "email",
  "role",
  "created_at",
  "updated_at",
  "credential_version",
] as const;

const UNIQUE_VIOLATION = "23505";

const ONE_OWNER_INDEX = "auth_user_one_owner_uidx";

function liveAt(at: Date) {
  return (eb: ExpressionBuilder<AccountsTables, "auth_session">) =>
    eb("auth_session.expires_at", ">", at);
}

function isUniqueViolation(
  error: unknown,
  index: string | null = null,
): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === UNIQUE_VIOLATION &&
    (index === null || Reflect.get(error, "constraint") === index)
  );
}

@Injectable()
export class AccountRepository implements AccountRepositoryPort {
  readonly #mapper = new LinkMapper();

  readonly #devices = new DeviceMapper();

  readonly #credentials = new CredentialMapper();

  public constructor(
    @Inject(ACCOUNTS_DB) private readonly db: AccountsDb,
    private readonly resetLinks: ResetLinkRepository,
  ) {}

  public async findLinkByTokenHash(
    tokenHash: string,
  ): Promise<LinkAggregate | null> {
    const row = await this.db
      .selectFrom("link")
      .selectAll()
      .where("token_hash", "=", tokenHash)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findOpenFirstAdminLink(): Promise<LinkAggregate | null> {
    const row = await this.db
      .selectFrom("link")
      .selectAll()
      .where("kind", "=", "first-admin")
      .where("consumed_at", "is", null)
      .where("revoked_at", "is", null)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async ownerExists(): Promise<boolean> {
    const row = await this.db
      .selectFrom("auth_user")
      .select("id")
      .where("role", "=", "owner")
      .executeTakeFirst();
    return row !== undefined;
  }

  public async listMembers(at: Date): Promise<MemberWithDevices[]> {
    const rows = await this.db
      .selectFrom("auth_user")
      .leftJoin("auth_session", (join) =>
        join.onRef("auth_session.user_id", "=", "auth_user.id").on(liveAt(at)),
      )
      .select((eb) => [
        "auth_user.id",
        "auth_user.name",
        "auth_user.email",
        "auth_user.role",
        "auth_user.created_at",
        "auth_user.updated_at",
        eb.fn.count<string>("auth_session.id").as("device_count"),
      ])
      .groupBy("auth_user.id")
      .execute();
    return rows.map((row) => ({
      member: this.#mapper.toMember(row),
      deviceCount: Number(row.device_count),
    }));
  }

  public async listDevices({
    memberId,
    at,
  }: MemberAt): Promise<DeviceEntity[]> {
    const rows = await this.db
      .selectFrom("auth_session")
      .select([
        "id",
        "user_id",
        "device_name",
        "app_version",
        "created_at",
        "updated_at",
      ])
      .where("user_id", "=", memberId)
      .where(liveAt(at))
      .execute();
    return rows.map((row) => this.#devices.toDomain(row));
  }

  public async countAppVersions(at: Date): Promise<AppVersionCount[]> {
    const rows = await this.db
      .selectFrom("auth_session")
      .select((eb) => [
        "app_version",
        eb.fn.count<string>("id").as("device_count"),
      ])
      .where(liveAt(at))
      .groupBy("app_version")
      .orderBy("app_version")
      .execute();
    return rows.map((row) => ({
      version: row.app_version,
      devices: Number(row.device_count),
    }));
  }

  public stored(): Promise<AccountRowsSize> {
    return sizeOfTables(this.db, {
      tables: ["auth_user", "auth_session", "auth_account", "link"],
      counted: "auth_user",
    });
  }

  public async liveSessions({ ids, at }: SessionsAt): Promise<string[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("auth_session")
      .select("id")
      .where("id", "in", ids)
      .where(liveAt(at))
      .execute();
    return rows.map((row) => row.id);
  }

  public async saveLink(link: LinkAggregate): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("link")
        .values(this.#mapper.toPersistence(link))
        .execute();
    });
  }

  public async replaceFirstAdminLink(link: LinkAggregate): Promise<boolean> {
    try {
      await this.db.transaction().execute(async (trx) => {
        await trx
          .updateTable("link")
          .set({ revoked_at: link.createdAt })
          .where("kind", "=", "first-admin")
          .where("consumed_at", "is", null)
          .where("revoked_at", "is", null)
          .execute();
        await trx
          .insertInto("link")
          .values(this.#mapper.toPersistence(link))
          .execute();
      });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return false;
      }
      throw error;
    }
  }

  public async revokeLink({
    linkId,
    at,
  }: {
    linkId: string;
    at: Date;
  }): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const link = await trx
        .selectFrom("link")
        .select("id")
        .where("id", "=", linkId)
        .forUpdate()
        .executeTakeFirst();
      if (link === undefined) {
        return false;
      }
      await trx
        .updateTable("link")
        .set({ revoked_at: at })
        .where("id", "=", linkId)
        .where("consumed_at", "is", null)
        .where("revoked_at", "is", null)
        .execute();
      return true;
    });
  }

  public async signOutDevice({
    memberId,
    deviceId,
  }: {
    memberId: string;
    deviceId: string;
  }): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const deleted = await trx
        .deleteFrom("auth_session")
        .where("id", "=", deviceId)
        .where("user_id", "=", memberId)
        .returning("id")
        .executeTakeFirst();
      return deleted !== undefined;
    });
  }

  public async resetPassword({
    memberId,
    at,
  }: MemberAt): Promise<number | null> {
    return this.db.transaction().execute(async (trx) => {
      const retired = await this.retireCredential({ trx, memberId, at });
      if (retired === null) {
        return null;
      }
      await trx
        .updateTable("auth_account")
        .set(this.#credentials.toRemovedPassword(at))
        .where("user_id", "=", memberId)
        .where("provider_id", "=", CREDENTIAL_PROVIDER_ID)
        .execute();
      return retired.devicesSignedOut;
    });
  }

  public async removeMember({
    memberId,
    at,
  }: MemberAt): Promise<number | null> {
    return this.db.transaction().execute(async (trx) => {
      const member = await trx
        .selectFrom("auth_user")
        .select("id")
        .where("id", "=", memberId)
        .forUpdate()
        .executeTakeFirst();
      if (member === undefined) {
        return null;
      }
      const devicesSignedOut = await this.deleteSessions({
        trx,
        memberId,
        at,
      });
      await trx.deleteFrom("auth_user").where("id", "=", memberId).execute();
      return devicesSignedOut;
    });
  }

  public async acceptLink(acceptance: LinkAcceptance): Promise<MemberEntity> {
    try {
      return await this.db.transaction().execute(async (trx) => {
        const { tokenHash, at } = acceptance;
        await this.resetLinks.revokeOthersOnAccept({ trx, tokenHash, at });
        const link = await trx
          .updateTable("link")
          .set({ consumed_at: acceptance.at })
          .where("token_hash", "=", acceptance.tokenHash)
          .where("consumed_at", "is", null)
          .where("revoked_at", "is", null)
          .where("expires_at", ">", acceptance.at)
          .returningAll()
          .executeTakeFirst();
        if (link === undefined) {
          throw await this.refusalOf(trx, acceptance);
        }
        const member = await this.admit({ trx, link, acceptance });
        await trx
          .insertInto("auth_session")
          .values(
            this.#credentials.toSession(acceptance.session, {
              id: member.id,
              credentialVersion: member.credential_version,
            }),
          )
          .execute();
        return this.#mapper.toMember(member);
      });
    } catch (error) {
      if (isUniqueViolation(error, ONE_OWNER_INDEX)) {
        throw new LinkUsedException();
      }
      throw error;
    }
  }

  private async admit(admitting: Admitting): Promise<AcceptedMember> {
    const { link, acceptance } = admitting;
    const { admission } = acceptance;
    if (admission.kind === "reset") {
      if (link.kind !== "reset" || link.member_id === null) {
        throw new LinkNotFoundException();
      }
      return this.resetCredential(admitting, link.member_id);
    }
    if (link.kind === "reset") {
      throw new LinkNotFoundException();
    }
    return this.join(admitting, admission.newcomer);
  }

  private async join(
    { trx, link, acceptance }: Admitting,
    newcomer: Newcomer,
  ): Promise<AcceptedMember> {
    const member = await trx
      .insertInto("auth_user")
      .values({
        id: newcomer.id,
        name: newcomer.name,
        email: newcomer.email,
        email_verified: false,
        role: link.role,
        banned: false,
        created_at: acceptance.at,
        updated_at: acceptance.at,
      })
      .onConflict((conflict) => conflict.column("email").doNothing())
      .returning(MEMBER_COLUMNS)
      .executeTakeFirst();
    if (member === undefined) {
      throw new MemberEmailTakenException();
    }
    await trx
      .insertInto("auth_account")
      .values(this.#credentials.toAccount(acceptance.credential, member.id))
      .execute();
    return member;
  }

  private async resetCredential(
    { trx, acceptance }: Admitting,
    memberId: string,
  ): Promise<AcceptedMember> {
    const retired = await this.retireCredential({
      trx,
      memberId,
      at: acceptance.at,
    });
    if (retired === null) {
      throw new LinkNotFoundException();
    }
    const updated = await trx
      .updateTable("auth_account")
      .set(this.#credentials.toNewPassword(acceptance.credential))
      .where("user_id", "=", memberId)
      .where("provider_id", "=", CREDENTIAL_PROVIDER_ID)
      .returning("id")
      .executeTakeFirst();
    if (updated === undefined) {
      await trx
        .insertInto("auth_account")
        .values(this.#credentials.toAccount(acceptance.credential, memberId))
        .execute();
    }
    return retired.member;
  }

  private async retireCredential({
    trx,
    memberId,
    at,
  }: MemberSessions): Promise<RetiredCredential | null> {
    const member = await trx
      .updateTable("auth_user")
      .set((eb) => ({
        credential_version: eb("credential_version", "+", 1),
        updated_at: at,
      }))
      .where("id", "=", memberId)
      .returning(MEMBER_COLUMNS)
      .executeTakeFirst();
    if (member === undefined) {
      return null;
    }
    return {
      member,
      devicesSignedOut: await this.deleteSessions({ trx, memberId, at }),
    };
  }

  private async deleteSessions({
    trx,
    memberId,
    at,
  }: MemberSessions): Promise<number> {
    const deleted = await trx
      .deleteFrom("auth_session")
      .where("user_id", "=", memberId)
      .returning((eb) => liveAt(at)(eb).$castTo<boolean>().as("live"))
      .execute();
    return deleted.filter((session) => session.live).length;
  }

  private async refusalOf(
    trx: AccountsTransaction,
    acceptance: LinkAcceptance,
  ): Promise<Error> {
    const row = await trx
      .selectFrom("link")
      .selectAll()
      .where("token_hash", "=", acceptance.tokenHash)
      .executeTakeFirst();
    if (row === undefined) {
      return new LinkNotFoundException();
    }
    return (
      this.#mapper.toDomain(row).refusalAt(acceptance.at) ??
      new Error("a link the database refused to consume reads as valid")
    );
  }
}
