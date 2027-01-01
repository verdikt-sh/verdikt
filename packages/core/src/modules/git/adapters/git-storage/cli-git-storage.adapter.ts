import type {
  GitRefSize,
  GitRefSizesInput,
  GitStoragePort,
} from "@repo/core/modules/git/adapters/git-storage/git-storage.port";
import { sizesOfRefs } from "@repo/core/modules/git/adapters/git-storage/ref-sizes.mapper";
import {
  GitExecutableClient,
  type GitExecutableOptions,
} from "@repo/core/modules/git/adapters/git/git-executable.client";
import {
  lines,
  succeeded,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const TIMEOUT_MS = 120_000;

const MAX_BYTES = 64 * 1024 * 1024;

interface GitRead {
  args: string[];
  input: string | null;
}

export class CliGitStorageAdapter implements GitStoragePort {
  private readonly executable: GitExecutableClient;

  public constructor(options: GitExecutableOptions) {
    this.executable = new GitExecutableClient(options);
  }

  public async refSizes({
    git,
    root,
    prefix,
  }: GitRefSizesInput): Promise<GitRefSize[] | null> {
    const listed = await this.read(
      { git, root },
      {
        args: [
          "for-each-ref",
          "--format=%(objectname) %(committerdate:unix) %(refname)",
          prefix,
        ],
        input: null,
      },
    );
    if (listed === null) {
      return null;
    }
    const refs = lines(listed).map((line) => {
      const [commit = "", seconds = "", ref = ""] = line.split(" ");
      return { commit, ref, at: Number(seconds) * 1000 };
    });
    if (refs.length === 0) {
      return [];
    }
    const reached = await this.read(
      { git, root },
      {
        args: [
          "rev-list",
          "--objects",
          "--parents",
          "--topo-order",
          "--in-commit-order",
          `--glob=${prefix}`,
          "--not",
          "--branches",
          "--tags",
          "--remotes",
        ],
        input: null,
      },
    );
    if (reached === null) {
      return null;
    }
    const walked = lines(reached);
    const described = await this.read(
      { git, root },
      {
        args: [
          "cat-file",
          "--batch-check=%(objectname) %(objecttype) %(objectsize:disk)",
        ],
        input: walked.map((line) => line.split(" ", 1)[0]).join("\n"),
      },
    );
    return described === null
      ? null
      : sizesOfRefs(refs, { walked, described: lines(described) });
  }

  private async read(
    { git, root }: GitRepositoryInput,
    { args, input }: GitRead,
  ): Promise<RunOutput | null> {
    const ran = await this.executable.launched(
      this.executable.internal(
        { git, args, cwd: root },
        {
          timeoutMs: TIMEOUT_MS,
          maxBytes: MAX_BYTES,
          ...(input === null
            ? {}
            : { input: new TextEncoder().encode(`${input}\n`) }),
        },
      ),
    );
    if (ran === null || ran.timedOut || ran.truncated) {
      throw new Error(`git ${args[0] ?? ""} gave no whole answer in ${root}`);
    }
    return succeeded(ran) ? ran : null;
  }
}
