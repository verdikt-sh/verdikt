import type { ScriptFailure } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import type { ScriptName } from "@repo/core/modules/script/domain/script-run/script-run.types";

export class ScriptRunFailedEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      script: ScriptName;
      failure: Exclude<ScriptFailure, "stopped" | "interrupted">;
      exitCode: number | null;
      signal: string | null;
    },
  ) {}
}
