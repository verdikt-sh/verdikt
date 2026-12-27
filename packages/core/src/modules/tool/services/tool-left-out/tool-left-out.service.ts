import { Inject, Injectable } from "@nestjs/common";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";

export interface LeaveToolsOutInput {
  taskId: string;
  names: readonly string[];
  broughtBack: readonly string[];
}

@Injectable()
export class ToolLeftOutService {
  public constructor(@Inject(TOOL_DB) private readonly db: ToolDb) {}

  public async leaveOut({
    taskId,
    names,
    broughtBack,
  }: LeaveToolsOutInput): Promise<void> {
    if (broughtBack.length > 0) {
      await this.db
        .deleteFrom("left_out_tool")
        .where("task_id", "=", taskId)
        .where("tool", "in", broughtBack)
        .execute();
    }
    if (names.length === 0) {
      return;
    }
    await this.db
      .insertInto("left_out_tool")
      .values(names.map((tool) => ({ task_id: taskId, tool })))
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  public async namesOf(taskId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("left_out_tool")
      .select("tool")
      .where("task_id", "=", taskId)
      .orderBy("tool")
      .execute();
    return rows.map(({ tool }) => tool);
  }

  public refusalOf(name: string): string {
    return `${name} was left out at launch.`;
  }
}
