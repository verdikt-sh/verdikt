import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import type { ListTaskLabelsResponseDto } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.response.dto";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import type { ListUsedLabelsResponseDto } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.response.dto";
import type {
  LabelDone,
  LabelledTasks,
  LabelSpaceInput,
  SetLabelsInput,
  UsedLabels,
} from "@repo/sdk";

export function toListTaskLabelsQuery(
  input: LabelSpaceInput,
): ListTaskLabelsQuery {
  return new ListTaskLabelsQuery({ orgId: input.orgId });
}

export function toLabelledTasks(
  list: ListTaskLabelsResponseDto,
): LabelledTasks {
  return {
    tasks: list.tasks.map((task) => ({
      taskId: task.taskId,
      editable: task.editable,
      labels: task.labels.map(({ key, value, origin, by }) => ({
        key,
        value,
        origin,
        by,
      })),
    })),
  };
}

export function toListUsedLabelsQuery(
  input: LabelSpaceInput,
): ListUsedLabelsQuery {
  return new ListUsedLabelsQuery({ orgId: input.orgId });
}

export function toUsedLabels(used: ListUsedLabelsResponseDto): UsedLabels {
  return {
    labels: used.labels.map(({ label, tasks }) => ({
      label: { key: label.key, value: label.value },
      tasks,
    })),
  };
}

export function toSetLabelsCommand(input: SetLabelsInput): SetLabelsCommand {
  return new SetLabelsCommand({
    taskId: input.taskId,
    set: input.set,
    remove: input.remove,
  });
}

export function toLabelDone(_done: void): LabelDone {
  return null;
}
