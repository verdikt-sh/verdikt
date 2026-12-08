import type { ScriptName } from "@repo/core/modules/script/script.config";

export class ScriptRunStartedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly script: ScriptName,
    public readonly fingerprint: string,
  ) {}
}
