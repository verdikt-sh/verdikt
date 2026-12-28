import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class TaskOffException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TASK_OFF;
}

export class TaskNotPersonalException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TASK_NOT_PERSONAL;
}

export class TaskFolderMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TASK_FOLDER_MISSING;
}

export class OrganisationNotConnectedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TASK_ORGANISATION_NOT_CONNECTED;
}

export class TaskLabelRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.LABEL_REFUSED;
}
