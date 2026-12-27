import type {
  DismissFoundLabelInput,
  FoundLabel,
  HideLabelInput,
  LabelledTask,
  LabelledTasks,
  SetLabelsInput,
} from "@repo/sdk";
import { sameLabel } from "@repo/sdk/label";

type TaskLabel = LabelledTask["labels"][number];

function byKey(one: TaskLabel, other: TaskLabel): number {
  if (one.key === other.key) {
    return 0;
  }
  return one.key < other.key ? -1 : 1;
}

function withLabelsOf(
  { tasks }: LabelledTasks,
  {
    taskId,
    change,
    found,
  }: {
    taskId: string;
    change: (labels: readonly TaskLabel[]) => TaskLabel[];
    found: (found: readonly FoundLabel[]) => FoundLabel[];
  },
): LabelledTasks {
  const known = tasks.some((task) => task.taskId === taskId);
  const unlabelled = {
    taskId,
    editable: true,
    nameable: false,
    labels: [],
    found: [],
  };
  return {
    tasks: (known ? tasks : [...tasks, unlabelled]).map((task) =>
      task.taskId === taskId
        ? {
            ...task,
            labels: change(task.labels).toSorted(byKey),
            found: found(task.found),
          }
        : task,
    ),
  };
}

function withFound(
  found: readonly FoundLabel[],
  before: readonly FoundLabel[],
): FoundLabel[] {
  return [
    ...found,
    ...before.filter(({ key }) => !found.some((one) => one.key === key)),
  ];
}

export function withTaskLabels(
  tasks: LabelledTasks,
  { taskId, set, remove }: SetLabelsInput,
): LabelledTasks {
  const touched = new Set([...remove, ...set.map(({ key }) => key)]);
  return withLabelsOf(tasks, {
    taskId,
    change: (labels) => [
      ...labels.filter(({ key }) => !touched.has(key)),
      ...set.map((label) => ({ ...label, origin: "hand" as const, by: null })),
    ],
    found: (found) => found.filter(({ key }) => !touched.has(key)),
  });
}

export function withTaskLabelsBack(
  tasks: LabelledTasks,
  { input, before }: { input: SetLabelsInput; before: LabelledTasks },
): LabelledTasks {
  const { taskId, set, remove } = input;
  const written = new Map<string, string | null | undefined>([
    ...remove.map((key) => [key, undefined] as const),
    ...set.map(({ key, value }) => [key, value] as const),
  ]);
  const old = before.tasks.find((task) => task.taskId === taskId);
  return withLabelsOf(tasks, {
    taskId,
    change: (labels) => {
      const now = new Map(labels.map((label) => [label.key, label]));
      const refused = new Set(
        [...written]
          .filter(([key, value]) => now.get(key)?.value === value)
          .map(([key]) => key),
      );
      return [
        ...labels.filter(({ key }) => !refused.has(key)),
        ...(old?.labels ?? []).filter(({ key }) => refused.has(key)),
      ];
    },
    found: (found) => withFound(found, old?.found ?? []),
  });
}

export function withFoundDismissed(
  { tasks }: LabelledTasks,
  { taskId, key }: DismissFoundLabelInput,
): LabelledTasks {
  return {
    tasks: tasks.map((task) =>
      task.taskId === taskId
        ? { ...task, found: task.found.filter((one) => one.key !== key) }
        : task,
    ),
  };
}

export function withFoundDismissedBack(
  { tasks }: LabelledTasks,
  { input, before }: { input: DismissFoundLabelInput; before: LabelledTasks },
): LabelledTasks {
  const old = before.tasks.find(({ taskId }) => taskId === input.taskId);
  return {
    tasks: tasks.map((task) =>
      task.taskId === input.taskId
        ? { ...task, found: withFound(task.found, old?.found ?? []) }
        : task,
    ),
  };
}

export function withLabelHidden(
  { tasks }: LabelledTasks,
  { label }: HideLabelInput,
): LabelledTasks {
  return {
    tasks: tasks.map((task) =>
      task.nameable
        ? {
            ...task,
            labels: task.labels.filter((own) => !sameLabel(own, label)),
          }
        : task,
    ),
  };
}

export function withLabelHiddenBack(
  { tasks }: LabelledTasks,
  { input, before }: { input: HideLabelInput; before: LabelledTasks },
): LabelledTasks {
  const hidden = new Map(
    before.tasks.flatMap(({ taskId, labels }) =>
      labels
        .filter((own) => sameLabel(own, input.label))
        .map((own) => [taskId, own] as const),
    ),
  );
  return {
    tasks: tasks.map((task) => {
      const own = hidden.get(task.taskId);
      return own === undefined || task.labels.some(({ key }) => key === own.key)
        ? task
        : { ...task, labels: [...task.labels, own].toSorted(byKey) };
    }),
  };
}
