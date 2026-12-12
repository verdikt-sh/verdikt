export type InsightsPeriod = "7d" | "30d" | "90d" | "1y";

export interface InsightsFilters {
  period: InsightsPeriod;
  repo: string | null;
  member: string | null;
}

export interface InsightsFilterChoices {
  members: { id: string; name: string }[];
  repos: string[];
}

export interface InsightsFrictionsFilters extends InsightsFilters {
  search: string;
}

export interface InsightsFriction {
  id: string;
  sentence: string;
  taskTitle: string | null;
  repo: string;
  memberId: string;
  memberName: string | null;
  at: string;
}

export interface InsightsFrictions {
  total: number;
  rows: InsightsFriction[];
}

export interface InsightsConversations {
  conversations: number;
  tasks: number;
  storedBytes: number;
  averageBytes: number;
  byMember: {
    memberId: string;
    name: string | null;
    conversations: number;
    tasks: number;
    bytes: number;
  }[];
  byRepo: {
    repo: string | null;
    conversations: number;
    tasks: number;
    bytes: number;
  }[];
}

export interface InsightsComments {
  threads: number;
  previousThreads: number;
  comments: number;
  open: number;
  documents: number;
  byMember: {
    memberId: string;
    name: string | null;
    threads: number;
    comments: number;
  }[];
  byDocument: {
    taskId: string;
    taskTitle: string;
    path: string;
    repo: string;
    threads: number;
    open: number;
    lastAt: string;
  }[];
}

export type InsightsSkillLevel = "org" | "repo";

export type InsightsSkillCaller = "person" | "flow" | "agent";

export interface InsightsSkillsFilters extends InsightsFilters {
  level: InsightsSkillLevel | null;
  caller: InsightsSkillCaller | null;
}

export interface InsightsUsedSkill {
  skill: string;
  level: InsightsSkillLevel;
  uses: number;
}

export interface InsightsSkill extends InsightsUsedSkill {
  members: number;
  byPerson: number;
  byFlow: number;
  byAgent: number;
}

export interface InsightsFlow {
  flow: string;
  steps: number | null;
  starts: number;
  members: number;
  reachedLast: number;
}

export interface InsightsSkills {
  skills: InsightsSkill[];
  flows: InsightsFlow[];
}

export interface InsightsTile {
  current: number;
  previous: number;
}

export interface InsightsDisk {
  total: number;
  free: number;
}

export type InsightsStorageFilters = Pick<InsightsFilters, "period">;

export interface InsightsStorage {
  total: number;
  disk: InsightsDisk | null;
  perMonth: number | null;
  curve: { day: string; bytes: number }[];
  kinds: {
    kind: string;
    bytes: number;
    count: number;
    percent: number | null;
    runningOut: boolean;
    policy: {
      keep: boolean;
      maxAgeDays: number | null;
      maxBytes: number | null;
      revision: number;
    };
  }[];
}

export type PrunableKind =
  | "conversations"
  | "documents"
  | "comments"
  | "frictions"
  | "skill-uses"
  | "load";

export interface StoragePolicyLimits {
  kind: PrunableKind;
  keep: boolean;
  maxAgeDays: number | null;
  maxBytes: number | null;
}

export interface StoragePolicyChange extends StoragePolicyLimits {
  confirmed: boolean;
  revision: number;
}

export interface StoragePolicyPreview {
  bytes: number;
  count: number;
  revision: number;
}

export interface StoragePolicySet {
  revision: number;
}

export interface StorageAlert {
  subject: string;
  bytes: number;
  limit: number;
  percent: number;
  perMonth: number | null;
  fullInDays: number | null;
  since: string;
}

export interface StorageStatus {
  runningOut: boolean;
  since: string | null;
  detail: StorageAlert[] | null;
}

export interface InsightsOverview {
  tiles: Record<
    "skillUses" | "flowStarts" | "frictions" | "conversations" | "comments",
    InsightsTile
  >;
  perDay: { day: string; uses: number }[];
  topSkills: InsightsUsedSkill[];
  latestFrictions: InsightsFriction[];
  stored: { bytes: number; disk: InsightsDisk | null } | null;
}

interface InsightsLoadSharing {
  memberId: string;
  name: string | null;
  state: "shares" | "does-not-share" | "unknown";
  lastHour: string | null;
}

interface InsightsLoadFigures {
  cpuMedian: number;
  cpuPeak: number;
  memoryPeak: number;
}

export interface InsightsLoad {
  sharing: InsightsLoadSharing[];
  tasks: (InsightsLoadFigures & {
    taskId: string;
    title: string;
    repo: string;
  })[];
  repos: (InsightsLoadFigures & { repo: string })[];
  byVersion: (InsightsLoadFigures & { version: string; hours: number })[];
  byCommit: (InsightsLoadFigures & {
    commit: string;
    hours: number;
    lastSeenAt: string;
  })[];
}
