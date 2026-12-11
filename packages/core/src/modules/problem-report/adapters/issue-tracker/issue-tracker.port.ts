import type {
  CreatedIssue,
  IssueCandidate,
  IssueSearch,
  NewIssue,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";

export const ISSUE_TRACKER_PORT = Symbol("ISSUE_TRACKER_PORT");

export interface IssueTrackerPort {
  signedIn(): Promise<boolean>;
  search(search: IssueSearch): Promise<readonly IssueCandidate[]>;
  create(issue: NewIssue): Promise<CreatedIssue>;
}
