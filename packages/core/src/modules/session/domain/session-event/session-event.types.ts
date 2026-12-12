import type { SessionStatus } from "@repo/core/modules/session/domain/session/session.types";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface SessionEventMoment {
  event: string;
  status: SessionStatus;
  at: Date;
}

export const PROCESS_EXIT_EVENT = "ProcessExit";

export const PROCESS_EXIT_N = 0;
