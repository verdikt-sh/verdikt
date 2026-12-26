import type { RunCodeCounts } from "@repo/core/modules/checkpoint/checkpoint.service";
import type { OfRun } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

export type CountRunCodesResponseDto = OfRun<RunCodeCounts>[];
