import { Injectable } from "@nestjs/common";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import type {
  AppendedSkillUses,
  AppendSkillUsesRefusal,
  DocumentContent,
  ConversationCopiesDeletion,
  DeleteConversationCopiesRefusal,
  PutConversationChunkRefusal,
  ReadConversationChunk,
  ReadConversationChunkRefusal,
  PutDocumentRefusal,
  PutFrictionsRefusal,
  ReadDocumentRefusal,
  SentConversationChunk,
  SentDocument,
  SentFrictions,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import {
  ServerAppTooOldException,
  ServerEmailInvalidException,
  ServerSignInFailedException,
  ServerSignInRefusedException,
  ServerSkillUsesRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  CommonRefusal,
  ServerAnswer,
  ServerIncompatibility,
} from "@repo/core/modules/server/domain/server/server.types";

export type Refusals<Value, Refusal extends string> = Record<
  Refusal,
  () => ExceptionBase | { value: Value }
>;

export const CONVERSATION_CHUNK_REFUSALS: Refusals<
  SentConversationChunk,
  PutConversationChunkRefusal
> = {
  "hash-mismatch": () => ({ value: "hash-mismatch" }),
  "too-large": () => ({ value: "too-large" }),
  conflict: () => ({ value: "conflict" }),
  "store-full": () => ({ value: "store-full" }),
};

export const CONVERSATION_DELETION_REFUSALS: Refusals<
  ConversationCopiesDeletion,
  DeleteConversationCopiesRefusal
> = { unfinished: () => ({ value: "unfinished" }) };

export const READ_CONVERSATION_CHUNK_REFUSALS: Refusals<
  ReadConversationChunk,
  ReadConversationChunkRefusal
> = {
  "copy-gone": () => ({ value: "copy-gone" }),
  "chunk-gone": () => ({ value: "chunk-gone" }),
};

export const APPEND_SKILL_USES_REFUSALS: Refusals<
  AppendedSkillUses,
  AppendSkillUsesRefusal
> = {
  invalid: () =>
    new ServerSkillUsesRefusedException("The server refused the batch"),
};

export const PUT_DOCUMENT_REFUSALS: Refusals<SentDocument, PutDocumentRefusal> =
  {
    "hash-mismatch": () => ({ value: "hash-mismatch" }),
    "not-text": () => ({ value: "not-text" }),
    "kind-not-kept": () => ({ value: "kind-not-kept" }),
    "too-large": () => ({ value: "too-large" }),
  };

export const FRICTIONS_REFUSALS: Refusals<SentFrictions, PutFrictionsRefusal> =
  {
    invalid: () => ({ value: "invalid" }),
  };

export const READ_DOCUMENT_REFUSALS: Refusals<
  DocumentContent | null,
  ReadDocumentRefusal
> = { "document-gone": () => ({ value: null }) };

export const SIGN_OUT_DEVICE_REFUSALS: Refusals<null, SignOutDeviceRefusal> = {
  "device-gone": () => ({ value: null }),
};

const SIGN_IN_REFUSED_AS: Record<SignInRefusal, () => ExceptionBase> = {
  credentials: () =>
    new ServerSignInRefusedException("The server refused the sign-in"),
  "email-invalid": () =>
    new ServerEmailInvalidException("The server refused a malformed email"),
  "bad-request": () =>
    new ServerSignInFailedException(
      "The server refused the sign-in for a reason the app does not know",
    ),
};

export type Failure<Refusal extends string> = Exclude<
  ServerAnswer<unknown, Refusal>,
  { ok: true }
>;

@Injectable()
export class ServerAnswerDomainService {
  public answered<Value, Refusal extends string>(
    answer: ServerAnswer<Value, Refusal>,
    refusals: Refusals<Value, Refusal>,
  ): Value {
    if (answer.ok) {
      return answer.value;
    }
    if (answer.failure === "refused" && "retryAfterMs" in answer) {
      throw this.tooManyAttempts(answer.retryAfterMs);
    }
    if (answer.failure === "refused") {
      return this.refused(answer.reason, refusals);
    }
    throw new ServerUnreachableException("The server did not answer");
  }

  public refused<Value, Refusal extends string>(
    reason: Refusal | CommonRefusal,
    refusals: Refusals<Value, Refusal>,
  ): Value {
    if (reason === "busy") {
      throw this.tooManyAttempts();
    }
    const outcome = refusals[reason]();
    if (outcome instanceof ExceptionBase) {
      throw outcome;
    }
    return outcome.value;
  }

  public signInFailure(failure: Failure<SignInRefusal>): ExceptionBase {
    if (failure.failure === "unreachable") {
      return new ServerUnreachableException("The server did not answer");
    }
    if (failure.failure !== "refused") {
      return new ServerSignInRefusedException("The server refused the sign-in");
    }
    if (failure.reason === "busy") {
      return this.tooManyAttempts();
    }
    return SIGN_IN_REFUSED_AS[failure.reason]();
  }

  public tooManyAttempts(
    retryAfterMs: number | null = null,
  ): ServerTooManyAttemptsException {
    return new ServerTooManyAttemptsException(
      "The server refused too many attempts",
      retryAfterMs,
    );
  }

  public incompatible(
    incompatibility: ServerIncompatibility,
  ): ServerAppTooOldException | ServerTooOldException {
    return incompatibility.outdated === "app"
      ? new ServerAppTooOldException("The server needs a newer app")
      : new ServerTooOldException("The server is older than the app needs");
  }
}
