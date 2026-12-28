import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class AgentWithoutSessionsException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_WITHOUT_SESSIONS;
}

export class AgentWithoutCommandException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_WITHOUT_COMMAND;
}

export class AgentCannotLockException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_CANNOT_LOCK;
}

export class AgentCannotPlayStepException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_CANNOT_PLAY_STEP;

  public constructor(public readonly reason: string) {
    super(reason);
  }
}

export function stepRefusalOf(error: unknown): string | null {
  return error instanceof AgentCannotPlayStepException ? error.reason : null;
}

export class AgentSkillsUnreadException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_SKILLS_UNREAD;
}

export class AgentNotSetUpException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_NOT_SET_UP;
}
