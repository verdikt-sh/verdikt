import { capitalized } from "~/lib/capitalized";

export function agentLabelOf({
  model,
  effort,
}: {
  model: string;
  effort: string;
}): string {
  return `${capitalized(model)} · ${effort}`;
}
