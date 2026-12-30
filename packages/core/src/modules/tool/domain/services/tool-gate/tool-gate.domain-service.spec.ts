import {
  ToolGateDomainService,
  type ToolGateState,
} from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import {
  type ToolCaller,
  type ToolQuestion,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolConfirm } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const gate = new ToolGateDomainService(new ToolHoldDomainService());

const PERSON: ToolCaller = { kind: "person" };
const AGENT: ToolCaller = {
  kind: "agent",
  taskId: "task",
  sessionId: "session",
  agent: "Claude",
};
const STEP: ToolCaller = {
  kind: "flow",
  taskId: "task",
  runId: "run",
  stepSeq: 1,
  attempt: 0,
  flow: "report",
};
const FOUND: ToolGateState["secrets"] = {
  missing: [],
  limited: [],
  unreadable: false,
  envFileUnreadable: false,
};
const TRUST: ToolQuestion = { kind: "trust", fingerprint: "now" };
const ASKERS = [
  { who: "an agent", caller: AGENT },
  { who: "a step", caller: STEP },
];
const CONFIRMS: ToolConfirm[] = ["none", "once", "always"];

interface Case extends Omit<Partial<ToolGateState>, "secrets" | "rules"> {
  secrets?: Partial<ToolGateState["secrets"]>;
  rules?: Partial<ToolGateState["rules"]>;
}

function verdictOf({ secrets, rules, ...state }: Case) {
  return gate.verdictOf({
    caller: AGENT,
    fingerprint: "now",
    confirm: "none",
    isTrusted: true,
    isAllowedInTask: false,
    allowed: [],
    ...state,
    rules: { ...USUAL_RULES, ...rules },
    secrets: { ...FOUND, ...secrets },
  });
}

function confirming(
  confirm: "once" | "always",
  fingerprint = "now",
): ToolQuestion {
  return { kind: "confirm", fingerprint, confirm };
}

describe("ToolGateDomainService", () => {
  describe("a notification", () => {
    const caller: ToolCaller = { kind: "notification", event: "step-ask" };

    it.each(CONFIRMS)(
      "goes to a trusted tool with nobody to ask, with confirm %s",
      (confirm) => {
        expect(verdictOf({ caller, confirm })).toEqual({ kind: "run" });
      },
    );

    it("never asks: an untrusted version is refused, a missing secret fails", () => {
      expect(verdictOf({ caller, isTrusted: false }).kind).toBe("refuse");
      expect(verdictOf({ caller, secrets: { missing: ["A_KEY"] } })).toEqual({
        kind: "fail",
        reason: "A_KEY is missing.",
      });
    });
  });

  describe("a person", () => {
    it.each(CONFIRMS)(
      "runs a tool they trust without a question, with confirm %s",
      (confirm) => {
        expect(verdictOf({ caller: PERSON, confirm })).toEqual({ kind: "run" });
      },
    );

    it("is refused a version they do not trust, before its secrets are looked at", () => {
      expect(
        verdictOf({
          caller: PERSON,
          isTrusted: false,
          secrets: { missing: ["A_KEY"] },
        }),
      ).toEqual({
        kind: "refuse",
        reason: expect.stringContaining("not trusted this version"),
      });
    });

    it("sees the call fail when secrets are missing, with their names", () => {
      expect(
        verdictOf({ caller: PERSON, secrets: { missing: ["A_KEY"] } }),
      ).toEqual({ kind: "fail", reason: "A_KEY is missing." });
      expect(
        verdictOf({ caller: PERSON, secrets: { missing: ["A_KEY", "B_KEY"] } }),
      ).toEqual({ kind: "fail", reason: "A_KEY, B_KEY are missing." });
    });

    it("is told when the keychain or the .env could not be read", () => {
      expect(
        verdictOf({
          caller: PERSON,
          secrets: { missing: ["A_KEY"], unreadable: true },
        }),
      ).toMatchObject({
        reason: expect.stringContaining("unlock the keychain"),
      });
      expect(
        verdictOf({
          caller: PERSON,
          secrets: { missing: ["A_KEY"], envFileUnreadable: true },
        }),
      ).toMatchObject({ reason: expect.stringContaining(".env") });
    });
  });

  describe("trust", () => {
    it.each(ASKERS)(
      "is asked of $who first of all, for a version not trusted",
      ({ caller }) => {
        expect(
          verdictOf({
            caller,
            isTrusted: false,
            confirm: "always",
            rules: { stepConfirms: true },
            secrets: { missing: ["A_KEY"] },
          }),
        ).toEqual({ kind: "ask", question: TRUST });
      },
    );

    it.each(ASKERS)(
      "is not asked of $who whose flow trusts its tools",
      ({ caller }) => {
        expect(
          verdictOf({ caller, isTrusted: false, rules: { flowTrusts: true } }),
        ).toEqual({ kind: "run" });
      },
    );

    it("counts a yes for the version it was given to only", () => {
      expect(verdictOf({ isTrusted: false, allowed: [TRUST] })).toEqual({
        kind: "run",
      });
      expect(
        verdictOf({
          isTrusted: false,
          allowed: [{ kind: "trust", fingerprint: "before" }],
        }),
      ).toEqual({ kind: "ask", question: TRUST });
    });
  });

  describe("confirm", () => {
    it.each(["once", "always"] as const)(
      "is asked of an agent for a tool with confirm %s, before its secrets",
      (confirm) => {
        expect(verdictOf({ confirm, secrets: { missing: ["A_KEY"] } })).toEqual(
          { kind: "ask", question: confirming(confirm) },
        );
      },
    );

    it("is asked once in the task for confirm once, each time for confirm always", () => {
      expect(verdictOf({ confirm: "once", isAllowedInTask: true })).toEqual({
        kind: "run",
      });
      expect(verdictOf({ confirm: "always", isAllowedInTask: true })).toEqual({
        kind: "ask",
        question: confirming("always"),
      });
    });

    it("counts a yes until the file changes under it", () => {
      expect(
        verdictOf({ confirm: "always", allowed: [confirming("always")] }),
      ).toEqual({ kind: "run" });
      expect(
        verdictOf({
          confirm: "always",
          allowed: [confirming("always", "before")],
        }),
      ).toEqual({ kind: "ask", question: confirming("always") });
    });

    it.each(CONFIRMS)(
      "of the tool, %s, is never asked of a step",
      (confirm) => {
        expect(verdictOf({ caller: STEP, confirm })).toEqual({ kind: "run" });
      },
    );

    it.each(["once", "always"] as const)(
      "of the tool, %s, is asked of a script of a step, as of an agent",
      (confirm) => {
        const script = { caller: STEP, confirm, rules: { stepConfirms: null } };
        expect(verdictOf(script)).toEqual({
          kind: "ask",
          question: confirming(confirm),
        });
        expect(verdictOf({ ...script, isAllowedInTask: true }).kind).toBe(
          confirm === "once" ? "run" : "ask",
        );
      },
    );

    it.each([true, false])(
      "of the step itself is asked each time, its flow trusting its tools: %s",
      (flowTrusts) => {
        expect(
          verdictOf({
            caller: STEP,
            rules: { stepConfirms: true, flowTrusts },
            isAllowedInTask: true,
          }),
        ).toEqual({ kind: "ask", question: confirming("always") });
      },
    );

    it.each<{ atStart: ToolConfirm; now: ToolConfirm; asks: ToolConfirm }>([
      { atStart: "always", now: "none", asks: "always" },
      { atStart: "always", now: "once", asks: "always" },
      { atStart: "once", now: "none", asks: "once" },
      { atStart: "none", now: "always", asks: "always" },
    ])(
      "is asked as $asks under a flow that trusts: $atStart at the start, $now now",
      ({ atStart, now, asks }) => {
        expect(
          verdictOf({
            confirm: now,
            isTrusted: false,
            rules: { flowTrusts: true, confirmAtStart: atStart },
          }),
        ).toMatchObject({
          kind: "ask",
          question: { kind: "confirm", confirm: asks },
        });
      },
    );
  });

  describe("missing secrets", () => {
    it.each(
      ASKERS.flatMap((asker) =>
        [true, false].map((flowTrusts) => ({ ...asker, flowTrusts })),
      ),
    )(
      "are asked of $who one at a time, its flow trusting its tools: $flowTrusts",
      ({ caller, flowTrusts }) => {
        expect(
          verdictOf({
            caller,
            rules: { flowTrusts },
            secrets: { missing: ["A_KEY", "B_KEY"] },
          }),
        ).toEqual({
          kind: "ask",
          question: { kind: "secret", fingerprint: "now", secret: "A_KEY" },
        });
      },
    );

    it("are not asked when keeping one would erase those that cannot be read", () => {
      expect(
        verdictOf({ secrets: { missing: ["A_KEY"], unreadable: true } }),
      ).toMatchObject({
        kind: "fail",
        reason: expect.stringContaining("unlock the keychain"),
      });
    });

    it.each(
      ASKERS.flatMap((asker) =>
        [{ unreadable: true }, { limited: ["A_KEY"] }].map((secrets) => ({
          ...asker,
          secrets,
        })),
      ),
    )(
      "end the call of $who before its first question when no answer can bring them: $secrets",
      ({ caller, secrets }) => {
        expect(
          verdictOf({
            caller,
            isTrusted: false,
            confirm: "always",
            rules: { stepConfirms: true },
            secrets: { missing: ["A_KEY"], ...secrets },
          }),
        ).toMatchObject({ kind: "fail" });
      },
    );

    it("that a keychain it cannot read would hold are no matter when none is missing", () => {
      expect(
        verdictOf({ isTrusted: false, secrets: { unreadable: true } }),
      ).toEqual({ kind: "ask", question: TRUST });
    });

    it("are not asked when the device keeps one for some flows only", () => {
      expect(
        verdictOf({
          secrets: { missing: ["A_KEY", "B_KEY"], limited: ["B_KEY"] },
        }),
      ).toEqual({
        kind: "fail",
        reason:
          "A_KEY, B_KEY are missing. Settings › Secrets keeps B_KEY for some flows only: let this tool use it there.",
      });
    });
  });
});
