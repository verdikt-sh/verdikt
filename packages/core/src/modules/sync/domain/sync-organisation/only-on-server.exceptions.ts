import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class OnlyOnServerException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.ONLY_ON_SERVER;

  public override readonly isMetadataPublic = true;
}
