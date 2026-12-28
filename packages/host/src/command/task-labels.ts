import type { ReadingHost, RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped, notFound } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import type { NamedObject } from "@repo/host/command/object-names";
import { audienceNames } from "@repo/host/command/task-audience";
import type { LabelledTask } from "@repo/sdk";
import {
  type Label,
  LABEL_REFUSALS,
  type LabelRead,
  readLabel,
} from "@repo/sdk/label";

const LIST = "verdikt label list";

function labelIn(read: LabelRead, help: string): Label {
  if (read.kind === "refused") {
    throw mistyped(LABEL_REFUSALS[read.reason], help);
  }
  return read.label;
}

export function labelTyped(word: string, help: string): Label {
  return labelIn(readLabel(word), help);
}

export function labelsTyped(words: readonly string[], help: string): Label[] {
  const labels = words.map((word) => labelTyped(word, help));
  const twice = labels.find(
    ({ key }, at) => labels.findIndex((one) => one.key === key) !== at,
  );
  if (twice !== undefined) {
    throw mistyped(`A task has one value for ${quoted(twice.key)}.`, help);
  }
  return labels;
}

export function taskAsked(
  { names }: Pick<RunnerPlace, "names">,
  word: string | null,
): Promise<NamedObject> {
  return word === null ? names.own("task") : names.find("task", word);
}

async function spacesOf(
  host: Pick<ReadingHost, "task" | "server">,
  taskId: string,
): Promise<(string | null)[]> {
  const known = (await liveTasks(host)).find(({ id }) => id === taskId);
  return known === undefined
    ? [null, ...(await audienceNames(host)).keys()]
    : [known.orgId];
}

export async function labelsOfTask(
  { host }: Pick<RunnerPlace, "host">,
  { id, title }: NamedObject,
): Promise<LabelledTask> {
  for (const orgId of await spacesOf(host, id)) {
    const { tasks } = await host.label.tasks({ orgId });
    const found = tasks.find(({ taskId }) => taskId === id);
    if (found !== undefined) {
      return found;
    }
  }
  throw notFound(`The labels of ${quoted(title)} cannot be read here.`, LIST);
}
