import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class LabelNotYoursException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_NOT_YOURS;
}

export class LabelKeptException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_KEPT;
}

export class LabelRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_REFUSED;
}
