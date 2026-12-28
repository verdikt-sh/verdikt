import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_ACCOUNT_DB,
  type AgentAccountDb,
} from "@repo/core/modules/agent-account/database/agent-account.tables";
import type { SessionChoice } from "@repo/core/modules/agent-account/domain/agent-account.types";

@Injectable()
export class SessionChoicesService {
  public constructor(
    @Inject(AGENT_ACCOUNT_DB) private readonly db: AgentAccountDb,
  ) {}

  public async all(): Promise<Map<string, SessionChoice>> {
    const rows = await this.db
      .selectFrom("session_account_choice")
      .selectAll()
      .orderBy("session_id")
      .execute();
    return new Map(
      rows.map((row) => [
        row.session_id,
        {
          sessionId: row.session_id,
          taskId: row.task_id,
          spaceId: row.space_id,
          accountId: row.account_id,
          state: row.state === "kept" ? "kept" : "pending",
        },
      ]),
    );
  }

  public async of(sessionId: string): Promise<SessionChoice | null> {
    return (await this.all()).get(sessionId) ?? null;
  }

  public async save(choices: readonly SessionChoice[]): Promise<void> {
    if (choices.length === 0) {
      return;
    }
    await this.db
      .insertInto("session_account_choice")
      .values(
        choices.map((choice) => ({
          session_id: choice.sessionId,
          task_id: choice.taskId,
          space_id: choice.spaceId,
          account_id: choice.accountId,
          state: choice.state,
        })),
      )
      .onConflict((conflict) =>
        conflict.column("session_id").doUpdateSet((update) => ({
          task_id: update.ref("excluded.task_id"),
          space_id: update.ref("excluded.space_id"),
          account_id: update.ref("excluded.account_id"),
          state: update.ref("excluded.state"),
        })),
      )
      .execute();
  }

  public async forget(sessionIds: readonly string[]): Promise<void> {
    if (sessionIds.length > 0) {
      await this.db
        .deleteFrom("session_account_choice")
        .where("session_id", "in", sessionIds)
        .execute();
    }
  }

  public async forgetPending(
    spaceId: string,
    accountIds: readonly string[],
  ): Promise<void> {
    await this.db
      .deleteFrom("session_account_choice")
      .where("space_id", "=", spaceId)
      .where("state", "=", "pending")
      .where("account_id", "in", accountIds)
      .execute();
  }

  public async forgetSpaces(spaceIds: readonly string[]): Promise<void> {
    if (spaceIds.length > 0) {
      await this.db
        .deleteFrom("session_account_choice")
        .where("space_id", "in", spaceIds)
        .execute();
    }
  }

  public async forgetAccount(
    accountId: string,
    spaceId: string | null = null,
  ): Promise<void> {
    const rows = this.db
      .deleteFrom("session_account_choice")
      .where("account_id", "=", accountId);
    await (
      spaceId === null ? rows : rows.where("space_id", "=", spaceId)
    ).execute();
  }
}
