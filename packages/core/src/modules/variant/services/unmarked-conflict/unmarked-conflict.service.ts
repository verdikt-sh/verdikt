import { Injectable } from "@nestjs/common";
import type {
  LaneConflict,
  LaneMergeOutcome,
  MergedSide,
  UnmarkedConflict,
} from "@repo/core/modules/flow/domain/flow-run/flow-merge-requested.event";
import {
  type GitConflictFile,
  type GitMerge,
  GitService,
} from "@repo/core/modules/git/git.service";
import { ConflictMarkerDomainService } from "@repo/core/modules/variant/domain/services/conflict-marker/conflict-marker.domain-service";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantWorkService } from "@repo/core/modules/variant/services/variant-work/variant-work.service";

export interface ConflictMerge {
  step: VariantStepPlace;
  merge: Extract<GitMerge, { kind: "conflict" }>;
  written: string;
  start: string;
  mergeStart: string | null;
  before: string;
  theirs: string;
  checked: readonly LaneMergeOutcome[];
}

export interface KnownVersions {
  now: string;
  noted: string | null;
  before: string;
  theirs: string | null;
}

interface Between {
  from: string;
  to: string;
}

interface MergedChanges {
  side: MergedSide;
  paths: ReadonlySet<string>;
  since: ReadonlySet<string>;
}

const CONFLICT_FILE_MAX_BYTES = 16 * 1024 * 1024;

const NOTHING_CHOSEN = { edited: false, chosen: null } as const;

@Injectable()
export class UnmarkedConflictService {
  public constructor(
    private readonly git: GitService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    private readonly markers: ConflictMarkerDomainService,
  ) {}

  public async conflictOf(input: ConflictMerge): Promise<LaneConflict> {
    const { files, paths } = input.merge;
    const marked: string[] = [];
    const simple: GitConflictFile[] = [];
    const tangled: GitConflictFile[] = [];
    let hunks = 0;
    for (const file of files) {
      const found = await this.hunksGitWrote(input, file);
      if (found > 0) {
        hunks += found;
        marked.push(file.path);
      }
      if (file.kind === "tangled") {
        tangled.push(file);
      } else if (found === 0) {
        const isPlain = await this.isUnderOneName(input, file);
        (isPlain ? simple : tangled).push(file);
      }
    }
    const isInTangled = ({ path }: GitConflictFile): boolean =>
      tangled.some(({ name }) => path.startsWith(`${name}/`));
    const unmarked = [
      ...(await this.simpleOf(
        input,
        simple.filter((file) => !isInTangled(file)),
      )),
      ...this.tangledOf([...tangled, ...simple.filter(isInTangled)]),
    ];
    return { paths, hunks, marked, unmarked };
  }

  public async hunksLeft(
    root: string,
    { commit, conflict }: { commit: string; conflict: LaneConflict },
  ): Promise<number> {
    let hunks = 0;
    for (const path of conflict.marked) {
      hunks += (await this.hunksAt(root, { commit, path })) ?? 1;
    }
    return hunks;
  }

  public async withEdits(
    root: string,
    {
      unmarked,
      ...known
    }: { unmarked: readonly UnmarkedConflict[] } & KnownVersions,
  ): Promise<UnmarkedConflict[]> {
    const differing = await this.differingFrom(root, known);
    return unmarked.map((conflict) => ({
      ...conflict,
      edited:
        conflict.edited ||
        (conflict.chosen === null &&
          conflict.versions !== null &&
          differing.every((paths) => paths.has(conflict.path))),
    }));
  }

  private async differingFrom(
    root: string,
    { now, noted, before, theirs }: KnownVersions,
  ): Promise<Set<string>[]> {
    const differing: Set<string>[] = [];
    for (const known of [noted, before, theirs]) {
      if (known !== null) {
        differing.push(await this.pathsBetween(root, { from: now, to: known }));
      }
    }
    return differing;
  }

  private async hunksGitWrote(
    { step, written }: ConflictMerge,
    { kind, path }: GitConflictFile,
  ): Promise<number> {
    if (kind === "binary" || kind === "deleted") {
      return 0;
    }
    const hunks = await this.hunksAt(step.worktree, { commit: written, path });
    return hunks ?? 0;
  }

  private async hunksAt(
    root: string,
    { commit, path }: { commit: string; path: string },
  ): Promise<number | null> {
    const blob = await this.git.treeFile({
      root,
      commit,
      path,
      maxBytes: CONFLICT_FILE_MAX_BYTES,
    });
    if (blob === null) {
      return 0;
    }
    const isUnread =
      blob.mode === "unread" || (blob.mode === "file" && blob.bytes === null);
    return isUnread ? null : this.markers.hunksIn(blob.bytes);
  }

  private async isUnderOneName(
    { step, before, theirs }: ConflictMerge,
    { path, ...held }: GitConflictFile,
  ): Promise<boolean> {
    const at = { root: step.worktree, path, maxBytes: 0 };
    const mine = await this.git.treeFile({ ...at, commit: before });
    const lane = await this.git.treeFile({ ...at, commit: theirs });
    return (mine !== null) === held.ours && (lane !== null) === held.theirs;
  }

  private tangledOf(files: readonly GitConflictFile[]): UnmarkedConflict[] {
    const [first] = files;
    return first === undefined
      ? []
      : [
          {
            path: first.path,
            paths: files.map(({ path }) => path),
            names: [...new Set(files.map(({ name }) => name))],
            versions: null,
            from: null,
            ...NOTHING_CHOSEN,
          },
        ];
  }

  private async simpleOf(
    input: ConflictMerge,
    files: readonly GitConflictFile[],
  ): Promise<UnmarkedConflict[]> {
    const merged = files.length === 0 ? [] : await this.mergedChanges(input);
    return files.map(({ path, name, ours, theirs }) => ({
      path,
      paths: [path],
      names: [name],
      versions: {
        before: ours ? "changed" : "deleted",
        lane: theirs ? "changed" : "deleted",
      },
      from: this.sideOf(path, merged),
      ...NOTHING_CHOSEN,
    }));
  }

  private sideOf(
    path: string,
    merged: readonly MergedChanges[],
  ): MergedSide | null {
    const [only, ...others] = merged.filter(({ paths }) => paths.has(path));
    return only === undefined || others.length > 0 || only.since.has(path)
      ? null
      : only.side;
  }

  private async mergedChanges({
    step,
    start,
    mergeStart,
    before,
    checked,
  }: ConflictMerge): Promise<MergedChanges[]> {
    if (mergeStart === null) {
      return [];
    }
    const root = step.worktree;
    const sources: { side: MergedSide; commit: string }[] = [
      { side: { kind: "task" }, commit: mergeStart },
    ];
    for (const { lane, outcome } of checked) {
      const revision = this.places.refOf(step, lane);
      const commit =
        outcome === "merged"
          ? await this.git.commitOf({ root, revision })
          : null;
      if (commit !== null) {
        sources.push({ side: { kind: "lane", lane }, commit });
      }
    }
    const changes: MergedChanges[] = [];
    for (const { side, commit } of sources) {
      changes.push({
        side,
        paths: await this.pathsBetween(root, { from: start, to: commit }),
        since: await this.pathsBetween(root, { from: commit, to: before }),
      });
    }
    return changes;
  }

  private async pathsBetween(
    root: string,
    commits: Between,
  ): Promise<Set<string>> {
    const changes = await this.work.changes(root, commits);
    return new Set(changes.map(({ path }) => path));
  }
}
