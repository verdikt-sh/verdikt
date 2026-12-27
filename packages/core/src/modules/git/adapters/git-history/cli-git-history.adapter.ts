import type {
  GitFileCommit,
  GitFileHistoryInput,
  GitHistoryPort,
} from "@repo/core/modules/git/adapters/git-history/git-history.port";
import {
  GitExecutableClient,
  type GitExecutableOptions,
} from "@repo/core/modules/git/adapters/git/git-executable.client";
import {
  literalPath,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";

const HISTORY_TIMEOUT_MS = 2000;

export class CliGitHistoryAdapter implements GitHistoryPort {
  private readonly executable: GitExecutableClient;

  public constructor(options: GitExecutableOptions) {
    this.executable = new GitExecutableClient(options);
  }

  public async lastCommitOf({
    git,
    root,
    path,
    commit,
  }: GitFileHistoryInput): Promise<GitFileCommit | null> {
    const ran = await this.executable.launched(
      this.executable.internal(
        {
          git,
          args: [
            "log",
            "-1",
            "--no-show-signature",
            "--format=%aI %aN",
            commit,
            "--",
            literalPath(path),
          ],
          cwd: root,
        },
        { timeoutMs: HISTORY_TIMEOUT_MS },
      ),
    );
    const line = ran !== null && succeeded(ran) ? text(ran.output) : "";
    const space = line.indexOf(" ");
    return space === -1
      ? null
      : { author: line.slice(space + 1), at: new Date(line.slice(0, space)) };
  }
}
