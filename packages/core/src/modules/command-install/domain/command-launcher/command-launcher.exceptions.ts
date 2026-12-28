import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class CommandLauncherInTheWayException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.COMMAND_INSTALL_IN_THE_WAY;

  public constructor(file: string) {
    super(`Another program is at ${file}, and Verdikt leaves it as it is.`);
  }
}

export class CommandLauncherNotWrittenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.COMMAND_INSTALL_NOT_WRITTEN;

  public constructor(file: string) {
    super(`This account cannot change ${file}.`);
  }
}

export class CommandLauncherUnavailableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.COMMAND_INSTALL_UNAVAILABLE;

  public constructor() {
    super("This copy of Verdikt comes without its command.");
  }
}
