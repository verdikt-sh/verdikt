import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { VariantPlace } from "@repo/core/modules/flow/domain/flow/variant.types";

export interface VariantMove {
  from: VariantPlace;
  to: VariantPlace;
}

@Injectable()
export class KeptVariantDomainService {
  public movesOf(
    earlier: FlowRunAggregate,
    again: FlowRunAggregate,
  ): VariantMove[] {
    const kept = again.steps
      .filter((step) => step.isKept() && step.item !== null)
      .map(({ seq, keptFrom }) => ({ keptFrom, to: again.variantOf(seq) }));
    const seq = again.currentStep()?.seq ?? null;
    const variants =
      seq === null ? [] : (again.variantListAt(seq)?.variants ?? []);
    const results = (again.kept?.items ?? []).map(({ index, from }) => ({
      keptFrom: from,
      to: variants[index]?.place ?? null,
    }));
    return [...kept, ...results].flatMap(({ keptFrom, to }) => {
      const source = earlier.steps.find(({ id }) => id === keptFrom) ?? null;
      const from = source === null ? null : earlier.variantOf(source.seq);
      return from === null || to === null ? [] : [{ from, to }];
    });
  }
}
