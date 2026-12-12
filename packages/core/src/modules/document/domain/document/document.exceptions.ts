import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class DocumentNotDeletableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_NOT_DELETABLE;
}

export class DocumentTooLargeToShowException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_TOO_LARGE_TO_SHOW;
}

export class DocumentNotDrawnException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_NOT_DRAWN;
}

export class TaskFolderReadOnlyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_TASK_FOLDER_READ_ONLY;
}
