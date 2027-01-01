import type { DeviceFamily, DeviceKind, KeepRuleName } from "@repo/sdk";

import { keysOf } from "~/lib/keys-of";

type KindControl =
  | { type: "fixed"; text: string }
  | { type: "rule"; name: KeepRuleName }
  | { type: "clear" };

export type KindRow = {
  kind: DeviceKind;
  detail: string | ((agents: string) => string);
  control: KindControl;
  isPerScope: boolean;
};

export const FAMILIES = [
  "tasks",
  "members",
  "history",
  "app",
] as const satisfies readonly DeviceFamily[];

export const FAMILY_NAMES: Record<DeviceFamily, string> = {
  tasks: "Your tasks",
  members: "From teammates",
  history: "History",
  app: "The app",
};

export const FAMILY_COLORS: Record<DeviceFamily, string> = {
  tasks: "bg-variant-1",
  members: "bg-variant-6",
  history: "bg-variant-3",
  app: "bg-muted-foreground/55",
};

export const KIND_NAMES: Record<DeviceKind, string> = {
  "ignored-files": "Files git ignores",
  worktrees: "Worktrees",
  "run-code": "Code copies of flow runs",
  conversations: "Conversations",
  "archived-documents": "Documents of archived tasks",
  "uncommitted-files": "Uncommitted files of archived tasks",
  "member-documents": "Teammates' documents",
  "member-rows": "Teammates' tasks, comments and labels",
  "session-events": "Session events",
  scripts: "Approved scripts and tool calls",
  costs: "Costs",
  load: "Load history",
  usage: "Skill uses and frictions",
  backups: "Database backups",
  caches: "Caches",
  database: "Tasks, sessions and settings",
  accounts: "Agent accounts",
  logs: "Logs",
};

const DEVICE_KINDS = keysOf(KIND_NAMES);

const UNTIL_ARCHIVE: KindControl = {
  type: "fixed",
  text: "Until you archive",
};

const LATEST_ONLY: KindControl = { type: "fixed", text: "Latest only" };

const ALWAYS: KindControl = { type: "fixed", text: "Always" };

export const TASK_ROWS: readonly KindRow[] = [
  {
    kind: "ignored-files",
    detail:
      "Dependencies, builds and caches in your worktrees. Add a rule below to remove some by themselves.",
    control: UNTIL_ARCHIVE,
    isPerScope: true,
  },
  {
    kind: "worktrees",
    detail: "The code of your open tasks. The branch is always kept.",
    control: UNTIL_ARCHIVE,
    isPerScope: true,
  },
  {
    kind: "run-code",
    detail:
      "Lets you restart a step or go back to an earlier run. No server has them.",
    control: { type: "rule", name: "run-code" },
    isPerScope: true,
  },
  {
    kind: "conversations",
    detail:
      "What you and your agents said. One leaves only once the server is proven to hold all of it.",
    control: { type: "rule", name: "conversations" },
    isPerScope: true,
  },
  {
    kind: "archived-documents",
    detail: "Kept so that you can read or restore the task.",
    control: { type: "rule", name: "archived-documents" },
    isPerScope: true,
  },
  {
    kind: "uncommitted-files",
    detail: "They exist nowhere else.",
    control: { type: "rule", name: "uncommitted-files" },
    isPerScope: true,
  },
];

export const HISTORY_ROWS: readonly KindRow[] = [
  {
    kind: "session-events",
    detail: "What your agents reported while they ran.",
    control: { type: "rule", name: "session-events" },
    isPerScope: true,
  },
  {
    kind: "scripts",
    detail: "The last 20 versions and the last 100 calls of each.",
    control: LATEST_ONLY,
    isPerScope: false,
  },
  {
    kind: "costs",
    detail: "Reports need them, even for old tasks.",
    control: ALWAYS,
    isPerScope: false,
  },
  {
    kind: "load",
    detail: "By the minute for 7 days, then by the hour.",
    control: { type: "rule", name: "load" },
    isPerScope: false,
  },
  {
    kind: "usage",
    detail: "Sent to the organization of the task.",
    control: ALWAYS,
    isPerScope: false,
  },
];

export const APP_ROWS: readonly KindRow[] = [
  {
    kind: "backups",
    detail: "Made before an update changes the database.",
    control: { type: "rule", name: "backups" },
    isPerScope: false,
  },
  {
    kind: "caches",
    detail: "Rebuilt as you use the app.",
    control: { type: "clear" },
    isPerScope: false,
  },
  {
    kind: "database",
    detail: "The list of your work. Verdikt cannot run without it.",
    control: ALWAYS,
    isPerScope: false,
  },
  {
    kind: "accounts",
    detail: (agents) => `Sign-ins of ${agents}.`,
    control: { type: "fixed", text: "Until you remove them" },
    isPerScope: false,
  },
  {
    kind: "logs",
    detail: "Three files of 10 MB at most.",
    control: LATEST_ONLY,
    isPerScope: false,
  },
];

export function kindsNamed(search: string): DeviceKind[] {
  const written = search.trim().toLowerCase();
  if (written === "") {
    return [];
  }
  const words = written.split(/\s+/u);
  return DEVICE_KINDS.filter((kind) => {
    const name = KIND_NAMES[kind].toLowerCase();
    return words.every((word) => name.includes(word));
  });
}

export function kindNamed(kind: string): string {
  const known = DEVICE_KINDS.find((one) => one === kind);
  return known === undefined ? kind : KIND_NAMES[known];
}
