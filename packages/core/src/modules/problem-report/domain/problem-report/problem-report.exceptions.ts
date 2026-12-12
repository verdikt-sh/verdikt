import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class ProblemReportNotSentException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROBLEM_REPORT_NOT_SENT;
}

export class GhNotSignedInException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROBLEM_REPORT_GH_NOT_SIGNED_IN;
}

export class IssueSearchFailedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROBLEM_REPORT_SEARCH_FAILED;
}
