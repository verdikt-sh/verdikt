export const MOVE_REASONS = [
  "open",
  "personal",
  "agent-cannot-continue",
  "sending-off",
  "rest-off",
  "unreachable",
  "not-kept-by-server",
  "about-to-be-deleted",
  "not-sent",
  "too-large",
  "rest-not-sent",
  "copy-differs",
  "secret-forgotten",
  "changed",
  "cannot-set-aside",
  "no-longer-asked",
] as const;

export type MoveReason = (typeof MOVE_REASONS)[number];
