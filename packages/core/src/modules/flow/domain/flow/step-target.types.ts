export type StepTarget =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };
