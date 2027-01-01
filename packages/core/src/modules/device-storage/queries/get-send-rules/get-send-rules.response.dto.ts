import type { ServerSendRule } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.types";
import type { HeldAmount } from "@repo/core/modules/device-storage/services/held-sending/held-sending.service";
import type { SendKind } from "@repo/core/modules/device-storage/services/sending/sending.service";

export interface ReadSendRule {
  kind: SendKind;
  rule: ServerSendRule;
  canRequire: boolean;
  isFull: boolean;
  held: HeldAmount | null;
}

export interface GetSendRulesResponseDto {
  rules: ReadSendRule[];
  revision: number | null;
  isOffered: boolean;
}
