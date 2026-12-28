import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import type {
  OrganisationHolder,
  ServerCallFailure,
} from "@repo/core/modules/server/domain/server/server.types";

export class ServerUnreachableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_UNREACHABLE;
}

export class ServerCallFailedException extends ServerUnreachableException {
  public readonly failure: ServerCallFailure;

  public constructor(message: string, failure: ServerCallFailure) {
    super(message);
    this.failure = failure;
  }
}

export class ServerAppTooOldException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_APP_TOO_OLD;
}

export class ServerTooOldException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_TOO_OLD;
}

export class ServerSessionEndedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_SESSION_ENDED;
}

export class ServerSignInRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_SIGN_IN_REFUSED;
}

export class ServerEmailInvalidException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_EMAIL_INVALID;
}

export class ServerSignInFailedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_SIGN_IN_FAILED;
}

export class ServerAddressInvalidException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_ADDRESS_INVALID;
}

export class ServerKeychainUnavailableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_KEYCHAIN_UNAVAILABLE;
}

export class ServerTooManyAttemptsException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_TOO_MANY_ATTEMPTS;

  public readonly retryAfterMs: number | null;

  public constructor(message: string, retryAfterMs: number | null = null) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
}

export class ServerAccessLinkSpentException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_ACCESS_LINK_SPENT;
}

export class ServerEmailTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_EMAIL_TAKEN;
}

export class ServerEmailRequiredException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_EMAIL_REQUIRED;
}

export class ServerNotAllowedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_NOT_ALLOWED;
}

export class ServerMemberGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_MEMBER_GONE;
}

export class ServerSkillUsesRefusedException extends ArgumentInvalidException {}

export class ServerOriginTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_ORIGIN_TAKEN;
}

export class ServerOtherMemberException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SERVER_OTHER_MEMBER;

  public override readonly isMetadataPublic = true;

  public constructor(message: string, holder: OrganisationHolder) {
    super(message, { metadata: { ...holder } });
  }
}

const SERVER_WIDE_EXCEPTIONS = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
] as const;

export function isServerWide(error: unknown): boolean {
  return SERVER_WIDE_EXCEPTIONS.some((exception) => error instanceof exception);
}
