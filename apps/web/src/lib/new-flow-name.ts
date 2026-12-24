import type { FlowEntry, FlowGroup, NewFlowLevel } from "@repo/sdk";

const NAME_MAX_LENGTH = 64;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const NO_FLOWS: readonly FlowEntry[] = [];

export type NewFlowNameProblem = "FLOW.NAME_REFUSED" | "FLOW.NAME_TAKEN";

type NewFlowPlace = { level: NewFlowLevel; root: string | null };

export function flowsOfPlace(
  groups: readonly FlowGroup[] | null,
  { level, root }: NewFlowPlace,
): readonly FlowEntry[] {
  const group = groups?.find(
    ({ kind, repoPath }) =>
      kind === level && (level === "personal" || repoPath === root),
  );
  return group?.flows ?? NO_FLOWS;
}

export function newFlowNameProblem(
  typed: string,
  flows: readonly Pick<FlowEntry, "name">[],
): NewFlowNameProblem | null {
  const name = typed.trim();
  if (name === "") {
    return null;
  }
  if (name.length > NAME_MAX_LENGTH || !NAME.test(name)) {
    return "FLOW.NAME_REFUSED";
  }
  const wanted = name.toLowerCase();
  return flows.some((flow) => flow.name.toLowerCase() === wanted)
    ? "FLOW.NAME_TAKEN"
    : null;
}
