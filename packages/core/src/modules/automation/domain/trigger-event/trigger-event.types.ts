export const TRIGGER_EVENT_STATES = [
  "known",
  "not-counted",
  "too-old",
  "asked",
  "counted",
] as const;

export type TriggerEventState = (typeof TRIGGER_EVENT_STATES)[number];

export interface TriggerEventActor {
  id: string;
  name: string | null;
}

export type TriggerEventFields = Readonly<Record<string, string | null>>;
