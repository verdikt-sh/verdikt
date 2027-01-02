import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  SERVER_ERROR_CODES,
  storagePolicyErrors,
  storageUndoErrors,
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

export class StorageNothingPendingException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.STORAGE_NOTHING_PENDING;

  public constructor() {
    super(
      storageUndoErrors[SERVER_ERROR_CODES.STORAGE_NOTHING_PENDING].message,
    );
  }
}

export class StorageStopRefusedException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.STORAGE_STOP_REFUSED;

  public constructor() {
    super(storagePolicyErrors[SERVER_ERROR_CODES.STORAGE_STOP_REFUSED].message);
  }
}
