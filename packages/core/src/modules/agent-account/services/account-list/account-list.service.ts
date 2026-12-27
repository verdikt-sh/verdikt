import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  AGENT_ACCOUNT_DB,
  type AgentAccountDb,
} from "@repo/core/modules/agent-account/database/agent-account.tables";
import {
  CLAUDE_PROVIDER,
  OWN_ACCOUNT_ID,
} from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AgentAccountNotFoundException } from "@repo/core/modules/agent-account/domain/agent-account.exceptions";
import type { ListedAccount } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export const OWN_ACCOUNT: ListedAccount = {
  id: OWN_ACCOUNT_ID,
  own: true,
  email: null,
  plan: null,
};

@Injectable()
export class AccountListService {
  private readonly leaving = new Set<string>();

  public constructor(
    @Inject(AGENT_ACCOUNT_DB) private readonly db: AgentAccountDb,
    private readonly clock: ClockService,
  ) {}

  public async listed(): Promise<ListedAccount[]> {
    const rows = await this.db
      .selectFrom("agent_account")
      .select(["id", "email", "plan"])
      .where("email", "is not", null)
      .orderBy("added_at")
      .orderBy("id")
      .execute();
    return [OWN_ACCOUNT, ...rows.map((row) => ({ ...row, own: false }))];
  }

  public async get(id: string): Promise<ListedAccount> {
    const found = (await this.listed()).find((account) => account.id === id);
    if (found === undefined || this.isLeaving(id)) {
      throw new AgentAccountNotFoundException(
        "no agent account has this id on this device",
        { metadata: { accountId: id } },
      );
    }
    return found;
  }

  public isLeaving(id: string): boolean {
    return this.leaving.has(id);
  }

  public async addUnsigned(): Promise<string> {
    const at = this.clock.now();
    const id = uuidV7(at);
    await this.db
      .insertInto("agent_account")
      .values({
        id,
        provider: CLAUDE_PROVIDER,
        email: null,
        plan: null,
        added_at: at,
      })
      .execute();
    return id;
  }

  public async unsignedIds(): Promise<string[]> {
    const rows = await this.db
      .selectFrom("agent_account")
      .select("id")
      .where("email", "is", null)
      .execute();
    return rows.map(({ id }) => id);
  }

  public async signedIn(
    id: string,
    { email, plan }: { email: string; plan: string | null },
  ): Promise<void> {
    await this.db
      .updateTable("agent_account")
      .set({ email, plan })
      .where("id", "=", id)
      .execute();
  }

  public async forget(id: string): Promise<void> {
    await this.db.deleteFrom("agent_account").where("id", "=", id).execute();
  }

  public async whileLeaving(
    id: string,
    work: () => Promise<void>,
  ): Promise<void> {
    this.leaving.add(id);
    try {
      await work();
    } finally {
      this.leaving.delete(id);
    }
  }
}
