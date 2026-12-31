import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";

export interface WaitingCounts {
  queued: number;
  asked: number;
}

@Injectable()
export class OccurrenceCountService {
  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async listedOf(automationId: string): Promise<number> {
    const { total } = await this.db
      .selectFrom("automation_occurrence")
      .select((select) => select.fn.countAll<number | string>().as("total"))
      .where("automation_id", "=", automationId)
      .where("state", "!=", "queued")
      .executeTakeFirstOrThrow();
    return Number(total);
  }

  public async waitingOf(
    automationIds: readonly string[],
  ): Promise<Map<string, WaitingCounts>> {
    const [queued, asked] = await Promise.all([
      readList(automationIds, (ids) =>
        this.db
          .selectFrom("automation_occurrence")
          .select((select) => [
            "automation_id",
            select.fn.countAll<number | string>().as("total"),
          ])
          .where("automation_id", "in", ids)
          .where("state", "=", "queued")
          .groupBy("automation_id")
          .execute(),
      ),
      readList(automationIds, (ids) =>
        this.db
          .selectFrom("trigger_event")
          .select((select) => [
            "automation_id",
            select.fn.countAll<number | string>().as("total"),
          ])
          .where("automation_id", "in", ids)
          .where("state", "=", "asked")
          .groupBy("automation_id")
          .execute(),
      ),
    ]);
    const queuedOf = this.totals(queued);
    const askedOf = this.totals(asked);
    return new Map(
      automationIds.map((id) => [
        id,
        { queued: queuedOf.get(id) ?? 0, asked: askedOf.get(id) ?? 0 },
      ]),
    );
  }

  public async startedOnEvents(
    automationId: string,
    { after }: { after: Date },
  ): Promise<number> {
    const { started } = await this.db
      .selectFrom("automation_occurrence")
      .select((select) => select.fn.countAll<number | string>().as("started"))
      .where("automation_id", "=", automationId)
      .where("trigger", "=", "event")
      .where("started_at", ">", after)
      .executeTakeFirstOrThrow();
    return Number(started);
  }

  private totals(
    rows: readonly { automation_id: string; total: number | string }[],
  ): Map<string, number> {
    return new Map(
      rows.map(({ automation_id: id, total }) => [id, Number(total)]),
    );
  }
}
