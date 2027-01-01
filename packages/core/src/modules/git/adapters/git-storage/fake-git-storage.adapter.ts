import type {
  GitRefSize,
  GitRefSizesInput,
  GitStoragePort,
} from "@repo/core/modules/git/adapters/git-storage/git-storage.port";

export class FakeGitStorageAdapter implements GitStoragePort {
  public readonly refs = new Map<string, GitRefSize[]>();

  public refSizes({
    root,
    prefix,
  }: GitRefSizesInput): Promise<GitRefSize[] | null> {
    return Promise.resolve(
      (this.refs.get(root) ?? []).filter(({ ref }) => ref.startsWith(prefix)),
    );
  }
}
