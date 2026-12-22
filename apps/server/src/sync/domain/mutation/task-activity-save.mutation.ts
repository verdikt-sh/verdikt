import {
  SYNC_MUTATION_NAMES,
  type TaskActivitySaveArgs,
  taskActivitySaveArgsSchema,
} from "@repo/server-contract/sync.contract";

export interface TaskActivitySaveMutation {
  name: typeof SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE;
  args: TaskActivitySaveArgs;
  target: { table: "task_activity"; id: string };
  parent: { table: "task"; id: string; attach: "owner" };
}

function namesHidden(args: TaskActivitySaveArgs): boolean {
  return !args.personal || (args.flowName === null && args.stepName === null);
}

export class TaskActivitySaveReader {
  public read(args: unknown): TaskActivitySaveMutation | null {
    const parsed = taskActivitySaveArgsSchema.safeParse(args);
    if (!parsed.success || !namesHidden(parsed.data)) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE,
      args: parsed.data,
      target: { table: "task_activity", id: parsed.data.id },
      parent: { table: "task", id: parsed.data.id, attach: "owner" },
    };
  }
}
