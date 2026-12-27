export type RunToolResponseDto =
  | { kind: "started"; callId: string }
  | { kind: "changed" };
