import type {
  GitFileCommit,
  GitFileHistoryInput,
  GitHistoryPort,
} from "@repo/core/modules/git/adapters/git-history/git-history.port";

interface FakeCommitInput extends GitFileCommit {
  root: string;
  path: string;
  commit?: string;
}

export class FakeGitHistoryAdapter implements GitHistoryPort {
  public readonly asked: string[] = [];
  private readonly commits = new Map<string, GitFileCommit>();

  public commit({
    root,
    path,
    author,
    at,
    commit = "HEAD",
  }: FakeCommitInput): void {
    this.commits.set(`${commit}:${root}/${path}`, { author, at });
  }

  public lastCommitOf({
    root,
    path,
    commit,
  }: GitFileHistoryInput): Promise<GitFileCommit | null> {
    this.asked.push(`${root}/${path}`);
    return Promise.resolve(
      this.commits.get(`${commit}:${root}/${path}`) ?? null,
    );
  }
}
