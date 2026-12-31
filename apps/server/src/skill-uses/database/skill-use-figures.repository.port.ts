import type { FlowUse } from "~/skill-uses/domain/flow-start/flow-start.types";
import type {
  RowDeletion,
  RowPrune,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";

export const SKILL_USE_FIGURES_REPOSITORY = Symbol(
  "SKILL_USE_FIGURES_REPOSITORY",
);

export const COUNTED_LEVELS = ["organisation", "project"] as const;

export type CountedLevel = (typeof COUNTED_LEVELS)[number];

type CountedCaller = "person" | "flow" | "agent";

export interface SkillUseFilters {
  organizationId: string;
  since: Date;
  until: Date | null;
  repoName: string | null;
  memberId: string | null;
  level: CountedLevel | null;
  caller: CountedCaller | null;
}

export type FlowUseFilters = Pick<
  SkillUseFilters,
  "organizationId" | "since" | "level"
>;

export interface SkillFigures {
  skill: string;
  level: CountedLevel;
  uses: number;
  members: number;
  byPerson: number;
  byFlow: number;
  byAgent: number;
}

export interface DayUses {
  day: string;
  uses: number;
}

export interface SkillUseFiguresRepositoryPort {
  skills(filters: SkillUseFilters): Promise<SkillFigures[]>;
  count(filters: SkillUseFilters): Promise<number>;
  perDay(filters: SkillUseFilters): Promise<DayUses[]>;
  flowUses(filters: FlowUseFilters): Promise<FlowUse[]>;
  stored(organizationId: string): Promise<StoredSize>;
  shares(organizationId: string): Promise<StoredShare[]>;
  leaving(organizationId: string, prune: RowPrune): Promise<StoredSize>;
  deleteLeaving(organizationId: string, prune: RowDeletion): Promise<void>;
}
