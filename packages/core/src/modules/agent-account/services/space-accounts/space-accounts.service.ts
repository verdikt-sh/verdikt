import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_ACCOUNT_DB,
  type AgentAccountDb,
} from "@repo/core/modules/agent-account/database/agent-account.tables";
import { PERSONAL_SPACE_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { ListedAccount } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

export interface TaskSpaces {
  spacesOf(taskIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

const NO_TASK_KNOWN: TaskSpaces = {
  spacesOf: () =>
    Promise.reject(new Error("nothing says which space a task is in")),
};

@Injectable()
export class SpaceAccountsService {
  private tasks: TaskSpaces = NO_TASK_KNOWN;

  public constructor(
    @Inject(AGENT_ACCOUNT_DB) private readonly db: AgentAccountDb,
    private readonly preferences: PreferenceService,
  ) {}

  public spacesWith(tasks: TaskSpaces): void {
    this.tasks = tasks;
  }

  public async spaceOf(taskId: string): Promise<string> {
    return (await this.spacesOf([taskId])).get(taskId) ?? PERSONAL_SPACE_ID;
  }

  public async spacesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, string>> {
    const unique = [...new Set(taskIds)];
    const given =
      unique.length === 0
        ? new Map<string, string>()
        : await this.tasks.spacesOf(unique);
    return new Map(
      unique.map((taskId) => [taskId, given.get(taskId) ?? PERSONAL_SPACE_ID]),
    );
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

  public async chosenByAgent(): Promise<
    Map<AgentName, Map<string, string | null>>
  > {
    const rows = await this.db
      .selectFrom("space_account")
      .select(["space_id", "provider", "account_id"])
      .execute();
    const chosen = new Map<AgentName, Map<string, string | null>>();
    for (const { space_id, provider, account_id } of rows) {
      const spaces = chosen.get(provider) ?? new Map<string, string | null>();
      chosen.set(provider, spaces.set(space_id, account_id));
    }
    return chosen;
  }

  public async chosen(
    provider: AgentName,
  ): Promise<Map<string, string | null>> {
    return (await this.chosenByAgent()).get(provider) ?? new Map();
  }

  public async choose(
    spaceIds: readonly string[],
    { id, provider }: Pick<ListedAccount, "id" | "provider">,
  ): Promise<void> {
    await this.db
      .insertInto("space_account")
      .values(
        spaceIds.map((spaceId) => ({
          space_id: spaceId,
          provider,
          account_id: id,
        })),
      )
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
    const rows = await this.db
      .selectFrom("space_account")
      .select("space_id")
      .distinct()
      .execute();
    const left = rows
      .map((row) => row.space_id)
      .filter((spaceId) => !known.includes(spaceId));
    if (left.length > 0) {
      await this.db
        .deleteFrom("space_account")
        .where("space_id", "in", left)
        .execute();
    }
    return left;
  }
}
