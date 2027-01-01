import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import { GetSendRulesQuery } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.query";
import type { GetSendRulesResponseDto } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.response.dto";
import { HeldSendingService } from "@repo/core/modules/device-storage/services/held-sending/held-sending.service";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import { canRequire, SEND_KINDS } from "@repo/server-contract/send-rule";

@QueryHandler(GetSendRulesQuery)
@Injectable()
export class GetSendRulesQueryHandler implements IQueryHandler<GetSendRulesQuery> {
  public constructor(
    private readonly sending: SendingService,
    private readonly heldBack: HeldSendingService,
    private readonly server: ServerService,
  ) {}

  public async execute({
    props: { orgId },
  }: GetSendRulesQuery): Promise<GetSendRulesResponseDto> {
    const held = await this.sending.rulesOf(orgId);
    const answers = await this.sending.answers(orgId);
    return {
      rules: await Promise.all(
        SEND_KINDS.map(async (kind) => ({
          kind,
          rule: answers[kind].rule,
          canRequire: canRequire(kind),
          isFull: answers[kind].isFull,
          held: answers[kind].isFull
            ? await this.heldBack.of(orgId, kind)
            : null,
        })),
      ),
      revision: held instanceof SendRulesAggregate ? held.revision : null,
      isOffered: this.server.offers(orgId, SEND_RULES_FEATURE),
    };
  }
}
