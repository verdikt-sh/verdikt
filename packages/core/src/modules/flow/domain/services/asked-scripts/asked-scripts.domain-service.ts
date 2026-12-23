import { Injectable } from "@nestjs/common";
import type {
  FlowLevel,
  FrozenScript,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type AskedLevel = Exclude<FlowLevel, "personal">;

export type AskedScript = FrozenScript & { level: AskedLevel };

function isAsked(script: FrozenScript): script is AskedScript {
  return script.level !== "personal";
}

@Injectable()
export class AskedScriptsDomainService {
  public scriptsOf(steps: readonly SnapshotStep[]): AskedScript[] {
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

  public unique(scripts: readonly FrozenScript[]): AskedScript[] {
    return [
      ...new Map(
        scripts
          .filter(isAsked)
          .map((script) => [`${script.root}\n${script.path}`, script]),
      ).values(),
    ];
  }
}
