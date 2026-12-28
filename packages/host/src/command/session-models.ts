import { nearestOf } from "@repo/host/command/command-tree";
import { modelRowOf, type StartModels } from "@repo/sdk/start-choice";

const SHOWN_AT_MOST = 12;

export function modelGone(model: string, list: string): string {
  return `The model you use, "${model}", is no longer offered: the agent may refuse it. See: ${list}`;
}

export function unknownModel(
  model: string,
  { models, list }: Pick<StartModels, "models"> & { list: string },
): string | null {
  const names = models
    .filter(({ disabled }) => !disabled)
    .map(({ value }) => value);
  const row = modelRowOf(model, models);
  if (models.length === 0 || row?.disabled === false) {
    return null;
  }
  const near = nearestOf(model, names);
  return [
    `Verdikt does not know the model "${model}".`,
    near === null
      ? `It knows: ${names.slice(0, SHOWN_AT_MOST).join(", ")}.`
      : `Did you mean "${near}"?`,
    `It is kept as you wrote it: the agent may refuse it. See: ${list}`,
  ].join(" ");
}
