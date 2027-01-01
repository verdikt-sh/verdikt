import type { KeepRuleName, KeepRules } from "@repo/sdk";

export type KeepOption = {
  id: string;
  label: string;
  keep: Partial<KeepRules>;
};

const ANSWERS = {
  "run-code": "deletes",
  "uncommitted-files": "deletes",
  "session-events": "deletes",
  load: "deletes",
  backups: "deletes",
  conversations: "moves",
  "archived-documents": "moves",
  ahead: "applies",
  documentDays: "applies",
  onArchive: "applies",
} as const satisfies Record<KeepRuleName, "deletes" | "moves" | "applies">;

type AnsweredBy<Answer extends "deletes" | "moves"> = {
  [Name in KeepRuleName]: (typeof ANSWERS)[Name] extends Answer ? Name : never;
}[KeepRuleName];

export type MoveRuleName = AnsweredBy<"moves">;

export type DeletionRuleName = AnsweredBy<"deletes">;

const FOREVER = "Forever";

function deletedAfterArchive(
  keep: (days: KeepRules["run-code"]) => Partial<KeepRules>,
): readonly KeepOption[] {
  return [
    { id: "null", label: FOREVER, keep: keep(null) },
    { id: "30", label: "Delete 30 days after archive", keep: keep(30) },
    { id: "90", label: "Delete 90 days after archive", keep: keep(90) },
    { id: "365", label: "Delete 1 year after archive", keep: keep(365) },
  ];
}

function movedAfterArchive(
  keep: (days: KeepRules["conversations"]) => Partial<KeepRules>,
): readonly KeepOption[] {
  return [
    { id: "null", label: "Keep here", keep: keep(null) },
    { id: "0", label: "Move once archived", keep: keep(0) },
    { id: "7", label: "Move 7 days after archive", keep: keep(7) },
    { id: "30", label: "Move 30 days after archive", keep: keep(30) },
  ];
}

export const KEEP_OPTIONS: Record<KeepRuleName, readonly KeepOption[]> = {
  "run-code": deletedAfterArchive((days) => ({ "run-code": days })),
  "uncommitted-files": deletedAfterArchive((days) => ({
    "uncommitted-files": days,
  })),
  conversations: movedAfterArchive((days) => ({ conversations: days })),
  "archived-documents": movedAfterArchive((days) => ({
    "archived-documents": days,
  })),
  "session-events": [
    { id: "null", label: "Latest 100,000", keep: { "session-events": null } },
    { id: "30", label: "30 days", keep: { "session-events": 30 } },
    { id: "90", label: "90 days", keep: { "session-events": 90 } },
  ],
  load: [
    { id: "30", label: "30 days", keep: { load: 30 } },
    { id: "90", label: "90 days", keep: { load: 90 } },
    { id: "365", label: "1 year", keep: { load: 365 } },
  ],
  backups: [
    { id: "3", label: "Last 3", keep: { backups: 3 } },
    { id: "2", label: "Last 2", keep: { backups: 2 } },
    { id: "1", label: "Last one", keep: { backups: 1 } },
  ],
  ahead: [
    { id: "none", label: "Nothing", keep: { ahead: "none" } },
    { id: "small", label: "Small documents", keep: { ahead: "small" } },
    { id: "all", label: "Everything", keep: { ahead: "all" } },
  ],
  documentDays: [
    { id: "1", label: "24 hours", keep: { documentDays: 1 } },
    { id: "7", label: "7 days", keep: { documentDays: 7 } },
    { id: "30", label: "30 days", keep: { documentDays: 30 } },
    { id: "null", label: FOREVER, keep: { documentDays: null } },
  ],
  onArchive: [
    { id: "0", label: "Remove at once", keep: { onArchive: 0 } },
    { id: "7", label: "Keep 7 days", keep: { onArchive: 7 } },
    { id: "30", label: "Keep 30 days", keep: { onArchive: 30 } },
  ],
};

export function isMoveRule(name: KeepRuleName): name is MoveRuleName {
  return ANSWERS[name] === "moves";
}

export function isDeletionRule(name: KeepRuleName): name is DeletionRuleName {
  return ANSWERS[name] === "deletes";
}

export function keepOptionOf(name: KeepRuleName, keep: KeepRules): KeepOption {
  const id = String(keep[name]);
  return (
    KEEP_OPTIONS[name].find((option) => option.id === id) ?? {
      id,
      label: id,
      keep: {},
    }
  );
}

function reachOf(id: string): number {
  return id === "null" ? Number.POSITIVE_INFINITY : Number(id);
}

export function keepStepOf(
  name: KeepRuleName,
  { from, to }: { from: string; to: string },
): "apply" | "ask-deletion" | "ask-move" {
  if (from === to || ANSWERS[name] === "applies") {
    return "apply";
  }
  if (isMoveRule(name)) {
    return to === "null" ? "apply" : "ask-move";
  }
  const isCounted = name === "session-events" && [from, to].includes("null");
  return !isCounted && reachOf(to) >= reachOf(from) ? "apply" : "ask-deletion";
}
