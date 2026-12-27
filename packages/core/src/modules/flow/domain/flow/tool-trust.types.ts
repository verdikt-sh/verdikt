import type {
  FlowLevel,
  FlowRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import type {
  OfferedTool,
  ToolConfirm,
} from "@repo/core/modules/tool/domain/tool/tool.types";

export interface TrustYes {
  root: string;
  script: string;
  fingerprint: string;
}

export interface ToolTrust {
  root: string;
  confirms: Readonly<Record<string, ToolConfirm>>;
  checked: readonly string[];
  yeses: readonly TrustYes[];
  asks: readonly string[] | null;
}

export interface ToolTrustRules {
  flowTrusts: boolean;
  confirmAtStart: ToolConfirm;
}

export type FlowTrustReason = "branch" | "local" | "personal" | "tools";

export interface FlowTrustQuestion {
  flow: string;
  level: FlowLevel;
  path: string;
  reason: FlowTrustReason;
  branch: string | null;
  base: string | null;
  content: string;
  before: string | null;
  changedBy: string | null;
  changedAt: Date | null;
  tools: string[];
  fingerprint: string;
}

export interface FlowTrustApproval extends TrustYes {
  content: string;
}

export interface LaunchTrust extends Omit<ToolTrust, "asks"> {
  ref: FlowRef;
  differing: OfferedTool[];
  accepted: OfferedTool[];
  approvals: FlowTrustApproval[];
  question: FlowTrustQuestion | null;
}

export interface LaunchTrusts {
  flows: LaunchTrust[];
  asked: LaunchTools | null;
  offered: LaunchTools | null;
}

export type ShownFlowTrust = Pick<FlowTrustQuestion, "flow" | "fingerprint">;
