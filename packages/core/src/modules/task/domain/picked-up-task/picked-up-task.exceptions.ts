import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class PickedUpWorktreeNotReadyException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.TASK_PICKED_UP_WORKTREE_NOT_READY;
}
