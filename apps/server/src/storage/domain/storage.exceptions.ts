import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  SERVER_ERROR_CODES,
  storagePolicyErrors,
} from "@repo/server-contract/errors";

export class StorageConfirmationNeededException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.STORAGE_CONFIRMATION_NEEDED;

  public constructor() {
    super(
      storagePolicyErrors[SERVER_ERROR_CODES.STORAGE_CONFIRMATION_NEEDED]
        .message,
    );
  }
}

export class StoragePolicyChangedException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED;

  public constructor() {
    super(
      storagePolicyErrors[SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED].message,
    );
  }
}
