import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  AGENT_ACCOUNT_DB,
  type AgentAccountDb,
} from "@repo/core/modules/agent-account/database/agent-account.tables";
import {
  ACCOUNT_AGENTS,
  ownAccountIdOf,
} from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AgentAccountNotFoundException } from "@repo/core/modules/agent-account/domain/agent-account.exceptions";
import type { ListedAccount } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export type UnsignedAccount = Pick<ListedAccount, "id" | "provider">;

export function ownAccountOf(provider: AgentName): ListedAccount {
  return {
    id: ownAccountIdOf(provider),
    provider,
    own: true,
    email: null,
    plan: null,
  };
}

@Injectable()
export class AccountListService {
  private readonly leaving = new Set<string>();

  public constructor(
    @Inject(AGENT_ACCOUNT_DB) private readonly db: AgentAccountDb,
    private readonly clock: ClockService,
  ) {}

  public async all(): Promise<ListedAccount[]> {
    return [...(await this.byAgent()).values()].flat();
  }

  public async byAgent(): Promise<Map<AgentName, ListedAccount[]>> {
    const rows = await this.db
      .selectFrom("agent_account")
      .select(["id", "provider", "email", "plan"])
      .where("email", "is not", null)
      .orderBy("added_at")
      .orderBy("id")
      .execute();
    return new Map(
      ACCOUNT_AGENTS.map((agent) => [
        agent,
        [
          ownAccountOf(agent),
          ...rows
            .filter(({ provider }) => provider === agent)
            .map((row) => ({ ...row, own: false })),
        ],
      ]),
    );
  }

  public async listed(provider: AgentName): Promise<ListedAccount[]> {
    return (await this.byAgent()).get(provider) ?? [ownAccountOf(provider)];
  }

  public async get(id: string): Promise<ListedAccount> {
    const found = (await this.all()).find((account) => account.id === id);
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

  public async addUnsigned(provider: AgentName): Promise<string> {
    const at = this.clock.now();
    const id = uuidV7(at);
    await this.db
      .insertInto("agent_account")
      .values({
        id,
        provider,
        email: null,
        plan: null,
        added_at: at,
      })
      .execute();
    return id;
  }

  public async unsigned(): Promise<UnsignedAccount[]> {
    return this.db
      .selectFrom("agent_account")
      .select(["id", "provider"])
      .where("email", "is", null)
      .execute();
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
