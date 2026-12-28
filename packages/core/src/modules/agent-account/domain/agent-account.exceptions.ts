import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class AgentAccountNotFoundException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_NOT_FOUND;
}

export class AgentAccountNotOfferedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_NOT_OFFERED;
}

export class AgentAccountOwnException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_OWN;
}

export class AgentAccountPlaysFlowStepException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_PLAYS_FLOW_STEP;
}

export class AgentAccountSignInNotRunningException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_SIGN_IN_NOT_RUNNING;
}

export class AgentAccountSignOutFailedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_ACCOUNT_SIGN_OUT_FAILED;
}
