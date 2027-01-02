import type { ScheduleProblem } from "@repo/core/modules/automation/domain/automation/schedule.types";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";

export type AutomationFlowLevel = "project" | "personal";

export interface AutomationOwner {
  orgId: string;
  owner: string;
}

export interface AutomationFlow {
  level: AutomationFlowLevel;
  name: string;
}

export interface AutomationRepo {
  id: string | null;
  name: string;
  remote: string | null;
}

export interface AutomationInputs {
  values: Readonly<Record<string, string>>;
  secrets: readonly string[];
}

export interface AutomationAgent {
  id: string;
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export type AutomationToolLevel = "project" | "personal";

export interface AutomationToolRef {
  level: AutomationToolLevel;
  repoId: string | null;
  name: string;
}

export interface ScheduleStart {
  kind: "schedule";
  cron: string;
}

export type WhoseChanges =
  | { kind: "mine" }
  | { kind: "chosen"; people: readonly string[] }
  | { kind: "everyone" };

export interface EventFills {
  inputs: Readonly<Record<string, string>>;
  launchText: string | null;
}

export interface ToolStart {
  kind: "tool";
  tool: { level: AutomationToolLevel; name: string };
  values: Readonly<Record<string, string>>;
  whose: WhoseChanges;
  fills: EventFills;
  everyMinutes: number;
}

export type AutomationTrigger = ToolStart;

export type ReadingChange = "goes-on" | "starts-again" | "ends";

export type AutomationStart = ScheduleStart | AutomationTrigger;

export interface CronAlone {
  kind: "cron-alone";
  cron: string;
}

export interface AutomationCopy extends AutomationOwner {
  id: string;
  name: string;
  flow: AutomationFlow;
  repo: Omit<AutomationRepo, "id">;
  launchText: string | null;
  inputs: AutomationInputs;
  agent: AutomationAgent | null;
  starts: AutomationStart | CronAlone;
  enabled: boolean;
  deviceId: string | null;
  takeOvers: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export const PAUSE_REASONS = [
  "flow-missing",
  "flow-broken",
  "flow-on-checkout",
  "input-missing",
  "launch-text-missing",
  "repo-missing",
] as const;

export type PauseReason = (typeof PAUSE_REASONS)[number];

export const FLOW_FAULTS = ["missing", "broken", "on-checkout"] as const;

export const INPUT_FAULT_KINDS = [
  "missing",
  "invalid",
  "unknown",
  "not-for-events",
] as const;

export interface AutomationInputFault {
  name: string;
  label: string | null;
  kind: (typeof INPUT_FAULT_KINDS)[number];
}

export interface AutomationPause {
  reason: PauseReason;
  inputs: readonly AutomationInputFault[];
  problem: string | null;
}

export interface AutomationDraft {
  name: string;
  flow: AutomationFlow;
  repo: AutomationRepo;
  launchText: string | null;
  inputs: AutomationInputs;
  agent: AutomationAgent | null;
  starts: AutomationStart;
}

export interface AutomationErrors {
  name: "blank" | "too-long" | null;
  repo: "missing" | null;
  flow: (typeof FLOW_FAULTS)[number] | null;
  flowProblem: string | null;
  launchText: "missing" | "too-long" | null;
  inputs: AutomationInputFault[];
  secrets: "not-kept" | null;
  cron: ScheduleProblem | null;
}
