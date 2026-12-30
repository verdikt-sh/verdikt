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

function playedOf(steps: readonly SnapshotStep[]): SnapshotStep[] {
  return steps.flatMap((step) =>
    step.kind === "flow" ? [step, ...step.flow.steps] : [step],
  );
}

@Injectable()
export class AskedScriptsDomainService {
  public scriptsOf(steps: readonly SnapshotStep[]): ReceivingScript[] {
    return this.unique(
      playedOf(steps).flatMap((step) => [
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

  public secretsOf(steps: readonly SnapshotStep[]): string[] {
    return [
      ...new Set(
        playedOf(steps).flatMap((step) => {
          if (step.kind === "script") {
            return step.secrets;
          }
          return step.kind === "skill"
            ? step.mcp.flatMap((server) =>
                server.kind === "local" ? server.secrets : [],
              )
            : [];
        }),
      ),
    ];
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
