import type {
  SendingCoverage,
  SendingRules,
  SendReportInput,
  SendRuleSet,
  SetSendRuleInput,
} from "@repo/server-contract/sending.contract";

import type { Viewer } from "~/access/viewer";
import { ReportSendingCommand } from "~/sending/commands/report-sending/report-sending.command";
import { SetSendRuleCommand } from "~/sending/commands/set-send-rule/set-send-rule.command";
import type { SetSendRuleResponseDto } from "~/sending/commands/set-send-rule/set-send-rule.response.dto";
import { GetSendCoverageQuery } from "~/sending/queries/get-send-coverage/get-send-coverage.query";
import type { GetSendCoverageResponseDto } from "~/sending/queries/get-send-coverage/get-send-coverage.response.dto";
import { GetSendRulesQuery } from "~/sending/queries/get-send-rules/get-send-rules.query";
import type { GetSendRulesResponseDto } from "~/sending/queries/get-send-rules/get-send-rules.response.dto";

export function toGetSendRulesQuery(): GetSendRulesQuery {
  return new GetSendRulesQuery();
}

export function toGetSendCoverageQuery(): GetSendCoverageQuery {
  return new GetSendCoverageQuery();
}

export function toSetSendRuleCommand(
  input: SetSendRuleInput,
  viewer: Viewer,
): SetSendRuleCommand {
  return new SetSendRuleCommand({
    memberId: viewer.memberId,
    kind: input.kind,
    rule: input.rule,
    revision: input.revision,
  });
}

export function toReportSendingCommand(
  input: SendReportInput,
  viewer: Viewer,
): ReportSendingCommand {
  return new ReportSendingCommand({
    memberId: viewer.memberId,
    deviceId: viewer.sessionId,
    sends: input.sends,
  });
}

export function toSendingRules(found: GetSendRulesResponseDto): SendingRules {
  return { rules: found.rules, full: found.full, revision: found.revision };
}

export function toSendRuleSet(set: SetSendRuleResponseDto): SendRuleSet {
  return { revision: set.revision };
}

export function toSendingCoverage(
  found: GetSendCoverageResponseDto,
): SendingCoverage {
  return { members: found.members };
}
