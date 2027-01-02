import type {
  SendKind,
  SendRule,
  SendRules,
} from "@repo/server-contract/send-rule";

export const SEND_RULE_REPOSITORY = Symbol("SEND_RULE_REPOSITORY");

export interface StoredSendRules {
  rules: SendRules;
  revision: number;
}

export interface ChangedSendRule {
  organizationId: string;
  kind: SendKind;
  rule: SendRule;
  revision: number;
  memberId: string;
  at: Date;
}

export interface SendRuleRepositoryPort {
  find(organizationId: string): Promise<StoredSendRules>;
  set(changed: ChangedSendRule): Promise<boolean>;
}
