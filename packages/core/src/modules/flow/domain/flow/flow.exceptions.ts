import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class FlowNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NOT_FOUND;
}

export class FlowScriptsNotTrustedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_NOT_TRUSTED;
}

export class FlowScriptGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_SCRIPT_GONE;

  public override readonly isMetadataPublic = true;
}

export class FlowScriptUnreadableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_SCRIPT_UNREADABLE;

  public override readonly isMetadataPublic = true;
}

export class FlowAgentsMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_AGENT_MISSING;
}

export class FlowCommandsMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_MISSING;
}

export class FlowSecretsUnavailableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_SECRETS;
}

export class FlowSignInMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_SIGN_IN;
}

export class FlowInputsRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_REFUSED;
}

export class FlowNeedsOwnTaskException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_START_NEEDS_OWN_TASK;
}

export class FlowLocalNotDiscardedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_LOCAL_NOT_DISCARDED;
}

export class FlowNotDeletedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NOT_DELETED;
}

export class FlowFileNotDeletedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_FILE_NOT_DELETED;
}

export class FlowFolderNotMadeException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_FOLDER_NOT_MADE;
}

export class FlowValueRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_VALUE_REFUSED;
}

export class FlowNameRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NAME_REFUSED;
}

export class FlowNameTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_NAME_TAKEN;
}

export class FlowRunUnreadableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_RUN_UNREADABLE;
}
