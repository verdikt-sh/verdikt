import type { FrictionRefusalReason } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";

export const HOOK_RECEIVER_PORT = Symbol("HOOK_RECEIVER_PORT");

export interface HookReport {
  token: string;
  n: number;
  event: string;
  body: unknown;
  bytes: number;
}

export interface FrictionArrival {
  token: string;
  text: string;
}

export type FrictionVerdict =
  | { accepted: true; refusal: null }
  | { accepted: false; refusal: string; reason: FrictionRefusalReason };

export type OnHookReport = (report: HookReport) => void;

export type OnFriction = (arrival: FrictionArrival) => FrictionVerdict;

export type OnDiagnostics = (token: string) => Promise<string | null>;

export interface HookHandlers {
  onReport: OnHookReport;
  onFriction: OnFriction;
  onDiagnostics: OnDiagnostics;
}

export interface HookReceiverPort {
  listen(handlers: HookHandlers): Promise<string>;
  admit(token: string): void;
  revoke(token: string): void;
  close(): Promise<void>;
}
