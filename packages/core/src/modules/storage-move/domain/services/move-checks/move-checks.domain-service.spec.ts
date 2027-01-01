import { MoveChecksDomainService } from "@repo/core/modules/storage-move/domain/services/move-checks/move-checks.domain-service";
import type {
  MoveFacts,
  MoveReason,
  StandingFacts,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { describe, expect, it } from "vitest";

const DAY_MS = 86_400_000;

const LEAVES_AT = Date.parse("2026-12-08T10:00:00.000Z");

const ALL_HOLD: StandingFacts = {
  isArchived: true,
  isRunning: false,
  isPersonal: false,
  agentContinues: true,
  sends: true,
  sendsRest: true,
  isReachable: true,
  isKeptByServer: true,
  serverDeletesAt: null,
  leavesAt: LEAVES_AT,
};

const PROVEN: MoveFacts["outcome"] = {
  kind: "proven",
  proof: { copyId: "a", contents: "b", bytes: 1, files: 0, isMasked: false },
  files: [],
};

describe("MoveChecksDomainService", () => {
  const checks = new MoveChecksDomainService();

  it("lets go what every check holds for", () => {
    expect(checks.standing(ALL_HOLD)).toBeNull();
    expect(checks.proven({ ...ALL_HOLD, outcome: PROVEN })).toBeNull();
  });

  it.each<[MoveReason, Partial<StandingFacts>]>([
    ["open", { isArchived: false }],
    ["open", { isRunning: true }],
    ["personal", { isPersonal: true }],
    ["agent-cannot-continue", { agentContinues: false }],
    ["sending-off", { sends: false }],
    ["rest-off", { sendsRest: false }],
    ["sending-off", { sends: false, sendsRest: false }],
    ["unreachable", { isReachable: false }],
    ["not-kept-by-server", { isKeptByServer: false }],
    ["about-to-be-deleted", { serverDeletesAt: LEAVES_AT + 30 * DAY_MS }],
  ])("says %s for %o", (reason, broken) => {
    expect(checks.standing({ ...ALL_HOLD, ...broken })).toBe(reason);
  });

  it("lets go what the server deletes more than thirty days after it leaves", () => {
    expect(
      checks.standing({
        ...ALL_HOLD,
        serverDeletesAt: LEAVES_AT + 30 * DAY_MS + 1,
      }),
    ).toBeNull();
  });

  it.each<MoveReason>([
    "not-sent",
    "rest-not-sent",
    "copy-differs",
    "secret-forgotten",
    "changed",
    "too-large",
    "unreachable",
    "not-kept-by-server",
  ])("says %s when that is what the reading found", (reason) => {
    expect(
      checks.proven({ ...ALL_HOLD, outcome: { kind: "refused", reason } }),
    ).toBe(reason);
  });

  it("says why it could never leave before what the reading found", () => {
    expect(
      checks.proven({
        ...ALL_HOLD,
        isPersonal: true,
        outcome: { kind: "refused", reason: "not-sent" },
      }),
    ).toBe("personal");
  });
});
