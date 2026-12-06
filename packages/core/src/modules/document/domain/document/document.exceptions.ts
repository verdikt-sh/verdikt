import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class DocumentNotDeletableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_NOT_DELETABLE;
}

export class TaskFolderReadOnlyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DOCUMENT_TASK_FOLDER_READ_ONLY;
}
