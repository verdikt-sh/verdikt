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
    const scripts = new Map<string, AskedScript>();
    for (const step of steps.flatMap((played) =>
      played.kind === "flow" ? [played, ...played.flow.steps] : [played],
    )) {
      const frozen = [
        ...(step.kind === "script" || step.kind === "workflow"
          ? [step.script]
          : []),
        ...(step.notify === null ? [] : [step.notify.script]),
        ...(step.outputs ?? []).flatMap(({ refresh }) =>
          refresh === null ? [] : [refresh],
        ),
      ];
      for (const script of frozen.filter(isAsked)) {
        scripts.set(`${script.root}\n${script.path}`, script);
      }
    }
    return [...scripts.values()];
  }
}
