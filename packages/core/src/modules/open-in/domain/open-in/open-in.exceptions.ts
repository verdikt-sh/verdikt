import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class OpenInWorktreeNotReadyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.OPEN_IN_WORKTREE_NOT_READY;
}

export class OpenInFolderMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.OPEN_IN_FOLDER_MISSING;
}

export class OpenInAppMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.OPEN_IN_APP_MISSING;
}

export class OpenInCommandFailedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.OPEN_IN_COMMAND_FAILED;
}

export class OpenInProgramRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.OPEN_IN_PROGRAM_REFUSED;
}
