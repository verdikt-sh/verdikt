import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type ServerSendKind =
  | "documents"
  | "costs"
  | "conversations"
  | "side"
  | "usage"
  | "frictions"
  | "load";

export type ServerSendRule = "required" | "choice" | "never";

export interface ServerSendRules {
  rules: { kind: string; rule: ServerSendRule }[];
  full: string[];
  revision: number;
}

export interface SendRuleChange {
  kind: ServerSendKind;
  rule: ServerSendRule;
  revision: number;
}

export interface SendRuleSet {
  revision: number;
}

export interface SendReport {
  kind: ServerSendKind;
  sends: boolean;
}

export type SendCoverage = "sends" | "does-not" | "not-known";

export interface MemberSendCoverage {
  memberId: string;
  name: string | null;
  kinds: { kind: string; coverage: SendCoverage }[];
}

export type SetSendRuleRefusal =
  | ForbiddenRefusal
  | "rule-changed"
  | "rule-refused";

export interface ServerSendingPort {
  rules(session: SessionKey): Promise<ServerAnswer<ServerSendRules>>;
  setRule(
    session: SessionKey,
    change: SendRuleChange,
  ): Promise<ServerAnswer<SendRuleSet, SetSendRuleRefusal>>;
  report(
    session: SessionKey,
    sends: readonly SendReport[],
  ): Promise<ServerAnswer<null>>;
  coverage(
    session: SessionKey,
  ): Promise<ServerAnswer<MemberSendCoverage[], ForbiddenRefusal>>;
}
