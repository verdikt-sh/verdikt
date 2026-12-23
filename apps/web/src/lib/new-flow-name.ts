import type { FlowGroup, NewFlowLevel } from "@repo/sdk";

const NAME_MAX_LENGTH = 64;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export type NewFlowNameProblem = "FLOW.NAME_REFUSED" | "FLOW.NAME_TAKEN";

type NewFlowNameInput = {
  name: string;
  level: NewFlowLevel;
  root: string;
  groups: readonly FlowGroup[] | null;
};

export function newFlowNameProblem({
  name: typed,
  level,
  root,
  groups,
}: NewFlowNameInput): NewFlowNameProblem | null {
  const name = typed.trim();
  if (name === "") {
    return null;
  }
  if (name.length > NAME_MAX_LENGTH || !NAME.test(name)) {
    return "FLOW.NAME_REFUSED";
  }
  const taken = (groups ?? [])
    .filter(
      ({ kind, repoPath }) =>
        kind === level && (level === "personal" || repoPath === root),
    )
    .some(({ flows }) => flows.some((flow) => flow.name === name));
  return taken ? "FLOW.NAME_TAKEN" : null;
}
