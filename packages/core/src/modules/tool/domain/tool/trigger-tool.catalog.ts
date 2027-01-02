export const SINCE_VARIABLE = "VERDIKT_SINCE";

export const TRIGGER_WORDS = {
  me: "me",
  events: "events",
  id: "id",
  title: "title",
  at: "at",
  by: "by",
} as const;

export const EVENT_WORDS: readonly string[] = [
  TRIGGER_WORDS.id,
  TRIGGER_WORDS.title,
  TRIGGER_WORDS.at,
  TRIGGER_WORDS.by,
];

export const KEY_REFUSED_CODE = 77;

export const SERVICE_DOWN_CODES: readonly number[] = [69, 75];

export const TRIGGER_MOST_MS = 60_000;
