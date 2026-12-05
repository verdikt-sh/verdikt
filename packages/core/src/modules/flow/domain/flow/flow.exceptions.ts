import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class FlowNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NOT_FOUND;
}
