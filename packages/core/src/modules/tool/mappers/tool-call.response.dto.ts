import type { LogLine } from "@repo/core/libs/process/output-log";
import type {
  ToolCallEnding,
  ToolCaller,
  ToolCallOutput,
  ToolCallStatus,
  KeptGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolCallResponseDto {
  id: string;
  name: string;
  level: ToolLevel;
  caller: ToolCaller;
  given: KeptGiven;
  status: ToolCallStatus;
  ending: ToolCallEnding | null;
  exitCode: number | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ToolCallDetailResponseDto extends ToolCallResponseDto {
  runsIn: string | null;
  failure: string | null;
  outputs: ToolCallOutput[] | null;
}

export interface ToolCallChangeResponseDto {
  call: ToolCallDetailResponseDto | null;
  lines: LogLine[];
  dropped: number;
  next: number;
}
