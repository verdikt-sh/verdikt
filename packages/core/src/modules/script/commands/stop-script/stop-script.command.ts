import { Command } from "@nestjs/cqrs";
import type { StopScriptResponseDto } from "@repo/core/modules/script/commands/stop-script/stop-script.response.dto";
import type { ScriptName } from "@repo/core/modules/script/script.config";

export interface StopScriptProps {
  taskId: string;
  script: ScriptName;
}

export class StopScriptCommand extends Command<StopScriptResponseDto> {
  public constructor(public readonly props: StopScriptProps) {
    super();
  }
}
