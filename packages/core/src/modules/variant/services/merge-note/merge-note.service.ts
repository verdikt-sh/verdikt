import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";

export interface MergeAt {
  step: VariantStepPlace;
  seq: number;
}

export interface MergeOver extends MergeAt {
  runId: string;
  lanes: readonly string[];
}

@Injectable()
export class MergeNoteService {
  private readonly logger: LoggerPort;
  private readonly queue = new KeyedQueue();

  public constructor(
    private readonly git: GitService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    return this.queue.run(runId, work);
  }

  public of({ step, seq }: MergeAt): Promise<string | null> {
    return this.git.commitOf({
      root: step.worktree,
      revision: this.places.wroteRef(step, seq),
    });
  }

  public async note(
    { step, seq }: MergeAt,
    { from, to }: { from: string; to: string },
  ): Promise<void> {
    const root = step.worktree;
    const writes = await this.pathsBetween(root, { from, to });
    const noted = await this.of({ step, seq });
    const before = noted === null ? from : await this.parentOf(root, noted);
    const known =
      noted === null
        ? []
        : await this.pathsBetween(root, { from: before, to: noted });
    const start = await this.taken(root, {
      onto: before,
      from,
      paths: writes.filter((path) => !known.includes(path)),
    });
    const commit = await this.taken(root, {
      onto: start,
      from: to,
      paths: [...new Set([...known, ...writes])],
    });
    await this.work.reffed(root, {
      ref: this.places.wroteRef(step, seq),
      commit,
    });
  }

  public async noteChoice(
    { step, seq }: MergeAt,
    { from, to, noted }: { from: string; to: string; noted: string | null },
  ): Promise<void> {
    if (noted === null) {
      return this.note({ step, seq }, { from, to });
    }
    const root = step.worktree;
    const chosen = await this.pathsBetween(root, { from, to });
    const wrote = await this.pathsBetween(root, {
      from: await this.parentOf(root, noted),
      to: noted,
    });
    const files = await this.taken(root, {
      onto: to,
      from: noted,
      paths: wrote.filter((path) => !chosen.includes(path)),
    });
    return this.note({ step, seq }, { from, to: files });
  }

  public async notedAgain(
    { step, seq }: MergeAt,
    noted: string,
  ): Promise<void> {
    await this.work.reffed(step.worktree, {
      ref: this.places.wroteRef(step, seq),
      commit: noted,
    });
  }

  public async asWritten(
    { step, seq }: MergeAt,
    paths: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const root = step.worktree;
    const noted = await this.of({ step, seq });
    const now =
      noted === null
        ? null
        : await this.git.snapshot({
            root,
            parent: noted,
            message: "Verdikt lane merge: the files as they are",
            fromIndex: true,
          });
    if (noted === null || now === null) {
      return new Set();
    }
    const changed = await this.pathsBetween(root, { from: noted, to: now });
    return new Set(paths.filter((path) => !changed.includes(path)));
  }

  public async dropped({ step, seq, runId, lanes }: MergeOver): Promise<void> {
    for (const ref of this.places.mergeRefs(step, { seq, lanes })) {
      if (!(await this.git.deleteRefs({ root: step.worktree, prefix: ref }))) {
        this.logger.warn("the start of a merge stayed", { runId, ref });
      }
    }
  }

  private async pathsBetween(
    root: string,
    commits: { from: string; to: string },
  ): Promise<string[]> {
    return (await this.work.changes(root, commits)).map(({ path }) => path);
  }

  private async parentOf(root: string, commit: string): Promise<string> {
    return (
      (await this.git.commitOf({ root, revision: `${commit}^` })) ??
      VariantWorkFailed.because("Git could not read the files before a merge.")
    );
  }

  private async taken(
    root: string,
    { onto, from, paths }: { onto: string; from: string; paths: string[] },
  ): Promise<string> {
    const tree = await this.git.takePaths({ root, tree: onto, from, paths });
    const commit =
      tree === null
        ? null
        : await this.git.commitTree({
            root,
            tree,
            parent: onto,
            message: "Verdikt lane merge: the files it writes",
          });
    return (
      commit ??
      VariantWorkFailed.because("Git could not note the files a merge writes.")
    );
  }
}
