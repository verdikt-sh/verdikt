import { Injectable } from "@nestjs/common";
import { OutputLog } from "@repo/core/libs/process/output-log";

export {
  LOG_LIMITS as SCRIPT_LOG_LIMITS,
  type LogBuffer as ScriptLogBuffer,
  type LogLimits as ScriptLogLimits,
  type LogPiece,
} from "@repo/core/libs/process/output-log";

@Injectable()
export class ScriptLogDomainService extends OutputLog {}
