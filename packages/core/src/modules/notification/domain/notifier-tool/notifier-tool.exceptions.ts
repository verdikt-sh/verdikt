import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class NotifierToolNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.NOTIFIER_TOOL_NOT_FOUND;
}
