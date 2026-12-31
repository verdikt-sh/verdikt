import type { SendKind, SendRule } from "@repo/server-contract/send-rule";

export interface GetSendRulesResponseDto {
  rules: { kind: SendKind; rule: SendRule }[];
  full: SendKind[];
  revision: number;
}
