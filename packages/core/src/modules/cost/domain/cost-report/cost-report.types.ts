import type { Amount } from "@repo/core/modules/cost/domain/cost-amount/cost-amount.types";
import type { CostsWho } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import type { Label } from "@repo/sdk/label";

export const COST_DIMENSIONS = [
  "task",
  "session",
  "work",
  "flow",
  "step",
  "skill",
  "model",
  "agent",
  "member",
  "organisation",
  "repository",
  "day",
  "week",
  "month",
] as const;

export const LABEL_DIMENSION_PREFIX = "label:";

export type LabelDimension = `${typeof LABEL_DIMENSION_PREFIX}${string}`;

export type CostDimension = (typeof COST_DIMENSIONS)[number] | LabelDimension;

export type CostLabels = ReadonlyMap<string, ReadonlyMap<string, Label>>;

export type CostReportSpace =
  | { kind: "organisation"; orgId: string }
  | { kind: "mine" };

export interface CostRange {
  from: string | null;
  to: string;
}

export interface CostFilter {
  by: CostDimension;
  in: readonly (string | null)[];
}

export interface CostScope {
  space: CostReportSpace;
  timeZone: string;
  range: CostRange;
}

export interface CostKeep {
  by: CostDimension;
  thenBy: CostDimension | null;
  filters: readonly CostFilter[];
}

export interface CostReportAsk extends CostScope, CostKeep {
  previous: CostRange | null;
}

export interface CostTask {
  title: string;
  repoName: string | null;
  orgId: string;
  opens: "own" | "board" | "archived" | null;
  isFlowEdit: boolean;
}

export interface CostNames {
  attached: ReadonlySet<string>;
  organisations: ReadonlyMap<string, string>;
  tasks: ReadonlyMap<string, CostTask>;
  sessions: ReadonlyMap<string, string>;
  members: ReadonlyMap<string, string>;
  labels: CostLabels;
}

export interface CostTarget {
  taskId: string;
  orgId: string | null;
  sessionId: string | null;
  runId: string | null;
  seq: number | null;
  opens: CostTask["opens"];
}

export interface CostRow {
  key: string | null;
  name: string;
  detail: string | null;
  only: CostFilter;
  amount: Amount;
  previous: Amount | null;
  top: { name: string; usd: number } | null;
  startedAt: string | null;
  lastActivityAt: string | null;
  target: CostTarget | null;
}

export type CostBarSize = "hour" | "day" | "week" | "month";

export interface CostBar {
  at: string;
  usd: number;
}

export interface Uncounted {
  sessions: number;
  partly: number;
}

export interface CostReport extends CostKeep {
  scope: CostsWho;
  serverTooOld: boolean;
  othersAsOf: string | null;
  total: Amount;
  previous: Amount | null;
  uncounted: Uncounted;
  rows: CostRow[];
  bars: CostBar[];
  barSize: CostBarSize;
  countedSince: string | null;
}

export interface CostChoice {
  key: string | null;
  name: string;
  detail: string | null;
}

export interface CostChoices {
  dimensions: { by: CostDimension; values: CostChoice[] }[];
}
