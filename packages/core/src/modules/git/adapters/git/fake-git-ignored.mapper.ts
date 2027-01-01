import {
  type FakeRepository,
  repositoryIn,
} from "@repo/core/modules/git/adapters/git/fake-git-repository.mapper";
import type {
  GitIgnoredPort,
  GitPathsInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";

type Repositories = ReadonlyMap<string, FakeRepository>;

export class FakeGitIgnored implements GitIgnoredPort {
  private readonly ignored = new Map<string, ReadonlySet<string>>();

  public constructor(private readonly repositories: Repositories) {}

  public ignore(root: string, paths: readonly string[]): void {
    this.ignored.set(root, new Set(paths));
  }

  public in(root: string): Set<string> {
    return new Set(this.ignored.get(root));
  }

  public list({ root }: GitRepositoryInput): Promise<string[] | null> {
    return Promise.resolve(this.isKnown(root) ? [...this.in(root)] : null);
  }

  public seen({ root }: GitRepositoryInput): Promise<string[] | null> {
    return Promise.resolve(this.isKnown(root) ? [] : null);
  }

  public async among({
    paths,
    ...repo
  }: GitPathsInput): Promise<Set<string> | null> {
    const ignored = await this.list(repo);
    return (
      ignored &&
      new Set(
        paths.filter((path) =>
          ignored.some((held) => held === path || path.startsWith(`${held}/`)),
        ),
      )
    );
  }

  private isKnown(root: string): boolean {
    return repositoryIn(this.repositories, root) !== null;
  }
}
