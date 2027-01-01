import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class StorageConfirmationNeededException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.STORAGE_CONFIRMATION_NEEDED;
}

export class StorageNothingPendingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.STORAGE_NOTHING_PENDING;
}

export class StoragePolicyChangedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.STORAGE_POLICY_CHANGED;
}
