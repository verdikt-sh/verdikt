import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class ClaudeAccountNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_ACCOUNT_NOT_FOUND;
}

export class ClaudeAccountUnavailableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_ACCOUNT_UNAVAILABLE;

  public override readonly isMetadataPublic = true;
}

export class ClaudeAccountSignOutFailedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_ACCOUNT_SIGN_OUT_FAILED;
}

export class ClaudeAccountSignInNotRunningException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_ACCOUNT_SIGN_IN_NOT_RUNNING;
}
