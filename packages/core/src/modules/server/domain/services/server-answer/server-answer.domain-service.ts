import { Injectable } from "@nestjs/common";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import type {
  CommonRefusal,
  DocumentContent,
  PutConversationChunkRefusal,
  PutDocumentRefusal,
  PutFrictionsRefusal,
  ReadDocumentRefusal,
  SentConversationChunk,
  SentFrictions,
  ServerAnswer,
  SignInRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerAppTooOldException,
  ServerSignInRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type { ServerIncompatibility } from "@repo/core/modules/server/domain/server/server.types";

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

export const DOCUMENT_UPLOAD_REFUSALS: Refusals<boolean, PutDocumentRefusal> = {
  "hash-mismatch": () => ({ value: false }),
  "not-text": () => ({ value: false }),
};

export const FRICTIONS_REFUSALS: Refusals<SentFrictions, PutFrictionsRefusal> =
  {
    invalid: () => ({ value: "invalid" }),
  };

export const DOCUMENT_READ_REFUSALS: Refusals<
  DocumentContent | null,
  ReadDocumentRefusal
> = { "document-gone": () => ({ value: null }) };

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
    return failure.failure === "refused" && failure.reason === "busy"
      ? this.tooManyAttempts()
      : new ServerSignInRefusedException("The server refused the sign-in");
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
