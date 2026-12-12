import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  documentReadErrors,
  documentUploadErrors,
  SERVER_ERROR_CODES,
} from "@repo/server-contract/errors";

export class DocumentHashMismatchException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.DOCUMENTS_HASH_MISMATCH;

  public constructor() {
    super(
      documentUploadErrors[SERVER_ERROR_CODES.DOCUMENTS_HASH_MISMATCH].message,
    );
  }
}

export class DocumentNotTextException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.DOCUMENTS_NOT_TEXT;

  public constructor() {
    super(documentUploadErrors[SERVER_ERROR_CODES.DOCUMENTS_NOT_TEXT].message);
  }
}

export class DocumentNotFoundException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.DOCUMENTS_NOT_FOUND;

  public constructor() {
    super(documentReadErrors[SERVER_ERROR_CODES.DOCUMENTS_NOT_FOUND].message);
  }
}

export class DocumentKindNotKeptException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.DOCUMENTS_KIND_NOT_KEPT;

  public constructor() {
    super(
      documentUploadErrors[SERVER_ERROR_CODES.DOCUMENTS_KIND_NOT_KEPT].message,
    );
  }
}

export class DocumentTooLargeException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.DOCUMENTS_TOO_LARGE;

  public constructor() {
    super(documentUploadErrors[SERVER_ERROR_CODES.DOCUMENTS_TOO_LARGE].message);
  }
}
