import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { SEND_KINDS, sendRuleOf } from "@repo/server-contract/send-rule";

import { AccountsService } from "~/accounts/accounts.service";
import {
  SEND_RULE_REPOSITORY,
  type SendRuleRepositoryPort,
} from "~/sending/database/send-rule.repository.port";
import { fullSending } from "~/sending/domain/full-sending/full-sending";
import { GetSendRulesQuery } from "~/sending/queries/get-send-rules/get-send-rules.query";
import type { GetSendRulesResponseDto } from "~/sending/queries/get-send-rules/get-send-rules.response.dto";
import { StorageService } from "~/storage/storage.service";

@QueryHandler(GetSendRulesQuery)
@Injectable()
export class GetSendRulesQueryHandler implements IQueryHandler<GetSendRulesQuery> {
  public constructor(
    @Inject(SEND_RULE_REPOSITORY)
    private readonly sendRules: Pick<SendRuleRepositoryPort, "find">,
    private readonly accounts: AccountsService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "full">,
  ) {}

  public async execute(
    _query: GetSendRulesQuery,
  ): Promise<GetSendRulesResponseDto> {
    const [{ rules, revision }, full] = await Promise.all([
      this.sendRules.find(this.accounts.organizationId()),
      this.storage.full(),
    ]);
    return {
      rules: SEND_KINDS.map((kind) => ({
        kind,
        rule: sendRuleOf(kind, rules),
      })),
      full: fullSending(full),
      revision,
    };
  }
}
