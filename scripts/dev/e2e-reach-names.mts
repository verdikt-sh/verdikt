export type Reach = {
  area: string;
  paths: readonly string[];
  words: readonly string[];
  specs: readonly string[];
};

export const SESSIONS = ["session", "session-*"];
export const TERMINALS = ["terminal", "terminal-*"];
export const RUNS = ["run-*", "work-from-run", "task-view-run-menu"];
export const VARIANTS = ["variant-*"];
export const FLOWS = [
  "automations",
  "flows",
  "flow-*",
  "sub-flow",
  "local-flow",
  "workflow-step",
  "merge-choice",
  "skill-input",
  "new-task-flow",
  "archive-flow-run",
  "trust-before-launch",
  "tool-steps",
  "trust-tools",
  "mcp-servers",
  ...RUNS,
  ...VARIANTS,
];
export const TOOLS = [
  "tools",
  "tool-*",
  "agent-tools",
  "automation-tools",
  "trust-tools",
];
export const REAL_SERVER = [
  "server-live-*",
  "server-member-copies",
  "server-move-to-personal",
  "server-pick-up",
  "several-organisations",
  "restore-from-server",
  "sync-pull",
  "sync-upload",
  "sync-disconnect",
  "sync-resend",
  "sync-synced-means-pulled",
];
export const MEMBER_TASKS = [
  "board",
  "doc-link",
  "server-live-board",
  "server-live-comments",
  "server-live-team",
  "server-member-copies",
  "server-pick-up",
];
export const ORGANISATION = [
  "join",
  "members",
  "personal-connect",
  "server-connect",
  "server-compatibility",
  "server-unreachable",
  "several-organisations",
  "server-live-compat",
  "server-live-join",
  "server-live-members",
  "server-live-session",
];
export const PROCESSES = [
  "lifecycle",
  "process-lifecycle",
  "quit-confirm",
  "turn-off-on",
  "host-failures",
];

export const core = (...modules: string[]): string[] =>
  modules.map((module) => `packages/core/src/modules/${module}/`);
export const feature = (...names: string[]): string[] =>
  names.map((name) => `apps/web/src/features/${name}/`);
export const settings = (...names: string[]): string[] =>
  names.map((name) => `apps/web/src/features/settings/components/${name}`);
export const main = (...names: string[]): string[] =>
  names.map((name) => `apps/desktop/src/main/${name}`);
export const server = (...names: string[]): string[] =>
  names.map((name) => `apps/server/src/${name}/`);
