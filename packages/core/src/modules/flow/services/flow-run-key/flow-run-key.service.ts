import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { sql } from "kysely";

@Injectable()
export class FlowRunKeyService {
  public constructor(@Inject(FLOW_DB) private readonly db: FlowDb) {}

  public async next(taskId: string): Promise<string> {
    const last = await this.db
      .selectFrom("flow_run")
      .select("run_key")
      .where("task_id", "=", taskId)
      .where("run_key", "is not", null)
      .orderBy(sql`cast(substr(run_key, 2) as integer)`, "desc")
      .limit(1)
      .executeTakeFirst();
    return FlowRunAggregate.keyAfter(last?.run_key ?? null);
  }
}
