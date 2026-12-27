import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  NewFlowLevel,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchAsk } from "@repo/core/modules/flow/domain/flow/launch-ask.types";
import {
  FlowInputDomainService,
  type InputFault,
} from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import {
  type LaunchableFlows,
  LaunchableFlowsService,
} from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";

export interface NamedFlowPlace {
  repoId: string;
  startRef: string | null;
}

export interface NamedFlowAsk {
  level: NewFlowLevel;
  name: string;
  inputs: Readonly<Record<string, string>>;
}

export type NamedFlow =
  | { kind: "missing" }
  | { kind: "broken"; problem: string }
  | {
      kind: "found";
      onCheckout: boolean;
      inputs: readonly FlowInput[];
      faults: InputFault[];
      asksAt: number | null;
      launchAsk: LaunchAsk;
    };

@Injectable()
export class NamedFlowService {
  public constructor(
    private readonly launchables: LaunchableFlowsService,
    private readonly bindings: FlowInputDomainService,
    private readonly asks: LaunchAskDomainService,
  ) {}

  public async of(
    place: NamedFlowPlace,
    asks: readonly NamedFlowAsk[],
  ): Promise<NamedFlow[]> {
    if (asks.length === 0) {
      return [];
    }
    const listed = await this.launchables.of({
      ...place,
      from: "base",
      taskId: null,
    });
    return asks.map((ask) => this.namedIn(listed, ask));
  }

  private namedIn(
    { flows }: LaunchableFlows,
    { level, name, inputs }: NamedFlowAsk,
  ): NamedFlow {
    const flow = flows.find(({ ref }) => ref.name === name) ?? null;
    if (flow === null || flow.ref.level !== level) {
      return { kind: "missing" };
    }
    const { definition, problem } = flow;
    if (definition === null || problem !== null) {
      return { kind: "broken", problem: problem?.reason ?? "" };
    }
    return {
      kind: "found",
      onCheckout: definition.onCheckout,
      inputs: definition.inputs,
      faults: this.bindings.faultsOf(definition.inputs, inputs),
      asksAt: this.asks.firstAskIn(definition),
      launchAsk: this.asks.askOf(definition),
    };
  }
}
