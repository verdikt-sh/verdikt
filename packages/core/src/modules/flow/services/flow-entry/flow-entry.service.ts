import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  Flow,
  FlowRef,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { stepLabelOf } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import type {
  FlowProblemDetailResponseDto,
  LocalChangesResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type {
  FlowChainLinkResponseDto,
  FlowEntryResponseDto,
} from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";

const ORGANISATION_ID_PREFIX = "organisation::";

type OnThisComputer = Pick<FlowEntryResponseDto, "local" | "deletedLocally">;

interface FlowsOnThisComputer {
  flows: readonly Flow[];
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
}

const NOT_COMPARED: OnThisComputer = { local: null, deletedLocally: false };

function linkOf(step: Step): FlowChainLinkResponseDto {
  if (step.kind === "script") {
    return { label: basename(step.path), path: step.path };
  }
  const label = step.kind === "flow" ? step.flow : stepLabelOf(step);
  return { label, path: null };
}

@Injectable()
export class FlowEntryService {
  public constructor(
    private readonly asks: LaunchAskDomainService,
    private readonly details: FlowDetailService,
  ) {}

  public idOf({ level, repoPath, name }: FlowRef): string {
    return `${level}:${repoPath ?? ""}:${name}`;
  }

  public problemDetailOf({
    file,
    problem,
  }: Flow): FlowProblemDetailResponseDto | null {
    if (problem === null) {
      return null;
    }
    const shown = new FlowProblemVO(problem);
    return shown.isOfFile()
      ? {
          reason: shown.fullReason(),
          files: shown.filesOr(file),
          place: problem.place,
        }
      : null;
  }

  public localCopyOf(
    flow: Flow,
    local: CheckedOutLocalFlow | null,
  ): FlowEntryResponseDto["local"] {
    return local === null
      ? null
      : {
          files: local.files.length,
          only: flow.draft,
          outdated: local.outdated,
          branch: local.branch,
        };
  }

  public entryOf(
    { ref, file, definition, problem }: Flow,
    { local, deletedLocally }: OnThisComputer,
  ): FlowEntryResponseDto {
    const ofFile = problem !== null && new FlowProblemVO(problem).isOfFile();
    const steps = ofFile ? [] : (definition?.steps ?? []);
    const inputs = ofFile ? [] : (definition?.inputs ?? []);
    return {
      id: this.idOf(ref),
      token: `/${ref.name}`,
      name: ref.name,
      description: definition?.description ?? null,
      level: ref.level,
      repoPath: ref.repoPath,
      stepCount: steps.length,
      inputCount: inputs.length,
      chain: steps.map(linkOf),
      extension: new FlowFileNameVO({ file }).extension() ?? ".yaml",
      launchAsk: this.asks.askOf({ inputs, steps }),
      inputs: this.details.inputsOf(inputs, steps),
      onCheckout: definition?.onCheckout === true,
      launchable: problem === null,
      problem: problem === null ? null : new FlowProblemVO(problem).summary(),
      local,
      deletedLocally,
    };
  }

  public refOf(id: string): FlowRef | null {
    if (id.startsWith(ORGANISATION_ID_PREFIX)) {
      return {
        level: "organisation",
        repoPath: null,
        name: id.slice(ORGANISATION_ID_PREFIX.length),
      };
    }
    const first = id.indexOf(":");
    const last = id.lastIndexOf(":");
    const level = id.slice(0, first);
    if (first === last || (level !== "project" && level !== "personal")) {
      return null;
    }
    const repoPath = id.slice(first + 1, last);
    return {
      level,
      repoPath: level === "personal" || repoPath === "" ? null : repoPath,
      name: id.slice(last + 1),
    };
  }

  public entriesOf({
    flows,
    ...read
  }: FlowsOnThisComputer): FlowEntryResponseDto[] {
    return flows.map((flow) =>
      this.entryOf(flow, this.onThisComputer(flow, read)),
    );
  }

  public onThisComputer(
    flow: Flow,
    { locals, deleted }: Omit<FlowsOnThisComputer, "flows">,
  ): OnThisComputer {
    return {
      local: this.localCopyOf(flow, locals.get(flow.ref.name) ?? null),
      deletedLocally: deleted.has(flow.ref.name),
    };
  }

  public localCheckOf(
    flow: Flow,
  ): Pick<LocalChangesResponseDto, "stepCount" | "problem" | "problemDetail"> {
    const { stepCount, problem } = this.entryOf(flow, NOT_COMPARED);
    return { stepCount, problem, problemDetail: this.problemDetailOf(flow) };
  }
}
