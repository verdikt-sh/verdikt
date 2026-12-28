import { Injectable } from "@nestjs/common";
import type {
  Flow,
  FlowSource,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import type {
  FlowDetailResponseDto,
  FlowSourceResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import type { Place } from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/mcp-server.service";
import type { RepoBase } from "@repo/core/modules/repo/repo.service";
import type { Skill } from "@repo/core/modules/skill/skill.service";
import type { OfferedTool } from "@repo/core/modules/tool/tool.service";

export interface ShownFlow {
  place: Place;
  flow: Flow;
  file: string;
  base: RepoBase | null;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
  skills: Skill[];
  servers: McpDeclarations;
  tools: OfferedTool[];
  offered: readonly Flow[];
}

export function flowSourceOf({
  place,
  flow,
  base,
}: Pick<ShownFlow, "place" | "flow" | "base">): FlowSource | null {
  if (place.level !== "project") {
    return null;
  }
  return base === null || flow.draft
    ? { kind: "working-tree" }
    : { kind: "base", ref: base.ref, commit: base.commit };
}

export function shownSourceOf(
  source: FlowSource | null,
): FlowSourceResponseDto | null {
  return source?.kind === "worktree" ? { kind: source.kind } : source;
}

@Injectable()
export class FlowDetailViewService {
  public constructor(
    private readonly details: FlowDetailService,
    private readonly entries: FlowEntryService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly overrides: ItemOverrideDomainService,
  ) {}

  public detailOf({
    skills,
    servers,
    tools,
    file,
    offered,
    ...found
  }: ShownFlow): Omit<
    FlowDetailResponseDto,
    "localChanges" | "deletable" | "notReadyIn"
  > {
    const { place, flow } = found;
    const known = new Set(skills.map((skill) => skill.name));
    const descriptions = new Map(
      skills.map((skill) => [skill.name, skill.description]),
    );
    const {
      chain: _chain,
      extension: _extension,
      inputCount: _inputCount,
      ...summary
    } = this.entries.entryOf(flow, this.entries.onThisComputer(flow, found));
    const definition = flow.definition;
    const steps = this.details.stepsOf({
      steps: definition?.steps ?? [],
      descriptions,
      problemOf: (step, index) =>
        flow.problem?.step === index
          ? flow.problem.reason
          : this.resolution.stepProblem({
              step,
              index,
              inputs: definition?.inputs ?? [],
              skills: known,
              servers,
              tools,
            }),
    });
    return {
      ...summary,
      source: shownSourceOf(flowSourceOf(found)),
      label: place.label,
      path: `${place.shown}${file}`,
      defaults: {
        model: definition?.model ?? null,
        effort: definition?.effort ?? null,
        permissions: definition?.permissions ?? null,
        trustTools: (definition?.trustTools ?? null) !== null,
      },
      inputs: this.details.inputsOf(
        definition?.inputs ?? [],
        definition?.steps ?? [],
      ),
      steps,
      agents: this.overrides.agentsDeclaredBy(flow, offered),
      modelsAsked: this.overrides.modelsAskedBy(flow, offered),
      problemDetail: this.entries.problemDetailOf(flow),
    };
  }
}
