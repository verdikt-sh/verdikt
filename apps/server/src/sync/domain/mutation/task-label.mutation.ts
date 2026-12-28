import {
  SYNC_MUTATION_NAMES,
  type TaskLabelArgs,
  taskLabelArgsSchema,
} from "@repo/server-contract/sync.contract";

import { LabelWriting } from "~/sync/domain/mutation/label-writing";

export interface TaskLabelMutation {
  name: typeof SYNC_MUTATION_NAMES.TASK_LABEL;
  args: TaskLabelArgs;
  target: { table: "task"; id: string };
  parent: { table: "task"; id: string; attach: "owner-or-label-manager" };
}

function namesEachKeyOnce({ set, remove }: TaskLabelArgs): boolean {
  const keys = [...set.map(({ key }) => key), ...remove];
  return keys.length > 0 && new Set(keys).size === keys.length;
}

export class TaskLabelReader {
  readonly #writing = new LabelWriting();

  public read(args: unknown): TaskLabelMutation | null {
    const parsed = taskLabelArgsSchema.safeParse(args);
    if (!parsed.success || !this.isWritten(parsed.data)) {
      return null;
    }
    const { id } = parsed.data;
    return {
      name: SYNC_MUTATION_NAMES.TASK_LABEL,
      args: parsed.data,
      target: { table: "task", id },
      parent: { table: "task", id, attach: "owner-or-label-manager" },
    };
  }

  private isWritten(args: TaskLabelArgs): boolean {
    return (
      namesEachKeyOnce(args) &&
      args.remove.every((key) => this.#writing.isKey(key)) &&
      args.set.every(
        ({ key, value }) =>
          this.#writing.isKey(key) && this.#writing.isValue(value),
      )
    );
  }
}
