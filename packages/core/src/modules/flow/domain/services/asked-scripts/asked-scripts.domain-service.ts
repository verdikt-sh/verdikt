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
    for (const step of steps) {
      if (step.kind === "script" && isAsked(step.script)) {
        scripts.set(`${step.script.root}\n${step.script.path}`, step.script);
      }
    }
    return [...scripts.values()];
  }
}
