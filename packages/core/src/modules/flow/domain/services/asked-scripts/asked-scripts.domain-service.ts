import { Injectable } from "@nestjs/common";
import type {
  FrozenScript,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface ReceivingScript extends FrozenScript {
  secrets: readonly string[];
}

function keyOf({ root, path, secrets }: ReceivingScript): string {
  return [root, path, ...new Set(secrets.toSorted())].join("\n");
}

@Injectable()
export class AskedScriptsDomainService {
  public scriptsOf(steps: readonly SnapshotStep[]): ReceivingScript[] {
    const played = steps.flatMap((step) =>
      step.kind === "flow" ? [step, ...step.flow.steps] : [step],
    );
    return this.unique(
      played.flatMap((step) => [
        ...(step.kind === "script"
          ? [{ ...step.script, secrets: step.secrets }]
          : []),
        ...(step.kind === "workflow" ? this.withoutSecrets([step.script]) : []),
        ...(step.notify === null
          ? []
          : [{ ...step.notify.script, secrets: step.notify.secrets }]),
        ...this.withoutSecrets(
          (step.outputs ?? []).flatMap(({ refresh }) => refresh ?? []),
        ),
      ]),
    );
  }

  public withoutSecrets(scripts: readonly FrozenScript[]): ReceivingScript[] {
    return scripts.map((script) => ({ ...script, secrets: [] }));
  }

  public unique(
    scripts: readonly ReceivingScript[],
    servers: readonly ReceivingScript[] = [],
  ): ReceivingScript[] {
    const asked = [
      ...scripts.filter(({ level }) => level !== "personal"),
      ...servers,
    ];
    return [
      ...new Map(asked.map((script) => [keyOf(script), script])).values(),
    ];
  }
}
