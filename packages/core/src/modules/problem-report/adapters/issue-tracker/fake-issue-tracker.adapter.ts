import type { IssueTrackerPort } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import {
  GhNotSignedInException,
  IssueSearchFailedException,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.exceptions";
import type {
  CreatedIssue,
  IssueCandidate,
  IssueSearch,
  NewIssue,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";

export class FakeIssueTrackerAdapter implements IssueTrackerPort {
  public readonly created: NewIssue[] = [];

  public readonly searched: IssueSearch[] = [];
  public candidates: readonly IssueCandidate[] = [];
  public searchFails = false;

  public constructor(private readonly isSignedIn = true) {}

  public signedIn(): Promise<boolean> {
    return Promise.resolve(this.isSignedIn);
  }

  public search(search: IssueSearch): Promise<readonly IssueCandidate[]> {
    if (!this.isSignedIn || this.searchFails) {
      return Promise.reject(new IssueSearchFailedException("no answer"));
    }
    this.searched.push(search);
    return Promise.resolve(
      this.candidates.filter(({ among }) => among === search.among),
    );
  }

  public create(issue: NewIssue): Promise<CreatedIssue> {
    if (!this.isSignedIn) {
      return Promise.reject(new GhNotSignedInException("no account"));
    }
    this.created.push(issue);
    const number = this.created.length;
    return Promise.resolve({
      number,
      url: `https://github.com/verdikt-sh/verdikt/issues/${number}`,
    });
  }
}
