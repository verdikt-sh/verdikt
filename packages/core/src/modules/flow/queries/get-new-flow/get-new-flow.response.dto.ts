import type { ListedLocalFile } from "@repo/core/modules/flow/domain/flow/local-flow.types";

export interface NewFlowResponseDto {
  id: string;
  name: string;
  path: string;
  request: string | null;
  taskId: string | null;
  sessionId: string | null;
  files: ListedLocalFile[];
}
