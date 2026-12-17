import { Inject, Injectable } from "@nestjs/common";
import type {
  AccountStart,
  ResolvedAccount,
} from "@repo/core/modules/claude-account/domain/claude-account.types";
import { AccountResolutionDomainService } from "@repo/core/modules/claude-account/domain/services/account-resolution/account-resolution.domain-service";
import {
  ACCOUNT_CHOICE_SOURCES,
  type AccountChoiceSource,
} from "@repo/core/modules/claude-account/services/account-resolver/account-choice-source.port";

@Injectable()
export class ClaudeAccountResolverService {
  public constructor(
    @Inject(ACCOUNT_CHOICE_SOURCES)
    private readonly sources: readonly AccountChoiceSource[],
    private readonly resolution: AccountResolutionDomainService,
  ) {}

  public async resolve(start: AccountStart): Promise<ResolvedAccount> {
    const answers = await Promise.all(
      this.sources.map(async (source) => ({
        level: source.level,
        choice: await source.choose(start),
      })),
    );
    return this.resolution.resolved(answers);
  }
}
