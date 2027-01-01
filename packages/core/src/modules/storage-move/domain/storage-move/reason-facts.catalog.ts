import {
  MOVE_REASONS,
  type MoveReason,
} from "@repo/core/modules/device-storage/domain/device-storage/move-reason.catalog";

export { MOVE_REASONS };

export type SendingAnswer = "again" | "missing";

interface ReasonFacts {
  isSeenByProof: boolean;
  answeredBySending: SendingAnswer | null;
}

export const REASON_FACTS = {
  open: { isSeenByProof: false, answeredBySending: null },
  personal: { isSeenByProof: false, answeredBySending: null },
  "agent-cannot-continue": { isSeenByProof: false, answeredBySending: null },
  "sending-off": { isSeenByProof: false, answeredBySending: null },
  "rest-off": { isSeenByProof: false, answeredBySending: null },
  unreachable: { isSeenByProof: true, answeredBySending: null },
  "not-kept-by-server": {
    isSeenByProof: true,
    answeredBySending: null,
  },
  "about-to-be-deleted": { isSeenByProof: false, answeredBySending: null },
  "not-sent": { isSeenByProof: true, answeredBySending: "missing" },
  "too-large": { isSeenByProof: true, answeredBySending: null },
  "rest-not-sent": { isSeenByProof: true, answeredBySending: "missing" },
  "copy-differs": { isSeenByProof: true, answeredBySending: "again" },
  "secret-forgotten": { isSeenByProof: true, answeredBySending: null },
  changed: { isSeenByProof: true, answeredBySending: null },
  "cannot-set-aside": { isSeenByProof: false, answeredBySending: null },
  "no-longer-asked": { isSeenByProof: false, answeredBySending: null },
} as const satisfies Record<MoveReason, ReasonFacts>;

export const REASONS_OF_THE_PROOF: readonly MoveReason[] = MOVE_REASONS.filter(
  (reason) => REASON_FACTS[reason].isSeenByProof,
);
