import { DismissFoundLabelCommand } from "@repo/core/modules/label/commands/dismiss-found-label/dismiss-found-label.command";
import { HideLabelCommand } from "@repo/core/modules/label/commands/hide-label/hide-label.command";
import type { HideLabelResponseDto } from "@repo/core/modules/label/commands/hide-label/hide-label.response.dto";
import { RenameLabelCommand } from "@repo/core/modules/label/commands/rename-label/rename-label.command";
import type { RenameLabelResponseDto } from "@repo/core/modules/label/commands/rename-label/rename-label.response.dto";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { UndoLabelNamesCommand } from "@repo/core/modules/label/commands/undo-label-names/undo-label-names.command";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import type { ListTaskLabelsResponseDto } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.response.dto";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import type { ListUsedLabelsResponseDto } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.response.dto";
import type { CallingActor } from "@repo/host/command/actor";
import type {
  DismissFoundLabelInput,
  HiddenLabel,
  HideLabelInput,
  LabelDone,
  LabelledTasks,
  LabelNameUndo,
  LabelSpaceInput,
  RenamedLabel,
  RenameLabelInput,
  SetLabelsInput,
  UndoLabelNamesInput,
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
      nameable: task.nameable,
      labels: task.labels.map(({ key, value, origin, by }) => ({
        key,
        value,
        origin,
        by,
      })),
      found: task.found.map(({ key, value, by }) => ({ key, value, by })),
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
    renamed: used.renamed.map(({ label, now }) => ({
      label: { key: label.key, value: label.value },
      now: { key: now.key, value: now.value },
    })),
  };
}

export function toSetLabelsCommand(
  input: SetLabelsInput,
  actor: CallingActor,
): SetLabelsCommand {
  return new SetLabelsCommand({
    taskId: input.taskId,
    set: input.set,
    remove: input.remove,
    filledBy: actor.kind === "person" ? null : actor,
  });
}

export function toDismissFoundLabelCommand(
  input: DismissFoundLabelInput,
): DismissFoundLabelCommand {
  return new DismissFoundLabelCommand({
    taskId: input.taskId,
    key: input.key,
  });
}

export function toRenameLabelCommand(
  input: RenameLabelInput,
): RenameLabelCommand {
  return new RenameLabelCommand({
    orgId: input.orgId,
    from: input.from,
    to: input.to,
  });
}

export function toHideLabelCommand(input: HideLabelInput): HideLabelCommand {
  return new HideLabelCommand({ orgId: input.orgId, label: input.label });
}

function toLabelNameUndo({
  before,
  changedAt,
}: HideLabelResponseDto["undo"][number]): LabelNameUndo {
  return {
    before: {
      key: before.key,
      value: before.value,
      toKey: before.toKey,
      toValue: before.toValue,
      hiddenBefore: before.hiddenBefore?.toISOString() ?? null,
      namedAt: before.namedAt.toISOString(),
      deleted: before.deleted,
    },
    changedAt: changedAt.toISOString(),
  };
}

export function toHiddenLabel(hidden: HideLabelResponseDto): HiddenLabel {
  return { tasks: hidden.tasks, undo: hidden.undo.map(toLabelNameUndo) };
}

export function toRenamedLabel(renamed: RenameLabelResponseDto): RenamedLabel {
  return {
    tasks: renamed.tasks,
    to: { key: renamed.to.key, value: renamed.to.value },
    merged: renamed.merged,
    undo: renamed.undo.map(toLabelNameUndo),
  };
}

export function toUndoLabelNamesCommand(
  input: UndoLabelNamesInput,
): UndoLabelNamesCommand {
  return new UndoLabelNamesCommand({
    orgId: input.orgId,
    undo: input.undo.map(({ before, changedAt }) => ({
      before: {
        key: before.key,
        value: before.value,
        toKey: before.toKey,
        toValue: before.toValue,
        deleted: before.deleted,
        hiddenBefore:
          before.hiddenBefore === null ? null : new Date(before.hiddenBefore),
        namedAt: new Date(before.namedAt),
      },
      changedAt: new Date(changedAt),
    })),
  });
}

export function toLabelDone(_done: void): LabelDone {
  return null;
}
