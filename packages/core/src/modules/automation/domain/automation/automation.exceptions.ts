import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class AutomationNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AUTOMATION_NOT_FOUND;
}

export class AutomationNeedsEventException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AUTOMATION_NEEDS_EVENT;
}

export class AutomationRepoNotConnectedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AUTOMATION_REPO_NOT_CONNECTED;
}
