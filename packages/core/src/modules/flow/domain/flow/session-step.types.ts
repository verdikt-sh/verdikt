const SESSION_STEP_KINDS = ["skill", "workflow"] as const;

export type SessionStepKind = (typeof SESSION_STEP_KINDS)[number];

export function isSessionStepKind(
  kind: string | null | undefined,
): kind is SessionStepKind {
  return SESSION_STEP_KINDS.some((session) => session === kind);
}

export function runsInSession<Step extends { kind: string }>(
  step: Step | null | undefined,
): step is Extract<Step, { kind: SessionStepKind }> {
  return isSessionStepKind(step?.kind);
}
