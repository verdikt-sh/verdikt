import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class CodeStaysException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CHECKPOINT_CODE_STAYS;
  public override readonly isMetadataPublic = true;

  public constructor(reason: string) {
    super(reason, { metadata: { reason } });
  }
}
