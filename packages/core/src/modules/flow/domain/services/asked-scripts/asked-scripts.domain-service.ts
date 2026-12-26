import { Injectable } from "@nestjs/common";
import type {
  FrozenScript,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";

@Injectable()
export class AskedScriptsDomainService {
  public scriptsOf(steps: readonly SnapshotStep[]): FrozenScript[] {
    const played = steps.flatMap((step) =>
      step.kind === "flow" ? [step, ...step.flow.steps] : [step],
    );
    return this.unique(
      played.flatMap((step) => [
        ...(step.kind === "script" || step.kind === "workflow"
          ? [step.script]
          : []),
        ...(step.notify === null ? [] : [step.notify.script]),
        ...(step.outputs ?? []).flatMap(({ refresh }) =>
          refresh === null ? [] : [refresh],
        ),
      ]),
    );
  }

  public unique(
    scripts: readonly FrozenScript[],
    servers: readonly FrozenScript[] = [],
  ): FrozenScript[] {
    const asked = [
      ...scripts.filter(({ level }) => level !== "personal"),
      ...servers,
    ];
    return [
      ...new Map(
        asked.map((one) => [`${one.root}\n${one.path}`, one]),
      ).values(),
    ];
  }
}
