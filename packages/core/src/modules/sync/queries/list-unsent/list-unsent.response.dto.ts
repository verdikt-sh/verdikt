import type {
  UnsentKind,
  UnsentReason,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface UnsentSize {
  size: number;
  maxBytes: number | null;
}

export interface UnsentItemResponseDto {
  id: string;
  kind: UnsentKind;
  rowId: string;
  taskId: string | null;
  taskTitle: string | null;
  title: string;
  path: string | null;
  threadId: string | null;
  deleted: boolean;
  reason: UnsentReason;
  since: string;
  nextAttemptAt: string | null;
  retries: boolean;
  retryable: boolean;
  copies: boolean;
  inside: number;
  tooLarge: UnsentSize | null;
}
