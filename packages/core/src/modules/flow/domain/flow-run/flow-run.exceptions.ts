import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class FlowRunStaleException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_RUN_STALE;
}

export class FlowStepEndedWellException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_STEP_ENDED_WELL;
}

export class FlowStepInConflictException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_STEP_IN_CONFLICT;
}

export class FlowChildRunOverException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_CHILD_RUN_OVER;
}

export class FlowWorktreeNotBackException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.FLOW_WORKTREE_NOT_BACK;
}
