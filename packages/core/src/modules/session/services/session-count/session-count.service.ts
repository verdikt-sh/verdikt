import { Inject, Injectable } from "@nestjs/common";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";

@Injectable()
export class SessionCountService {
  public constructor(@Inject(SESSION_DB) private readonly db: SessionDb) {}

  public async countsFor(
    taskIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (taskIds.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .selectFrom("session")
      .select((eb) => ["task_id", eb.fn.countAll<number>().as("sessions")])
      .where("task_id", "in", [...taskIds])
      .groupBy("task_id")
      .execute();
    return new Map(
      rows.map(({ task_id: taskId, sessions }) => [taskId, sessions]),
    );
  }
}
