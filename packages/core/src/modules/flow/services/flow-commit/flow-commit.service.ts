import { Injectable } from "@nestjs/common";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { Place } from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";

export interface PlacedFlows {
  place: Pick<Place, "level" | "repoPath">;
  flows: readonly Flow[];
  base: RepoBase | null;
}

export interface CommittedFileInput {
  root: string;
  base: RepoBase | null;
  path: string;
}

@Injectable()
export class FlowCommitService {
  public constructor(private readonly repos: RepoService) {}

  public async deletableIn({
    place,
    flows,
    base,
  }: PlacedFlows): Promise<ReadonlySet<string>> {
    if (place.level === "organisation") {
      return new Set();
    }
    const uncommitted =
      place.repoPath === null || base === null
        ? flows
        : flows.filter((flow) => flow.draft);
    const committed =
      place.repoPath === null || uncommitted.length === 0
        ? new Set<string>()
        : await this.repos.committedFiles({
            root: place.repoPath,
            folder: FLOWS_FOLDER,
          });
    if (committed === null) {
      return new Set();
    }
    return new Set(
      uncommitted
        .filter((flow) => !committed.has(flow.file))
        .map((flow) => flow.ref.name),
    );
  }

  public async isCommitted({
    root,
    base,
    path,
  }: CommittedFileInput): Promise<boolean> {
    const [inHead, atBase] = await Promise.all([
      this.repos.committedFiles({ root, folder: path }),
      base === null
        ? []
        : this.repos.baseFiles({
            root,
            folder: path,
            commit: base.commit,
            keep: () => true,
            maxBytes: 0,
          }),
    ]);
    return (
      inHead === null || atBase === null || inHead.size > 0 || atBase.length > 0
    );
  }
}
