import {
  ServerAppTooOldException,
  ServerEmailInvalidException,
  ServerSignInFailedException,
  ServerSignInRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerAnswerDomainService } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { describe, expect, it } from "vitest";

describe("ServerAnswerDomainService", () => {
  const answers = new ServerAnswerDomainService();
  const refusals = { "document-gone": () => ({ value: null }) };

  it("gives the value of an answer", () => {
    expect(answers.answered({ ok: true, value: 3 }, {})).toBe(3);
  });

  it("turns a known refusal into its value", () => {
    expect(
      answers.answered<string | null, "document-gone">(
        { ok: false, failure: "refused", reason: "document-gone" },
        refusals,
      ),
    ).toBeNull();
  });

  it("throws the exception a refusal names", () => {
    const gone = new ServerUnreachableException("gone");

    expect(() =>
      answers.refused("document-gone", { "document-gone": () => gone }),
    ).toThrow(gone);
  });

  it("says a busy server refused too many attempts", () => {
    expect(() =>
      answers.refused<null, "document-gone">("busy", refusals),
    ).toThrow(ServerTooManyAttemptsException);
  });

  it("keeps how long a busy server asked to wait", () => {
    expect(() =>
      answers.answered<null, never>(
        { ok: false, failure: "refused", reason: "busy", retryAfterMs: 2_000 },
        {},
      ),
    ).toThrow(expect.objectContaining({ retryAfterMs: 2_000 }));
  });

  it("says a silent server is unreachable", () => {
    expect(() =>
      answers.answered({ ok: false, failure: "unreachable" }, {}),
    ).toThrow(ServerUnreachableException);
  });

  it("tells the sign-in failures apart", () => {
    expect(
      answers.signInFailure({ ok: false, failure: "unreachable" }),
    ).toBeInstanceOf(ServerUnreachableException);
    expect(
      answers.signInFailure({
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: null,
      }),
    ).toBeInstanceOf(ServerTooManyAttemptsException);
    expect(
      answers.signInFailure({
        ok: false,
        failure: "refused",
        reason: "credentials",
      }),
    ).toBeInstanceOf(ServerSignInRefusedException);
    expect(
      answers.signInFailure({
        ok: false,
        failure: "refused",
        reason: "email-invalid",
      }),
    ).toBeInstanceOf(ServerEmailInvalidException);
    expect(
      answers.signInFailure({
        ok: false,
        failure: "refused",
        reason: "bad-request",
      }),
    ).toBeInstanceOf(ServerSignInFailedException);
  });

  it("names the side that is too old", () => {
    expect(
      answers.incompatible({
        outdated: "app",
        version: "0.1.0",
        neededVersion: "0.2.0",
      }),
    ).toBeInstanceOf(ServerAppTooOldException);
    expect(
      answers.incompatible({
        outdated: "server",
        version: "0.1.0",
        neededVersion: "0.2.0",
      }),
    ).toBeInstanceOf(ServerTooOldException);
  });
});
