import {
  ServerAppTooOldException,
  ServerEmailInvalidException,
  ServerSignInFailedException,
  ServerSignInRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  CONVERSATION_CHUNK_REFUSALS,
  FRICTIONS_REFUSALS,
  PUT_DOCUMENT_REFUSALS,
  READ_DOCUMENT_REFUSALS,
  ServerAnswerDomainService,
  SIGN_OUT_DEVICE_REFUSALS,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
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

  it("says a session that is no longer authorised is a refused sign-in", () => {
    expect(
      answers.signInFailure({ ok: false, failure: "unauthorized" }),
    ).toBeInstanceOf(ServerSignInRefusedException);
  });

  it("says no wait was asked when a busy server named none", () => {
    expect(answers.tooManyAttempts().retryAfterMs).toBeNull();
  });

  it.each(["hash-mismatch", "not-text", "kind-not-kept", "too-large"] as const)(
    "says why the server did not keep a document it refuses as %s",
    (reason) => {
      expect(answers.refused(reason, PUT_DOCUMENT_REFUSALS)).toBe(reason);
    },
  );

  it.each(["hash-mismatch", "too-large", "conflict", "store-full"] as const)(
    "tells a conversation chunk refused as %s by that name",
    (reason) => {
      expect(answers.refused(reason, CONVERSATION_CHUNK_REFUSALS)).toBe(reason);
    },
  );

  it("takes a document or a device already gone as gone, and a friction batch refused as invalid", () => {
    expect(answers.refused("document-gone", READ_DOCUMENT_REFUSALS)).toBeNull();
    expect(answers.refused("device-gone", SIGN_OUT_DEVICE_REFUSALS)).toBeNull();
    expect(answers.refused("invalid", FRICTIONS_REFUSALS)).toBe("invalid");
  });
});
