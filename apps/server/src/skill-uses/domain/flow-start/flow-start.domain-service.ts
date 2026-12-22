import { Injectable } from "@nestjs/common";

import type {
  FlowStart,
  FlowUse,
} from "~/skill-uses/domain/flow-start/flow-start.types";

function flowInTask({ task, level, flow }: FlowUse): string {
  return JSON.stringify([task, level, flow]);
}

function lastStepOf({ steps, highestStep }: FlowUse): number {
  return steps === null ? highestStep : steps - 1;
}

function startedLastStep(use: FlowUse): boolean {
  return use.kind === "flow step start" && use.step === lastStepOf(use);
}

@Injectable()
export class FlowStartDomainService {
  public startsOf(uses: readonly FlowUse[]): FlowStart[] {
    const oldestFirst = uses.toSorted(
      (left, right) => left.at.getTime() - right.at.getTime(),
    );
    return [...Map.groupBy(oldestFirst, flowInTask).values()].flatMap(
      (inTask) => this.startsIn(inTask),
    );
  }

  private startsIn(uses: readonly FlowUse[]): FlowStart[] {
    const starts = this.firstUsesIn(uses);
    return starts.map((start, index) => {
      const next = starts[index + 1];
      const ofRun = uses.filter(({ run }) => run === start.run);
      return {
        run: start.run,
        flow: start.flow,
        memberId: start.memberId,
        repo: ofRun.find(({ repo }) => repo !== null)?.repo ?? null,
        steps: start.steps,
        startedAt: start.at,
        reachedLast:
          ofRun.some(startedLastStep) ||
          uses.some(
            ({ kind, step, at }) =>
              kind === "skill use" &&
              step >= lastStepOf(start) &&
              at >= start.at &&
              (next === undefined || at < next.at),
          ),
      };
    });
  }

  private firstUsesIn(uses: readonly FlowUse[]): FlowUse[] {
    const starts = new Map<string, FlowUse>();
    for (const use of uses) {
      if (use.step === 0 && !starts.has(use.run)) {
        starts.set(use.run, use);
      }
    }
    return [...starts.values()];
  }
}
