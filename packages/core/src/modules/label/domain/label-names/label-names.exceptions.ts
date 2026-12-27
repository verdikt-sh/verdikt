import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class LabelNamesNotYoursException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_NAMES_NOT_YOURS;
}

export class LabelKeyTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_KEY_TAKEN;
}

export class LabelNamedSinceException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_NAMED_SINCE;
}
