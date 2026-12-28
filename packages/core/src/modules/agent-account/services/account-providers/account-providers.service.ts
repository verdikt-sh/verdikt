import { Inject, Injectable } from "@nestjs/common";
import {
  ACCOUNT_PROVIDERS,
  type AccountProviderPort,
  type AccountProviders,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AgentAccountNotOfferedException } from "@repo/core/modules/agent-account/domain/agent-account.exceptions";

@Injectable()
export class AccountProvidersService {
  public constructor(
    @Inject(ACCOUNT_PROVIDERS) private readonly providers: AccountProviders,
  ) {}

  public of(agent: AgentName): AccountProviderPort {
    const provider = this.providers.get(agent) ?? null;
    if (provider === null) {
      throw new AgentAccountNotOfferedException(
        "Verdikt keeps no account of this agent",
        { metadata: { agent } },
      );
    }
    return provider;
  }
}
