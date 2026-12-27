import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_ACCOUNT_DB,
  type AgentAccountDb,
} from "@repo/core/modules/agent-account/database/agent-account.tables";
import { PERSONAL_SPACE_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

const PROVIDER = "claude";

export interface TaskSpaces {
  spaceOf(taskId: string): Promise<string | null>;
}

const EVERY_TASK_IN_PERSONAL: TaskSpaces = {
  spaceOf: () => Promise.resolve(null),
};

@Injectable()
export class SpaceAccountsService {
  private tasks: TaskSpaces = EVERY_TASK_IN_PERSONAL;

  public constructor(
    @Inject(AGENT_ACCOUNT_DB) private readonly db: AgentAccountDb,
    private readonly preferences: PreferenceService,
  ) {}

  public spacesWith(tasks: TaskSpaces): void {
    this.tasks = tasks;
  }

  public async spaceOf(taskId: string): Promise<string> {
    return (await this.tasks.spaceOf(taskId)) ?? PERSONAL_SPACE_ID;
  }

  public async shown(): Promise<string> {
    const [current, spaces] = await Promise.all([
      this.preferences.get("currentOrganisation"),
      this.known(),
    ]);
    return current !== null && spaces.includes(current)
      ? current
      : PERSONAL_SPACE_ID;
  }

  public async known(): Promise<string[]> {
    return [
      PERSONAL_SPACE_ID,
      ...(await this.preferences.attachedOrganisations()),
    ];
  }

  public async chosen(): Promise<Map<string, string | null>> {
    const rows = await this.db
      .selectFrom("space_account")
      .select(["space_id", "account_id"])
      .where("provider", "=", PROVIDER)
      .execute();
    return new Map(rows.map((row) => [row.space_id, row.account_id]));
  }

  public async choose(spaceId: string, accountId: string): Promise<void> {
    await this.db
      .insertInto("space_account")
      .values({
        space_id: spaceId,
        provider: PROVIDER,
        account_id: accountId,
      })
      .onConflict((conflict) =>
        conflict.columns(["space_id", "provider"]).doUpdateSet((update) => ({
          account_id: update.ref("excluded.account_id"),
        })),
      )
      .execute();
  }

  public async toChooseAgain(accountId: string): Promise<void> {
    await this.db
      .updateTable("space_account")
      .set({ account_id: null })
      .where("account_id", "=", accountId)
      .execute();
  }

  public async forgetLeft(): Promise<string[]> {
    const known = await this.known();
    const left = [...(await this.chosen()).keys()].filter(
      (spaceId) => !known.includes(spaceId),
    );
    if (left.length > 0) {
      await this.db
        .deleteFrom("space_account")
        .where("space_id", "in", left)
        .execute();
    }
    return left;
  }
}
