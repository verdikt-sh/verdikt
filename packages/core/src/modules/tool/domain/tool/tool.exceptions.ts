import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class ToolNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_NOT_FOUND;
}

export class ToolInLinkedFolderException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_IN_LINKED_FOLDER;
}

export class ToolNotDeletedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_NOT_DELETED;
}
