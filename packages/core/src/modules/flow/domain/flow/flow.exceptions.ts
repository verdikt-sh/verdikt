import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class FlowNameTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NAME_TAKEN;
}
