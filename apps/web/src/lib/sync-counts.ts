import { formatCount } from "~/lib/number-format";

const PLURAL = new Intl.PluralRules("en");

type Noun = { one: string; other: string };

const TASK: Noun = { one: "task", other: "tasks" };

const DOCUMENT: Noun = { one: "document", other: "documents" };

const CHANGE: Noun = { one: "change", other: "changes" };

const CHANGE_WAITS: Noun = {
  one: "change waits on this device and goes up",
  other: "changes wait on this device and go up",
};

function counted(count: number, noun: Noun): string {
  return `${formatCount(count)} ${PLURAL.select(count) === "one" ? noun.one : noun.other}`;
}

export function formatTasks(count: number): string {
  return counted(count, TASK);
}

export function formatDocuments(count: number): string {
  return counted(count, DOCUMENT);
}

export function formatChanges(count: number): string {
  return counted(count, CHANGE);
}

export function formatChangesWaiting(count: number, until: string): string {
  return `${counted(count, CHANGE_WAITS)} ${until}`;
}
