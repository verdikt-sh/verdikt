import type {
  FrictionsStored,
  PutFrictionsRefusal,
} from "@repo/core/modules/server/domain/server/server-answer.types";

export interface FrictionMember {
  orgId: string;
  owner: string;
}

export type SentFrictions = FrictionsStored | PutFrictionsRefusal;
