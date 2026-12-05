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
  | { accepted: false; refusal: string };

export type OnHookReport = (report: HookReport) => void;

export type OnFriction = (arrival: FrictionArrival) => FrictionVerdict;

export interface HookListeners {
  onReport: OnHookReport;
  onFriction: OnFriction;
}

export interface HookReceiverPort {
  listen(listeners: HookListeners): Promise<string>;
  admit(token: string): void;
  revoke(token: string): void;
  close(): Promise<void>;
}
