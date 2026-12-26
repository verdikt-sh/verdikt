import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class RepoNotARepositoryException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.REPO_NOT_A_REPOSITORY;
}

export class BranchGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.REPO_BRANCH_GONE;
}

export class RepoGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.REPO_GONE;
}
