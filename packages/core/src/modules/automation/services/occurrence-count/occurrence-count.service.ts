import { Inject, Injectable } from "@nestjs/common";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";

@Injectable()
export class OccurrenceCountService {
  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async of(automationId: string): Promise<number> {
    const { total } = await this.db
      .selectFrom("automation_occurrence")
      .select((select) => select.fn.countAll<number | string>().as("total"))
      .where("automation_id", "=", automationId)
      .executeTakeFirstOrThrow();
    return Number(total);
  }
}
