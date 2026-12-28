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

export class ToolNameRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_NAME_REFUSED;
}

export class ToolNameTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_NAME_TAKEN;
}

export class ToolNotCreatedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_NOT_CREATED;
}

export class ToolFolderOutsideException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_FOLDER_OUTSIDE;
}

export class ToolFileNotOpenedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_FILE_NOT_OPENED;
}

export class ToolCallNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_CALL_NOT_FOUND;
}

export class ToolTrustNeedsPersonException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TOOL_TRUST_NEEDS_PERSON;
}
