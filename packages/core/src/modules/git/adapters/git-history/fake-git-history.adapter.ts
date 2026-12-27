import type {
  GitFileCommit,
  GitFileHistoryInput,
  GitHistoryPort,
} from "@repo/core/modules/git/adapters/git-history/git-history.port";

interface FakeFileCommit extends GitFileCommit {
  root: string;
  path: string;
}

export class FakeGitHistoryAdapter implements GitHistoryPort {
  public readonly asked: string[] = [];
  private readonly commits = new Map<string, GitFileCommit>();

  public commit({ root, path, author, at }: FakeFileCommit): void {
    this.commits.set(`${root}/${path}`, { author, at });
  }

  public lastCommitOf({
    root,
    path,
  }: GitFileHistoryInput): Promise<GitFileCommit | null> {
    this.asked.push(`${root}/${path}`);
    return Promise.resolve(this.commits.get(`${root}/${path}`) ?? null);
  }
}
