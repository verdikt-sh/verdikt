import { SetSendRuleCommand } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.command";
import type { SetSendRuleResponseDto } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.response.dto";
import { GetSendCoverageQuery } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.query";
import type { GetSendCoverageResponseDto } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.response.dto";
import { GetSendRulesQuery } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.query";
import type { GetSendRulesResponseDto } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.response.dto";
import type {
  OrganisationInput,
  OrganisationSendRules,
  SendCoverage,
  SendRuleSet,
  SetSendRuleInput,
} from "@repo/sdk";

export function toGetSendRulesQuery({
  orgId,
}: OrganisationInput): GetSendRulesQuery {
  return new GetSendRulesQuery({ orgId });
}

export function toOrganisationSendRules({
  rules,
  revision,
  isOffered,
}: GetSendRulesResponseDto): OrganisationSendRules {
  return {
    rules: rules.map(({ kind, rule, canRequire, isFull, held }) => ({
      kind,
      rule,
      canRequire,
      isFull,
      held,
    })),
    revision,
    isOffered,
  };
}

export function toSetSendRuleCommand({
  orgId,
  kind,
  rule,
  revision,
}: SetSendRuleInput): SetSendRuleCommand {
  return new SetSendRuleCommand({ orgId, kind, rule, revision });
}

export function toSendRuleSet({
  revision,
}: SetSendRuleResponseDto): SendRuleSet {
  return { revision };
}

export function toGetSendCoverageQuery({
  orgId,
}: OrganisationInput): GetSendCoverageQuery {
  return new GetSendCoverageQuery({ orgId });
}

export function toSendCoverage(
  members: GetSendCoverageResponseDto,
): SendCoverage {
  return {
    members: members.map(({ memberId, name, kinds }) => ({
      memberId,
      name,
      kinds: kinds.map(({ kind, coverage }) => ({ kind, coverage })),
    })),
  };
}
