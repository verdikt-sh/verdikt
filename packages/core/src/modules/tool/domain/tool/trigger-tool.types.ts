export interface TriggerActor {
  id: string;
  name: string | null;
}

export interface FoundEvent {
  id: string;
  title: string;
  at: Date | null;
  by: TriggerActor | null;
  fields: Record<string, string | null>;
}

export type TriggerNotRun =
  | "missing"
  | "changed"
  | "untrusted"
  | "secret-missing";

export type TriggerAnswer =
  | { kind: "read"; me: string | null; events: FoundEvent[] }
  | { kind: "key-refused"; failure: string }
  | { kind: "down"; failure: string }
  | { kind: "broken"; failure: string }
  | { kind: "not-run"; reason: TriggerNotRun; failure: string }
  | { kind: "stopped" };
