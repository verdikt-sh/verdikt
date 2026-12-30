import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class SessionOffException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_OFF;
}

export class SessionAlreadyRunningException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_ALREADY_RUNNING;
}

export class SessionWaitingForInputException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_WAITING_FOR_INPUT;
}

export class SessionNotReadyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_NOT_READY;
}

export class SessionConversationNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_CONVERSATION_NOT_FOUND;
}

export class SessionConversationOutdatedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_CONVERSATION_OUTDATED;
}

export class SessionConversationUnreachableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_CONVERSATION_UNREACHABLE;
}

export class SessionLockNotReadyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_LOCK_NOT_READY;
}

export class SessionTaskArchivedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_TASK_ARCHIVED;
}

export class SessionTaskPutDownException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_TASK_PUT_DOWN;
}

export class SessionMemberTaskGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_MEMBER_TASK_GONE;
}

export class SessionCannotResumeException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_CANNOT_RESUME;
}

export class SessionSkillFileMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SESSION_SKILL_FILE_MISSING;
}
