import type { ShownGapReason } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type {
  CostSkill,
  CostStep,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";

export interface CostLine {
  placeId: number | null;
  orgId: string;
  memberId: string | null;
  received: boolean;
  taskId: string;
  sessionId: string;
  step: CostStep | null;
  skill: CostSkill | null;
  agent: string;
  model: string | null;
  day: string | null;
  firstAt: number;
  lastAt: number;
  usdNanos: number;
  replies: number;
  unpricedReplies: number;
  gap: ShownGapReason | null;
}
