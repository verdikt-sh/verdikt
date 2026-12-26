import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  Flow,
  FlowProblem,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import type { NotReadyInResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { FlowsRead } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import type { Place } from "@repo/core/modules/flow/services/flow-place/flow-place.service";

export interface PlaceRead {
  place: Place;
  read: Pick<FlowsRead, "flows" | "byRepo">;
}

export interface JudgedFlow {
  flow: Flow;
  notReadyIn: NotReadyInResponseDto[];
}

interface RepoProblem {
  repo: string;
  repoPath: string;
  problem: FlowProblem;
}

@Injectable()
export class FlowReadinessService {
  public constructor(
    private readonly resolution: FlowResolutionDomainService,
    private readonly subFlows: SubFlowDomainService,
  ) {}

  public checked(flows: Flow[], offered: readonly Flow[] = flows): Flow[] {
    return flows.map((flow) => ({
      ...flow,
      problem: this.problemOf(flow, offered),
    }));
  }

  public judged(
    { place, read }: PlaceRead,
    reads: readonly PlaceRead[],
  ): JudgedFlow[] {
    return place.level === "personal"
      ? this.inEachRepo(read, reads)
      : this.checked(read.flows, this.offeredAmong(place, reads)).map(
          (flow) => ({ flow, notReadyIn: [] }),
        );
  }

  public offeredAmong(place: Place, reads: readonly PlaceRead[]): Flow[] {
    return this.resolution.offered(
      reads
        .filter(
          (candidate) =>
            place.repoPath === null ||
            candidate.place.repoPath === null ||
            candidate.place.repoPath === place.repoPath,
        )
        .map(({ read }) => read.flows),
    );
  }

  private inEachRepo(
    { flows, byRepo }: PlaceRead["read"],
    beside: readonly PlaceRead[],
  ): JudgedFlow[] {
    const repos = byRepo.map((repo) => ({
      label: repo.label,
      repoPath: repo.repoPath,
      flows: new Map(repo.flows.map((flow) => [flow.ref.name, flow])),
      offered: this.resolution.offered([
        ...beside
          .filter(({ place }) => place.repoPath === repo.repoPath)
          .map(({ read }) => read.flows),
        repo.flows,
      ]),
    }));
    if (repos.length === 0) {
      const offered = this.resolution.offered(
        beside.map(({ read }) => read.flows),
      );
      return this.checked(flows, offered).map((flow) => ({
        flow,
        notReadyIn: [],
      }));
    }
    return flows.map((flow) => {
      const lacking = repos.flatMap(({ label, repoPath, offered, ...repo }) => {
        const problem = this.problemOf(
          repo.flows.get(flow.ref.name) ?? flow,
          offered,
        );
        return problem === null ? [] : [{ repo: label, repoPath, problem }];
      });
      return this.judgedAmong(flow, { lacking, repoCount: repos.length });
    });
  }

  private judgedAmong(
    flow: Flow,
    {
      lacking,
      repoCount,
    }: { lacking: readonly RepoProblem[]; repoCount: number },
  ): JudgedFlow {
    const [first] = lacking;
    if (first !== undefined && lacking.length === repoCount) {
      return {
        flow: { ...flow, problem: flow.problem ?? first.problem },
        notReadyIn: [],
      };
    }
    return {
      flow: { ...flow, problem: null },
      notReadyIn: lacking.map(({ repo, repoPath, problem }) => ({
        repo,
        repoPath,
        problem: new FlowProblemVO(problem).summary(),
      })),
    };
  }

  private problemOf(flow: Flow, offered: readonly Flow[]): FlowProblem | null {
    return flow.problem ?? this.subFlows.problemOf({ flow, offered });
  }
}
